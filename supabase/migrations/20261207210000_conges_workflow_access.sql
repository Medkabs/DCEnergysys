begin;

create or replace function public.est_employe_concerne_conge(p_employe_ref text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.profiles p
    join public.employes e on e.id = p.employee_id
    where p.id = auth.uid()
      and p.actif = true
      and e.ref = p_employe_ref
      and (
        public.current_app_scope() = 'groupe'
        or public.normalize_app_scope(e.filiale) = public.current_app_scope()
      )
  );
$$;

revoke all on function public.est_employe_concerne_conge(text) from public, anon;
grant execute on function public.est_employe_concerne_conge(text) to authenticated;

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
  v_role text := public.current_app_role();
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
    if v_scope <> 'groupe' and coalesce(v_owner_scope, '') <> v_scope then
      return false;
    end if;
  elsif v_scope <> 'groupe' and public.normalize_app_scope(p_record_scope) = '' then
    return false;
  end if;

  return case p_table_name
    when 'demandes_achat' then
      (v_role = 'achats' and p_status in ('attente_achats', 'consultation_fournisseurs'))
      or (v_role = 'controle' and p_status = 'attente_validation_fournisseur')
    when 'autorisations_paiement' then
      (v_role = 'comptabilite' and p_status in ('attente_comptable', 'attente_comptable_pm'))
      or (v_role = 'controle' and p_status = 'attente_controle_interne')
      or (v_role = 'achats' and p_status = 'attente_achats_justificatif')
    when 'decaissements' then
      (v_role = 'comptabilite' and p_status in ('attente_comptable', 'attente_decaissement'))
      or (v_role = 'controle' and p_status = 'attente_controle')
      or (v_role = 'achats' and p_status = 'attente_achats_justificatif')
    when 'commandes_clients' then
      (v_role = 'commercial' and p_status = 'attente_commercial')
      or (v_role = 'comptabilite' and p_status = 'attente_comptable_seuil')
      or (v_role = 'controle' and p_status in (
        'attente_controle_seuil', 'attente_controle_bc', 'attente_controle_interne_vente'
      ))
      or (v_role = 'operations' and p_status in (
        'attente_operations', 'en_cours', 'attente_controle_interne_vente'
      ))
    when 'contrats' then
      v_role = 'controle' and p_status = 'attente_controle'
    when 'employes' then
      v_role = 'controle' and p_status = 'attente_controle_interne'
    when 'contrats_travail' then
      v_role = 'controle' and p_status = 'attente_controle_interne'
    when 'conges' then
      v_role = 'controle' and p_status = 'attente_controle_interne'
    when 'rapprochements_bancaires' then
      v_role = 'controle' and p_status = 'attente_controle'
    when 'demandes_impression' then
      v_role = 'secretariat_general'
    else false
  end;
end;
$$;

drop policy if exists app_record_ownership_guard on public.conges;
create policy app_record_ownership_guard on public.conges
  as restrictive for all to authenticated
  using (
    public.can_access_app_record(
      created_by_profile_id, 'conges', statut::text, filiale::text, last_action_by_profile_id
    )
    or public.est_employe_concerne_conge(employe_ref)
  )
  with check (
    public.can_access_app_record(
      created_by_profile_id, 'conges', statut::text, filiale::text, last_action_by_profile_id
    )
    or public.est_employe_concerne_conge(employe_ref)
  );

drop policy if exists conges_self_service_read on public.conges;
create policy conges_self_service_read on public.conges
  for select to authenticated
  using (public.est_employe_concerne_conge(employe_ref));

drop policy if exists conges_self_service_insert on public.conges;
create policy conges_self_service_insert on public.conges
  for insert to authenticated
  with check (
    public.est_employe_concerne_conge(employe_ref)
    and statut = 'attente_controle_interne'
  );

drop policy if exists conges_ci_assigned_read on public.conges;
create policy conges_ci_assigned_read on public.conges
  for select to authenticated
  using (
    public.can_process_assigned_stage('conges', statut::text, filiale::text, created_by_profile_id)
    or last_action_by_profile_id = auth.uid()
  );

drop policy if exists conges_ci_assigned_update on public.conges;
create policy conges_ci_assigned_update on public.conges
  for update to authenticated
  using (
    public.can_process_assigned_stage('conges', statut::text, filiale::text, created_by_profile_id)
  )
  with check (last_action_by_profile_id = auth.uid());

commit;
