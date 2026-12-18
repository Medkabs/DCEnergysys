-- Commercial : chèque signé obligatoire.
-- Comptable : encaissement après rapprochement, avec reçu de la Banque obligatoire.

alter table public.creances
  add column if not exists recu_banque text;

create or replace function public.dce_can_confirm_client_encaissement()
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
            and p.role = any(array['comptable', 'comptabilite', 'daf']::text[])
          )
        )
    );
$$;

revoke all on function public.dce_can_confirm_client_encaissement() from public, anon, authenticated;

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
    raise exception 'Le chèque signé est obligatoire.'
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
    raise exception 'Le chèque signé fourni est absent ou invalide.'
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

drop function if exists public.confirmer_encaissement_creance(text);

create or replace function public.confirmer_encaissement_creance(
  p_ref text,
  p_recu_banque text
)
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
  v_receipt jsonb;
  v_path text;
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

  if nullif(p_recu_banque, '') is null then
    raise exception 'Le reçu de la Banque est obligatoire pour encaisser.'
      using errcode = '22023';
  end if;

  v_receipt := p_recu_banque::jsonb;
  v_path := v_receipt->>'url';
  if jsonb_typeof(v_receipt) <> 'object'
     or nullif(v_receipt->>'name', '') is null
     or v_path is null
     or left(v_path, length('recus-banque-encaissement/')) <> 'recus-banque-encaissement/'
     or not exists (
       select 1
       from storage.objects o
       where o.bucket_id = 'documents'
         and o.name = v_path
     ) then
    raise exception 'Le reçu de la Banque fourni est absent ou invalide.'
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
      'recuBanque', p_recu_banque,
      'par', coalesce(v_actor_name, 'Comptabilité'),
      'signalePar', coalesce(v_reporter_name, v_creance.paiement_signale_par::text),
      'confirmePar', v_actor
    ));

  update public.creances
  set montant_encaisse = v_total,
      historique_encaissements = v_history,
      piece_jointe_paiement = preuve_paiement_signalee,
      recu_banque = p_recu_banque,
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
    'recu_banque', v_creance.recu_banque,
    'date_encaissement', v_creance.date_encaissement,
    'retard', v_creance.retard,
    'client_encours', v_client_encours
  );
end;
$$;

revoke all on function public.confirmer_encaissement_creance(text, text) from public, anon;
grant execute on function public.confirmer_encaissement_creance(text, text) to authenticated;

drop policy if exists dce_bank_receipt_read on storage.objects;
create policy dce_bank_receipt_read
  on storage.objects for select to authenticated
  using (
    bucket_id = 'documents'
    and name like 'recus-banque-encaissement/%'
    and public.dce_can_access_client_creances()
  );

drop policy if exists dce_bank_receipt_read_guard on storage.objects;
create policy dce_bank_receipt_read_guard
  on storage.objects as restrictive for select to authenticated
  using (
    bucket_id <> 'documents'
    or name not like 'recus-banque-encaissement/%'
    or public.dce_can_access_client_creances()
  );

drop policy if exists dce_bank_receipt_insert on storage.objects;
create policy dce_bank_receipt_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'documents'
    and name like 'recus-banque-encaissement/%'
    and public.dce_can_confirm_client_encaissement()
  );

drop policy if exists dce_bank_receipt_insert_guard on storage.objects;
create policy dce_bank_receipt_insert_guard
  on storage.objects as restrictive for insert to authenticated
  with check (
    bucket_id <> 'documents'
    or name not like 'recus-banque-encaissement/%'
    or public.dce_can_confirm_client_encaissement()
  );
