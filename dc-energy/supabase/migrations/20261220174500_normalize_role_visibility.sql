begin;

create or replace function public.normalize_dce_access_role(p_role text)
returns text
language sql
immutable
set search_path = pg_catalog, public
as $$
  select case lower(btrim(coalesce(p_role, '')))
    when 'comptable' then 'comptabilite'
    when 'daf' then 'comptabilite'
    when 'directeur_operations' then 'operations'
    else lower(btrim(coalesce(p_role, '')))
  end;
$$;

revoke all on function public.normalize_dce_access_role(text) from public, anon;
grant execute on function public.normalize_dce_access_role(text) to authenticated;

create or replace function public.can_process_assigned_stage(
  p_table_name text,
  p_status text,
  p_record_scope text,
  p_owner_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_scope text := public.current_app_scope();
  v_owner_scope text;
  v_role text := public.normalize_dce_access_role(public.current_app_role());
  v_ok boolean;
  v_hr_tables text[] := array[
    'conges', 'contrats_travail', 'employes', 'pointages',
    'employe_documents', 'onboarding_checklists', 'bulletins_paie', 'performances'
  ];
begin
  if auth.uid() is null or v_scope is null then
    return false;
  end if;

  if v_scope <> 'groupe'
     and public.normalize_app_scope(p_record_scope) <> ''
     and public.normalize_app_scope(p_record_scope) <> v_scope then
    return false;
  end if;

  if p_owner_id is not null then
    select public.normalize_app_scope(p.scope)
      into v_owner_scope
    from public.profiles p
    where p.id = p_owner_id;
    if v_scope <> 'groupe' and coalesce(v_owner_scope, '') <> '' and v_owner_scope <> v_scope then
      return false;
    end if;
  elsif v_scope <> 'groupe' and public.normalize_app_scope(p_record_scope) = '' then
    if not (p_table_name = any (v_hr_tables)) then
      return false;
    end if;
  end if;

  v_ok := case p_table_name
    when 'demandes_achat' then
      (v_role = 'achats' and p_status in ('attente_achats', 'consultation_fournisseurs'))
      or (v_role = 'controle' and p_status = 'attente_validation_fournisseur')
      or (v_role in ('dg', 'dga') and p_status in (
        'attente_achats', 'consultation_fournisseurs',
        'attente_validation_fournisseur',
        'attente_dg', 'attente_validation_dg_fournisseur'
      ))
    when 'autorisations_paiement' then
      (v_role = 'comptabilite' and p_status in ('attente_comptable', 'attente_comptable_pm', 'autorisee'))
      or (v_role = 'controle' and p_status = 'attente_controle_interne')
      or (v_role = 'achats' and p_status = 'attente_achats_justificatif')
      or (v_role in ('dg', 'dga') and p_status in (
        'attente_comptable', 'attente_comptable_pm', 'autorisee',
        'attente_controle_interne', 'attente_achats_justificatif', 'attente_dg'
      ))
    when 'decaissements' then
      (v_role = 'comptabilite' and p_status in ('attente_comptable', 'attente_decaissement'))
      or (v_role = 'controle' and p_status = 'attente_controle')
      or (v_role = 'achats' and p_status = 'attente_achats_justificatif')
      or (v_role in ('dg', 'dga') and p_status in (
        'attente_comptable', 'attente_decaissement', 'attente_controle',
        'attente_achats_justificatif', 'attente_dg'
      ))
    when 'commandes_clients' then
      (v_role = 'commercial' and p_status = 'attente_commercial')
      or (v_role = 'comptabilite' and p_status = 'attente_comptable_seuil')
      or (v_role = 'controle' and p_status in (
        'attente_controle_seuil', 'attente_controle_bc', 'attente_controle_interne_vente'
      ))
      or (v_role = 'operations' and p_status in (
        'attente_operations', 'en_cours', 'attente_controle_interne_vente'
      ))
      or (v_role in ('dg', 'dga') and p_status in (
        'attente_commercial', 'attente_comptable_seuil',
        'attente_controle_seuil', 'attente_controle_bc', 'attente_controle_interne_vente',
        'attente_operations', 'en_cours', 'attente_dg_final'
      ))
    when 'contrats' then
      (v_role = 'controle' and p_status = 'attente_controle')
      or (v_role in ('dg', 'dga') and p_status in ('attente_controle', 'attente_signature_dg'))
    when 'employes' then
      (v_role = 'controle' and p_status = 'attente_controle_interne')
      or (v_role = 'rh')
      or (v_role in ('dg', 'dga'))
    when 'contrats_travail' then
      (v_role = 'controle' and p_status = 'attente_controle_interne')
      or (v_role = 'rh')
      or (v_role in ('dg', 'dga') and p_status in ('attente_controle_interne', 'attente_dg'))
    when 'conges' then
      (v_role = 'controle' and p_status = 'attente_controle_interne')
      or (v_role = 'rh')
      or (v_role in ('dg', 'dga') and p_status in ('attente_controle_interne', 'attente_dg'))
    when 'intentions_commande' then
      (v_role in ('dg', 'dga') and p_status in ('attente_dg', 'validee', 'envoyee', 'reponse_recue'))
      or (v_role = 'operations' and p_status in (
        'validee', 'envoyee', 'reponse_recue', 'envoyee_sonap', 'validee_sonap'
      ))
    when 'rapprochements_bancaires' then
      v_role in ('controle', 'dg', 'dga') and p_status = 'attente_controle'
    when 'demandes_impression' then
      v_role in ('secretariat_general', 'dg', 'dga')
    else false
  end;

  return coalesce(v_ok, false);
end;
$$;

create or replace function public.can_view_emitted_purchase_order(
  p_status text,
  p_record_scope text,
  p_owner_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_scope text := public.current_app_scope();
  v_role text := public.normalize_dce_access_role(public.current_app_role());
  v_owner_scope text;
begin
  if auth.uid() is null
     or v_scope is null
     or v_role is null
     or p_status is null
     or p_status not in ('bc_emis', 'cloture_achat')
     or v_role not in ('achats', 'comptabilite', 'dg', 'dga', 'administrateur') then
    return false;
  end if;

  if v_scope <> 'groupe'
     and coalesce(public.normalize_app_scope(p_record_scope), '') not in ('', v_scope) then
    return false;
  end if;

  if p_owner_id is not null then
    select public.normalize_app_scope(p.scope)
      into v_owner_scope
    from public.profiles p
    where p.id = p_owner_id;

    if found
       and v_scope <> 'groupe'
       and coalesce(v_owner_scope, '') not in ('', v_scope) then
      return false;
    end if;
  end if;

  return true;
end;
$$;

revoke all on function public.can_process_assigned_stage(text, text, text, uuid) from public, anon;
grant execute on function public.can_process_assigned_stage(text, text, text, uuid) to authenticated;
revoke all on function public.can_view_emitted_purchase_order(text, text, uuid) from public, anon;
grant execute on function public.can_view_emitted_purchase_order(text, text, uuid) to authenticated;

commit;
