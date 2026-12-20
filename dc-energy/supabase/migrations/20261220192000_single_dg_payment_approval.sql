begin;

alter function public.record_workflow_approval(text, uuid, text, text, text)
  rename to dce_record_workflow_approval_legacy;

revoke all on function public.dce_record_workflow_approval_legacy(text, uuid, text, text, text)
  from public, anon, authenticated;

create or replace function public.garde_approbation_paiement()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or public.current_app_role() = 'administrateur' then
    return new;
  end if;
  if current_setting('dce.payment_workflow_approval', true) = 'on' then
    return new;
  end if;

  if new.decision_autorisee is distinct from old.decision_autorisee
     or new.decision_autorisee_par is distinct from old.decision_autorisee_par
     or new.decision_autorisee_par_id is distinct from old.decision_autorisee_par_id
     or new.decision_autorisee_profil is distinct from old.decision_autorisee_profil
     or new.decision_autorisee_le is distinct from old.decision_autorisee_le
     or new.decision_confirmee_par is distinct from old.decision_confirmee_par
     or new.decision_confirmee_par_id is distinct from old.decision_confirmee_par_id
     or new.decision_confirmee_profil is distinct from old.decision_confirmee_profil
     or new.decision_confirmee_le is distinct from old.decision_confirmee_le
     or new.decision_partiel is distinct from old.decision_partiel
     or new.decision_pct is distinct from old.decision_pct
     or new.decision_directive is distinct from old.decision_directive
     or new.montant_autorise is distinct from old.montant_autorise
     or new.directive is distinct from old.directive
     or (new.statut is distinct from old.statut and new.statut = 'autorisee')
     or (
       old.statut = 'attente_dg'
       and new.statut is distinct from old.statut
       and new.statut = 'attente_controle_interne'
     ) then
    raise exception 'Les décisions DG/DGA de paiement doivent passer par record_workflow_approval.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_garde_approbation_paiement on public.autorisations_paiement;
create trigger trg_garde_approbation_paiement
before update on public.autorisations_paiement
for each row execute function public.garde_approbation_paiement();
revoke all on function public.garde_approbation_paiement()
  from public, anon, authenticated;

