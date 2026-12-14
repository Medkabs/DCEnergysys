-- Fix: conges.controle_valide_le is TEXT — COALESCE with now() (timestamptz) failed
-- with « COALESCE types text and timestamp with time zone cannot be matched ».

create or replace function public.record_workflow_approval(
  p_table_name text,
  p_record_id uuid,
  p_stage text,
  p_decision text,
  p_comment text default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_role text;
  v_name text;
  v_ref text;
  v_statut text;
  v_existing_authorizer uuid;
  v_ok boolean;
  v_today text := to_char((now() at time zone 'Africa/Conakry')::date, 'YYYY-MM-DD');
begin
  v_role := public.current_app_role();
  if auth.uid() is null or v_role not in ('dg', 'dga') then
    raise exception 'Accès refusé : seuls les profils DG/DGA actifs peuvent effectuer cette validation.' using errcode = '42501';
  end if;
  if p_record_id is null then raise exception 'Identifiant du dossier obligatoire.'; end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Décision invalide. Valeurs permises : approved ou rejected.';
  end if;
  v_ok := p_decision = 'approved';
  select full_name into v_name from public.profiles where id = auth.uid() and actif = true;

  if p_table_name = 'demandes_achat' and p_stage = 'dg_confirmation' then
    select ref, statut into v_ref, v_statut from public.demandes_achat where id = p_record_id for update;
    if not found then raise exception 'Demande d''achat introuvable.'; end if;
    if v_statut <> 'attente_dg' then raise exception 'Cette demande n''est pas en attente du DG.'; end if;
    update public.demandes_achat set
      dg_confirme_par = coalesce(v_name, auth.jwt()->>'email'), dg_confirme_le = now(),
      statut = case when v_ok then 'consultation_fournisseurs' else 'attente_achats' end
    where id = p_record_id;

  elsif p_table_name = 'autorisations_paiement' and p_stage = 'payment_authorization' then
    select ref, statut into v_ref, v_statut from public.autorisations_paiement where id = p_record_id for update;
    if not found then raise exception 'Autorisation de paiement introuvable.'; end if;
    if v_statut <> 'attente_dg' then raise exception 'Ce paiement n''a pas encore été vérifié par le Contrôle Interne.'; end if;
    update public.autorisations_paiement set
      decision_autorisee = v_ok,
      decision_autorisee_par = coalesce(v_name, auth.jwt()->>'email'),
      decision_autorisee_par_id = auth.uid(),
      decision_autorisee_profil = v_role,
      decision_autorisee_le = now(),
      statut = case when v_ok then 'attente_dg' else 'attente_controle_interne' end
    where id = p_record_id;

  elsif p_table_name = 'autorisations_paiement' and p_stage = 'payment_confirmation' then
    select ref, decision_autorisee_par_id into v_ref, v_existing_authorizer
      from public.autorisations_paiement where id = p_record_id for update;
    if not found then raise exception 'Autorisation de paiement introuvable.'; end if;
    if v_ok then
      if not exists (select 1 from public.autorisations_paiement where id = p_record_id and decision_autorisee = true) then
        raise exception 'Le paiement doit être autorisé avant sa confirmation.';
      end if;
      if v_existing_authorizer is null then
        raise exception 'L''identité du premier approbateur est absente. Réexécutez l''autorisation initiale avant la confirmation.';
      end if;
      if v_existing_authorizer = auth.uid() then
        raise exception 'La confirmation doit être effectuée par un autre responsable que celui ayant autorisé le paiement.';
      end if;
    end if;
    update public.autorisations_paiement set
      decision_confirmee_par = coalesce(v_name, auth.jwt()->>'email'),
      decision_confirmee_par_id = auth.uid(),
      decision_confirmee_profil = v_role,
      decision_confirmee_le = now(),
      statut = case when v_ok then 'autorisee' else 'attente_controle_interne' end
    where id = p_record_id;

  elsif p_table_name = 'commandes_clients' and p_stage = 'customer_order' then
    select ref into v_ref from public.commandes_clients where id = p_record_id for update;
    if not found then raise exception 'Commande client introuvable.'; end if;
    update public.commandes_clients set
      valide_par_dg_dga = coalesce(v_name, auth.jwt()->>'email'), valide_par_dg_dga_le = now(),
      statut = case when v_ok then 'en_cours' else 'attente_operations' end
    where id = p_record_id;

  elsif p_table_name = 'employes' and p_stage = 'employee' then
    select ref, statut_validation_dg into v_ref, v_statut from public.employes where id = p_record_id for update;
    if not found then raise exception 'Fiche employé introuvable.'; end if;
    if v_ok and coalesce(v_statut, '') not in ('attente_dg', 'attente_controle_interne') then
      raise exception 'Le dossier n''est pas en attente de validation.';
    end if;
    update public.employes set
      statut_validation_dg = case when v_ok then 'valide' else 'rejete' end,
      valide_par_dg = coalesce(v_name, auth.jwt()->>'email'),
      date_validation_dg = now(),
      motif_rejet = case when v_ok then null else nullif(trim(p_comment), '') end
    where id = p_record_id;

  elsif p_table_name = 'contrats_travail' and p_stage = 'employment_contract' then
    select ref, statut into v_ref, v_statut from public.contrats_travail where id = p_record_id for update;
    if not found then raise exception 'Contrat de travail introuvable.'; end if;
    if v_ok and coalesce(v_statut, '') not in ('attente_dg', 'attente_controle_interne') then
      raise exception 'Le contrat n''est pas en attente de validation.';
    end if;
    update public.contrats_travail set
      statut = case when v_ok then 'valide' else 'rejete' end,
      valide_par_dg = coalesce(v_name, auth.jwt()->>'email'),
      date_validation_dg = now(),
      motif_rejet = case when v_ok then null else nullif(trim(p_comment), '') end
    where id = p_record_id;

  elsif p_table_name = 'conges' and p_stage = 'leave' then
    select ref, statut into v_ref, v_statut from public.conges where id = p_record_id for update;
    if not found then raise exception 'Demande de congé introuvable.'; end if;
    if coalesce(v_statut, '') not in ('attente_dg', 'attente_controle_interne') then
      raise exception 'Cette demande de congé n''est pas en attente de décision.';
    end if;
    update public.conges set
      statut = case when v_ok then 'valide' else 'rejete' end,
      valide_par_dg = coalesce(v_name, auth.jwt()->>'email'),
      date_validation = now(),
      controle_valide_par = coalesce(
        controle_valide_par,
        case when v_statut = 'attente_controle_interne' then coalesce(v_name, auth.jwt()->>'email') else null end
      ),
      -- colonne TEXT (pas timestamptz)
      controle_valide_le = coalesce(
        controle_valide_le,
        case when v_statut = 'attente_controle_interne' then v_today else null end
      )
    where id = p_record_id;

  else
    raise exception 'Combinaison table/étape non autorisée.';
  end if;

  insert into public.workflow_approvals (table_name, record_id, record_ref, stage, decision, comment, decided_by, decided_by_name, decided_by_role)
  values (p_table_name, p_record_id, v_ref, p_stage, p_decision, nullif(trim(p_comment), ''), auth.uid(), coalesce(v_name, auth.jwt()->>'email'), v_role);

  return jsonb_build_object('success', true, 'table', p_table_name, 'record_id', p_record_id, 'record_ref', v_ref,
    'stage', p_stage, 'decision', p_decision, 'decided_by_role', v_role, 'decided_at', now());
end;
$$;
