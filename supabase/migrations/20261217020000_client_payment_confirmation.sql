begin;

alter table public.creances
  add column if not exists paiement_signale_at timestamptz,
  add column if not exists paiement_signale_par uuid references public.profiles(id) on delete set null,
  add column if not exists montant_paiement_signale numeric,
  add column if not exists preuve_paiement_signalee text,
  add column if not exists facture_imprimee_at timestamptz;

update public.creances
set facture_imprimee_at = coalesce(created_at, now())
where statut is distinct from 'a_facturer'
  and facture_imprimee_at is null;

create or replace function public.dce_can_access_client_creances()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and (
          p.role = 'administrateur'
          or (
            p.scope = 'dcenergy'
            and p.role = any(array['commercial', 'comptable', 'comptabilite', 'daf']::text[])
          )
        )
    );
$$;

create or replace function public.dce_can_create_client_creances()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and (
          p.role = 'administrateur'
          or (
            p.scope = 'dcenergy'
            and p.role = any(array[
              'commercial', 'comptable', 'comptabilite', 'daf',
              'operations', 'directeur_operations', 'transitaire'
            ]::text[])
          )
        )
    );
$$;

create or replace function public.dce_can_report_client_payment()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and (
          p.role = 'administrateur'
          or (p.scope = 'dcenergy' and p.role = 'commercial')
        )
    );
$$;

create or replace function public.dce_require_client_creance_role(p_roles text[])
returns uuid
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Session requise.'
      using errcode = '42501';
  end if;

  select p.* into v_profile
  from public.profiles p
  where p.id = auth.uid()
    and p.actif is true;

  if not found then
    raise exception 'Profil actif introuvable.'
      using errcode = '42501';
  end if;

  if v_profile.role = 'administrateur' then
    return v_profile.id;
  end if;

  if coalesce(v_profile.scope, '') <> 'dcenergy'
     or not (v_profile.role = any(p_roles)) then
    raise exception 'Cette action est réservée au service autorisé de DC Energy.'
      using errcode = '42501';
  end if;

  return v_profile.id;
end;
$$;