create function public.record_workflow_approval(
  p_table_name text,
  p_record_id uuid,
  p_stage text,
  p_decision text,
  p_comment text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_statut text;
  v_decision_autorisee boolean;
  v_decision_partiel boolean;
  v_result jsonb;
begin
  if p_table_name is distinct from 'autorisations_paiement' then
    return public.dce_record_workflow_approval_legacy(
      p_table_name, p_record_id, p_stage, p_decision, p_comment
    );
  end if;

  if auth.uid() is null or coalesce(public.current_app_role(), '') not in ('dg', 'dga') then
    raise exception 'Accès refusé : seuls les profils DG/DGA actifs peuvent effectuer cette validation.'
      using errcode = '42501';
  end if;
  if p_record_id is null then
    raise exception 'Identifiant du dossier obligatoire.';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'Décision invalide. Valeurs permises : approved ou rejected.';
  end if;
  if p_stage = 'payment_confirmation' then
    raise exception 'Un seul visa DG ou DGA suffit. Utilisez payment_authorization.';
  end if;
  if p_stage is distinct from 'payment_authorization' then
    raise exception 'Combinaison table/étape non autorisée.';
  end if;

  select statut, decision_autorisee, decision_partiel
    into v_statut, v_decision_autorisee, v_decision_partiel
    from public.autorisations_paiement
    where id = p_record_id
    for update;
  if not found then
    raise exception 'Autorisation de paiement introuvable.';
  end if;
  if v_statut <> 'attente_dg' then
    raise exception 'Ce paiement n''est pas en attente de décision DG/DGA.';
  end if;
  if p_decision = 'approved' and v_decision_autorisee is true then
    raise exception 'Ce paiement possède déjà un visa DG/DGA.';
  end if;

  perform set_config('dce.payment_workflow_approval', 'on', true);
  v_result := public.dce_record_workflow_approval_legacy(
    p_table_name, p_record_id, p_stage, p_decision, p_comment
  );

  if p_decision = 'approved' then
    update public.autorisations_paiement
    set statut = 'autorisee',
        jours = 0,
        decision_confirmee_par = null,
        decision_confirmee_par_id = null,
        decision_confirmee_profil = null,
        decision_confirmee_le = null,
        decision_partiel = case when v_decision_partiel is true then decision_partiel else false end,
        decision_pct = case when v_decision_partiel is true then decision_pct else null end,
        decision_directive = case when v_decision_partiel is true then decision_directive else null end,
        montant_autorise = case when v_decision_partiel is true then montant_autorise else null end,
        directive = case when v_decision_partiel is true then directive else null end
    where id = p_record_id;
  else
    update public.autorisations_paiement
    set statut = 'attente_controle_interne',
        jours = 0,
        decision_autorisee = false,
        decision_autorisee_par = null,
        decision_autorisee_par_id = null,
        decision_autorisee_profil = null,
        decision_autorisee_le = null,
        decision_confirmee_par = null,
        decision_confirmee_par_id = null,
        decision_confirmee_profil = null,
        decision_confirmee_le = null,
        decision_partiel = false,
        decision_pct = null,
        decision_directive = null,
        montant_autorise = null,
        directive = null
    where id = p_record_id;
  end if;

  return v_result || jsonb_build_object(
    'single_approver', true,
    'status', case when p_decision = 'approved' then 'autorisee' else 'attente_controle_interne' end
  );
end;
$$;

revoke all on function public.record_workflow_approval(text, uuid, text, text, text)
  from public, anon;
grant execute on function public.record_workflow_approval(text, uuid, text, text, text)
  to authenticated;

create or replace function public.autoriser_paiement_partiel_atomique(
  p_id uuid,
  p_pct numeric,
  p_directive text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_statut text;
  v_decision_autorisee boolean;
  v_montant numeric;
  v_montant_autorise numeric;
  v_result jsonb;
begin
  if auth.uid() is null or coalesce(public.current_app_role(), '') not in ('dg', 'dga') then
    raise exception 'Accès refusé : réservé au DG/DGA.'
      using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'Identifiant du paiement obligatoire.';
  end if;
  if p_pct is null or not (p_pct > 0 and p_pct < 100) then
    raise exception 'Le pourcentage doit être compris entre 1 et 99.';
  end if;
  if nullif(btrim(p_directive), '') is null
     or position(p_pct::text in p_directive) = 0 then
    raise exception 'La directive doit reprendre le pourcentage autorisé.';
  end if;

  select statut, decision_autorisee, montant
    into v_statut, v_decision_autorisee, v_montant
    from public.autorisations_paiement
    where id = p_id
    for update;
  if not found then
    raise exception 'Autorisation de paiement introuvable.';
  end if;
  if v_statut <> 'attente_dg' or v_decision_autorisee is true then
    raise exception 'Le paiement n''est pas disponible pour un premier visa.';
  end if;
  if v_montant is null or v_montant <= 0 then
    raise exception 'Le montant du paiement est invalide.';
  end if;

  v_montant_autorise := round(v_montant * p_pct / 100);

  perform set_config('dce.payment_workflow_approval', 'on', true);
  update public.autorisations_paiement
  set decision_partiel = true,
      decision_pct = p_pct,
      decision_directive = btrim(p_directive),
      directive = btrim(p_directive),
      montant_autorise = v_montant_autorise
  where id = p_id;

  v_result := public.record_workflow_approval(
    'autorisations_paiement',
    p_id,
    'payment_authorization',
    'approved',
    btrim(p_directive)
  );

  return v_result || jsonb_build_object(
    'success', true,
    'authorized_amount', v_montant_autorise
  );
end;
$$;

revoke all on function public.autoriser_paiement_partiel_atomique(uuid, numeric, text)
  from public, anon;
grant execute on function public.autoriser_paiement_partiel_atomique(uuid, numeric, text)
  to authenticated;

revoke all on function public.enregistrer_autorisation_partielle(uuid, numeric, text)
  from public, anon, authenticated;

update public.autorisations_paiement
set statut = 'autorisee',
    jours = 0,
    decision_confirmee_par = null,
    decision_confirmee_par_id = null,
    decision_confirmee_profil = null,
    decision_confirmee_le = null
where statut = 'attente_dg'
  and decision_autorisee is true;

do $$
declare
  v_restes jsonb;
  v_valeur text;
  v_changed boolean := false;
  v_paiement record;
begin
  select valeur
    into v_valeur
    from public.parametres_groupe
    where cle = 'dce_restes_a_payer'
    for update;

  if not found or nullif(btrim(v_valeur), '') is null then
    v_restes := '[]'::jsonb;
  else
    v_restes := v_valeur::jsonb;
  end if;

  if jsonb_typeof(v_restes) is distinct from 'array' then
    raise exception 'Le paramètre dce_restes_a_payer doit contenir un tableau JSON.';
  end if;

  for v_paiement in
    select ref, montant, montant_autorise, directive, fournisseur
      from public.autorisations_paiement
      where statut = 'autorisee'
        and decision_partiel is true
        and montant is not null
        and montant_autorise > 0
        and montant_autorise < montant
        and ref is not null
  loop
    if not exists (
      select 1
        from jsonb_array_elements(v_restes) as item(value)
        where item.value->>'ref' = v_paiement.ref || '-R1'
    ) then
      v_restes := v_restes || jsonb_build_array(jsonb_build_object(
        'ref', v_paiement.ref || '-R1',
        'origine', v_paiement.ref,
        'montant', v_paiement.montant - v_paiement.montant_autorise,
        'directive', v_paiement.directive,
        'statut', 'reste_a_payer',
        'fournisseur', v_paiement.fournisseur
      ));
      v_changed := true;
    end if;
  end loop;

  if v_changed then
    insert into public.parametres_groupe (cle, valeur)
    values ('dce_restes_a_payer', v_restes::text)
    on conflict (cle) do update set valeur = excluded.valeur;
  end if;
end;
$$;

commit;
