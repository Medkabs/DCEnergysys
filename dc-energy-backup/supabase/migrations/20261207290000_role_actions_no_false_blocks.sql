-- Empêcher les mêmes blocages que CI / congés pour les autres rôles :
--  * soumettre_modification_employe : RH + DG/DGA (agissant pour RH)
--  * peut_ecrire_parametre : clés carburant pour la Comptabilité
--  * caisse_comptages : DG/DGA peuvent écrire (agissant pour Comptable / Contrôle)
--  * employes INSERT : aligner employee_registration sur dg/dga (rbac_exec_insert existe déjà)

create or replace function public.soumettre_modification_employe(
  p_employe_id uuid,
  p_modifications jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := public.current_app_role();
  v_scope text := public.current_app_scope();
  v_employe public.employes%rowtype;
  v_request jsonb;
  v_nom text;
  v_stamp text;
begin
  if auth.uid() is null or v_role not in ('administrateur', 'rh', 'dg', 'dga') then
    raise exception 'Seuls les RH (ou la DG/DGA agissant pour les RH) et l''administrateur peuvent soumettre une modification de dossier.' using errcode = '42501';
  end if;
  select * into v_employe from public.employes where id = p_employe_id for update;
  if not found then raise exception 'Dossier employé introuvable.'; end if;
  if v_scope is null or (v_scope <> 'groupe' and coalesce(public.normalize_app_scope(v_employe.filiale), '') <> v_scope) then
    raise exception 'Ce dossier employé est hors de votre périmètre.' using errcode = '42501';
  end if;
  if not coalesce(v_employe.approval_exempt, false) and coalesce(v_employe.statut_validation_dg, '') <> 'valide' then
    raise exception 'Le dossier employé doit d''abord être validé avant d''être modifié.';
  end if;
  if v_employe.modification_en_attente->>'statut' in ('attente_controle_interne', 'attente_dg') then
    raise exception 'Une modification de ce dossier est déjà en attente de validation.';
  end if;
  if v_employe.position_level in ('administrator', 'executive')
     or (v_employe.department = 'controle' and v_employe.position_level = 'specialist')
     or exists (
       select 1 from public.profiles p
       where p.employee_id = v_employe.id
         and (p.role in ('administrateur', 'dg', 'dga')
           or (p.role = 'controle' and p.position_level = 'specialist'))
     ) then
    raise exception 'Ce profil n''est pas éligible aux modifications RH.';
  end if;
  if p_modifications is null
     or jsonb_typeof(p_modifications) <> 'object'
     or p_modifications - array['nom', 'poste', 'department', 'service', 'positionLevel', 'positionCode', 'typeContrat', 'dateEmbauche', 'salaireBase'] <> '{}'::jsonb
     or not (p_modifications ?& array['nom', 'poste', 'department', 'service', 'positionLevel', 'positionCode', 'typeContrat', 'dateEmbauche', 'salaireBase']) then
    raise exception 'La liste des champs modifiés est invalide.';
  end if;
  if nullif(trim(p_modifications->>'nom'), '') is null
     or nullif(trim(p_modifications->>'poste'), '') is null
     or nullif(trim(p_modifications->>'department'), '') is null
     or p_modifications->>'service' is null
     or p_modifications->>'positionLevel' is null
     or p_modifications->>'typeContrat' is null
     or p_modifications->>'dateEmbauche' is null
     or p_modifications->>'department' not in ('achats', 'comptabilite', 'controle', 'commercial', 'operations', 'projets_marches', 'secretariat_general', 'rh', 'transitaire')
     or p_modifications->>'positionLevel' not in ('administrator', 'executive', 'director', 'employee', 'specialist')
     or p_modifications->>'typeContrat' not in ('CDI', 'CDD', 'Consultant', 'Stage')
     or p_modifications->>'dateEmbauche' !~ '^\d{4}-\d{2}-\d{2}$'
     or jsonb_typeof(p_modifications->'salaireBase') is distinct from 'number'
     or (p_modifications->>'salaireBase')::numeric <= 0 then
    raise exception 'Les informations du dossier employé sont invalides.';
  end if;
  perform (p_modifications->>'dateEmbauche')::date;

  select full_name into v_nom from public.profiles where id = auth.uid() and actif = true;
  v_nom := coalesce(v_nom, auth.jwt()->>'email');
  if v_role in ('dg', 'dga') then
    v_stamp := v_nom || ' (' || case when v_role = 'dga' then 'DGA' else 'DG' end
      || ' agissant pour Ressources Humaines)';
  else
    v_stamp := v_nom;
  end if;

  v_request := jsonb_build_object(
    'modifications', p_modifications,
    'statut', 'attente_controle_interne',
    'creePar', v_stamp,
    'dateCreation', current_date::text,
    'controleValidePar', null,
    'controleValideLe', null,
    'valideParDG', null,
    'dateValidationDG', null,
    'motifRejet', null
  );
  perform set_config('app.employee_change_write', 'on', true);
  update public.employes set modification_en_attente = v_request where id = p_employe_id;
  return v_request;
end
$$;

create or replace function public.peut_ecrire_parametre(p_cle text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_cle in ('dce_historique_validations', 'dce_demandes_supprimees') then false
    when public.current_app_role() = 'administrateur' then true
    when p_cle = 'dce_app_config' then public.current_app_role() in ('dg', 'dga', 'rh')
    when p_cle in ('dce_app_config_pending', 'dce_parametres_financiers_pending')
      then public.current_app_role() in ('controle', 'dg', 'dga')
    when p_cle = 'dce_ci_control'
      then public.current_app_role() in ('controle', 'dg', 'dga')
    when p_cle in (
      'dce_caisse', 'dce_restes_a_payer', 'dce_tresorerie_base', 'dce_ca_objectif_mensuel',
      'dce_structure_prix_carburant', 'dce_proformas_carburant', 'dce_cautions_bancaires',
      'dce_declarations_douane'
    ) then public.current_app_role() in ('comptabilite', 'dg', 'dga')
    when p_cle = 'dce_achats_internationaux'
      then public.current_app_role() in ('achats', 'controle', 'projets_marches', 'dg', 'dga')
    when p_cle = 'dce_visas_sorties'
      then public.current_app_role() in ('controle', 'comptabilite', 'dg', 'dga')
    when p_cle = 'dce_clients_parametres'
      then public.current_app_role() in ('commercial', 'dg', 'dga')
    when p_cle = 'dce_ordres_dg' then public.current_app_role() <> ''
    when p_cle like 'dce\_%' then public.current_app_role() in ('dg', 'dga')
    else public.current_app_role() in ('comptabilite', 'dg', 'dga')
  end;
$$;

-- Alignement INSERT employes (politique historique hors schéma rbac_*)
drop policy if exists employee_registration_hr_admin on public.employes;
create policy employee_registration_hr_admin on public.employes
  for insert to authenticated
  with check (
    public.current_app_role() = any (array['administrateur', 'rh', 'dg', 'dga']::text[])
    and public.current_app_scope() is not null
    and (
      public.current_app_scope() = 'groupe'
      or public.normalize_app_scope(filiale) = public.current_app_scope()
    )
  );

-- Comptages de caisse : Comptable / Contrôle / DG
drop policy if exists cc_insert on public.caisse_comptages;
create policy cc_insert on public.caisse_comptages
  for insert to authenticated
  with check (
    public.has_app_role(array['controle', 'comptabilite', 'administrateur', 'dg', 'dga'])
  );

-- Filet de sécurité : toute table métier avec INSERT non-admin reçoit rbac_exec_insert
do $$
declare
  t text;
begin
  for t in
    select distinct c.relname
    from pg_policy pol
    join pg_class c on c.oid = pol.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and pol.polcmd = 'a'
      and c.relname not in ('profiles', 'parametres_groupe', 'password_reset_requests')
      and not exists (
        select 1 from pg_policy p2
        where p2.polrelid = c.oid and p2.polcmd = 'a' and p2.polname = 'rbac_exec_insert'
      )
    order by 1
  loop
    execute format('drop policy if exists rbac_exec_insert on public.%I', t);
    execute format(
      'create policy rbac_exec_insert on public.%I for insert to authenticated with check (public.has_app_role(array[''dg'', ''dga'']))',
      t
    );
  end loop;
end $$;