create or replace function public.signaler_paiement_creance(
  p_ref text,
  p_montant numeric,
  p_preuve text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor uuid;
  v_creance public.creances%rowtype;
  v_proof jsonb;
  v_path text;
  v_amount numeric;
  v_remaining numeric;
begin
  v_actor := public.dce_require_client_creance_role(array['commercial']);

  select c.* into v_creance
  from public.creances c
  where c.ref = p_ref
    and coalesce(nullif(c.filiale, ''), 'DC Energy') = 'DC Energy'
  for update;

  if not found then
    raise exception 'Facture client DC Energy introuvable.'
      using errcode = 'P0002';
  end if;

  if v_creance.statut not in ('a_facturer', 'a_echoir') then
    raise exception 'Cette facture ne peut pas recevoir de déclaration de paiement.'
      using errcode = '22023';
  end if;

  if v_creance.paiement_signale_at is not null then
    raise exception 'Un paiement est déjà en attente de confirmation Comptable.'
      using errcode = '23505';
  end if;

  v_amount := round(coalesce(p_montant, 0));
  v_remaining := greatest(
    0,
    round(coalesce(v_creance.montant, 0) - coalesce(v_creance.montant_encaisse, 0))
  );
  if v_amount <= 0 or v_amount > v_remaining then
    raise exception 'Le montant signalé doit être positif et ne peut pas dépasser le solde de la facture.'
      using errcode = '22023';
  end if;

  if nullif(p_preuve, '') is null then
    raise exception 'La photo du chèque ou le justificatif est obligatoire.'
      using errcode = '22023';
  end if;

  v_proof := p_preuve::jsonb;
  v_path := v_proof->>'url';
  if jsonb_typeof(v_proof) <> 'object'
     or nullif(v_proof->>'name', '') is null
     or v_path is null
     or left(v_path, length('preuves-paiement-clients/')) <> 'preuves-paiement-clients/'
     or not exists (
       select 1
       from storage.objects o
       where o.bucket_id = 'documents'
         and o.name = v_path
     ) then
    raise exception 'Le justificatif fourni est absent ou invalide.'
      using errcode = '22023';
  end if;

  update public.creances
  set paiement_signale_at = now(),
      paiement_signale_par = v_actor,
      montant_paiement_signale = v_amount,
      preuve_paiement_signalee = p_preuve
  where id = v_creance.id
  returning * into v_creance;

  return jsonb_build_object(
    'success', true,
    'paiement_signale_at', v_creance.paiement_signale_at,
    'paiement_signale_par', v_creance.paiement_signale_par,
    'montant_paiement_signale', v_creance.montant_paiement_signale,
    'preuve_paiement_signalee', v_creance.preuve_paiement_signalee
  );
end;
$$;

create or replace function public.confirmer_encaissement_creance(p_ref text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor uuid;
  v_actor_name text;
  v_reporter_name text;
  v_creance public.creances%rowtype;
  v_amount numeric;
  v_total numeric;
  v_fully_paid boolean;
  v_next_status text;
  v_history jsonb;
  v_client_encours numeric;
begin
  v_actor := public.dce_require_client_creance_role(array['comptable', 'comptabilite', 'daf']);

  select p.full_name into v_actor_name
  from public.profiles p
  where p.id = v_actor;

  select c.* into v_creance
  from public.creances c
  where c.ref = p_ref
    and coalesce(nullif(c.filiale, ''), 'DC Energy') = 'DC Energy'
  for update;

  if not found then
    raise exception 'Facture client DC Energy introuvable.'
      using errcode = 'P0002';
  end if;

  if v_creance.paiement_signale_at is null
     or v_creance.montant_paiement_signale is null
     or v_creance.preuve_paiement_signalee is null then
    raise exception 'Aucun paiement justifié n''attend la confirmation Comptable.'
      using errcode = '22023';
  end if;

  v_amount := round(v_creance.montant_paiement_signale);
  v_total := round(coalesce(v_creance.montant_encaisse, 0) + v_amount);
  if v_amount <= 0 or v_total > coalesce(v_creance.montant, 0) then
    raise exception 'Le paiement signalé ne correspond plus au solde de la facture.'
      using errcode = '22023';
  end if;

  v_fully_paid := v_total >= coalesce(v_creance.montant, 0);
  v_next_status := case
    when v_fully_paid then 'encaissee'
    else v_creance.statut
  end;
  select p.full_name into v_reporter_name
  from public.profiles p
  where p.id = v_creance.paiement_signale_par;

  v_history := coalesce(v_creance.historique_encaissements::jsonb, '[]'::jsonb)
    || jsonb_build_array(jsonb_build_object(
      'date', current_date::text,
      'montant', v_amount,
      'pieceJointe', v_creance.preuve_paiement_signalee,
      'par', coalesce(v_actor_name, 'Comptabilité'),
      'signalePar', coalesce(v_reporter_name, v_creance.paiement_signale_par::text),
      'confirmePar', v_actor
    ));

  update public.creances
  set montant_encaisse = v_total,
      historique_encaissements = v_history,
      piece_jointe_paiement = preuve_paiement_signalee,
      statut = v_next_status,
      date_encaissement = case when v_fully_paid then current_date else date_encaissement end,
      retard = case when v_fully_paid then 0 else retard end,
      paiement_signale_at = null,
      paiement_signale_par = null,
      montant_paiement_signale = null,
      preuve_paiement_signalee = null
  where id = v_creance.id
  returning * into v_creance;

  if v_creance.client is not null then
    update public.clients
    set encours = greatest(0, coalesce(encours, 0) - v_amount)
    where nom = v_creance.client
    returning encours into v_client_encours;
  end if;

  return jsonb_build_object(
    'success', true,
    'statut', v_creance.statut,
    'montant_encaisse', v_creance.montant_encaisse,
    'historique_encaissements', v_creance.historique_encaissements,
    'piece_jointe_paiement', v_creance.piece_jointe_paiement,
    'date_encaissement', v_creance.date_encaissement,
    'retard', v_creance.retard,
    'client_encours', v_client_encours
  );
end;
$$;

create or replace function public.marquer_facture_client_imprimee(p_ref text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor uuid;
  v_creance public.creances%rowtype;
begin
  v_actor := public.dce_require_client_creance_role(array['comptable', 'comptabilite', 'daf']);

  select c.* into v_creance
  from public.creances c
  where c.ref = p_ref
    and coalesce(nullif(c.filiale, ''), 'DC Energy') = 'DC Energy'
  for update;

  if not found then
    raise exception 'Facture client DC Energy introuvable.'
      using errcode = 'P0002';
  end if;

  if v_creance.statut not in ('a_facturer', 'a_echoir', 'encaissee') then
    raise exception 'Cette facture ne peut pas être imprimée.'
      using errcode = '22023';
  end if;

  update public.creances
  set facture_imprimee_at = coalesce(facture_imprimee_at, now()),
      statut = case when statut = 'a_facturer' then 'a_echoir' else statut end
  where id = v_creance.id
  returning * into v_creance;

  return jsonb_build_object(
    'success', true,
    'facture_imprimee_at', v_creance.facture_imprimee_at,
    'statut', v_creance.statut
  );
end;
$$;

revoke all on function public.dce_can_access_client_creances() from public, anon;
revoke all on function public.dce_can_create_client_creances() from public, anon, authenticated;
revoke all on function public.dce_can_report_client_payment() from public, anon;
revoke all on function public.dce_require_client_creance_role(text[]) from public, anon, authenticated;
revoke all on function public.signaler_paiement_creance(text, numeric, text) from public, anon;
revoke all on function public.confirmer_encaissement_creance(text) from public, anon;
revoke all on function public.marquer_facture_client_imprimee(text) from public, anon;
grant execute on function public.dce_can_access_client_creances() to authenticated;
grant execute on function public.dce_can_report_client_payment() to authenticated;
grant execute on function public.signaler_paiement_creance(text, numeric, text) to authenticated;
grant execute on function public.confirmer_encaissement_creance(text) to authenticated;
grant execute on function public.marquer_facture_client_imprimee(text) to authenticated;

alter table public.creances enable row level security;

drop policy if exists creances_dce_sales_finance_read on public.creances;
create policy creances_dce_sales_finance_read
  on public.creances for select to authenticated
  using (
    public.dce_can_access_client_creances()
    and (filiale is null or btrim(filiale) = '' or filiale = 'DC Energy')
  );

drop policy if exists creances_dce_invoice_insert on public.creances;
create policy creances_dce_invoice_insert
  on public.creances for insert to authenticated
  with check (
    public.dce_can_create_client_creances()
    and (filiale is null or btrim(filiale) = '' or filiale = 'DC Energy')
  );

do $$
begin
  if exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'creances'
      and policyname = 'app_record_ownership_guard'
  ) then
    execute 'drop policy app_record_ownership_guard on public.creances';
    execute $policy$
      create policy app_record_ownership_select_guard
        on public.creances as restrictive for select to authenticated
        using (
          public.can_access_app_record(
            created_by_profile_id, 'creances', statut::text, filiale::text, last_action_by_profile_id
          )
          or (
            public.dce_can_access_client_creances()
            and (filiale is null or btrim(filiale) = '' or filiale = 'DC Energy')
          )
        )
    $policy$;
    execute $policy$
      create policy app_record_ownership_insert_guard
        on public.creances as restrictive for insert to authenticated
        with check (
          public.can_access_app_record(
            created_by_profile_id, 'creances', statut::text, filiale::text, last_action_by_profile_id
          )
        )
    $policy$;
    execute $policy$
      create policy app_record_ownership_update_guard
        on public.creances as restrictive for update to authenticated
        using (false)
        with check (false)
    $policy$;
    execute $policy$
      create policy app_record_ownership_delete_guard
        on public.creances as restrictive for delete to authenticated
        using (
          public.can_access_app_record(
            created_by_profile_id, 'creances', statut::text, filiale::text, last_action_by_profile_id
          )
        )
    $policy$;
  end if;
end;
$$;

drop policy if exists creances_no_direct_update on public.creances;
create policy creances_no_direct_update
  on public.creances as restrictive for update to authenticated
  using (false)
  with check (false);

revoke update on public.creances from public, anon, authenticated;

drop policy if exists dce_client_payment_evidence_read on storage.objects;
create policy dce_client_payment_evidence_read
  on storage.objects for select to authenticated
  using (
    bucket_id = 'documents'
    and name like 'preuves-paiement-clients/%'
    and public.dce_can_access_client_creances()
  );

drop policy if exists dce_client_payment_evidence_read_guard on storage.objects;
create policy dce_client_payment_evidence_read_guard
  on storage.objects as restrictive for select to authenticated
  using (
    bucket_id <> 'documents'
    or name not like 'preuves-paiement-clients/%'
    or public.dce_can_access_client_creances()
  );

drop policy if exists dce_client_payment_evidence_insert on storage.objects;
create policy dce_client_payment_evidence_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'documents'
    and name like 'preuves-paiement-clients/%'
    and public.dce_can_report_client_payment()
  );

drop policy if exists dce_client_payment_evidence_insert_guard on storage.objects;
create policy dce_client_payment_evidence_insert_guard
  on storage.objects as restrictive for insert to authenticated
  with check (
    bucket_id <> 'documents'
    or name not like 'preuves-paiement-clients/%'
    or public.dce_can_report_client_payment()
  );

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1
       from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'creances'
     ) then
    alter publication supabase_realtime add table public.creances;
  end if;
end;
$$;

commit;
