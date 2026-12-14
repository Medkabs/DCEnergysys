begin;

alter table public.employes
  add column if not exists modification_en_attente jsonb;

create or replace function public.garde_modification_employe()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null
     and coalesce(current_setting('app.employee_change_write', true), '') <> 'on'
     and (
       (TG_OP = 'INSERT' and NEW.modification_en_attente is not null)
       or (TG_OP = 'UPDATE' and NEW.modification_en_attente is distinct from OLD.modification_en_attente)
     ) then
    perform public.app_refuser('Les modifications du dossier doivent passer par le circuit de validation.');
  end if;
  return NEW;
end
$$;

drop trigger if exists trg_garde_modification_employe on public.employes;
create trigger trg_garde_modification_employe
  before insert or update on public.employes
  for each row execute function public.garde_modification_employe();

create or replace function public.garde_champs_dossier_employe()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null
     and coalesce(current_setting('app.employee_profile_approval', true), '') <> 'on'
     and (
       NEW.nom is distinct from OLD.nom
       or NEW.poste is distinct from OLD.poste
       or NEW.department is distinct from OLD.department
       or NEW.service is distinct from OLD.service
       or NEW.position_level is distinct from OLD.position_level
       or NEW.position_code is distinct from OLD.position_code
       or NEW.type_contrat is distinct from OLD.type_contrat
       or NEW.date_embauche is distinct from OLD.date_embauche
       or NEW.salaire_base is distinct from OLD.salaire_base
     ) then
    perform public.app_refuser('Les modifications du dossier doivent passer par le circuit de validation.');
  end if;
  return NEW;
end
$$;

drop trigger if exists trg_garde_champs_dossier_employe on public.employes;
create trigger trg_garde_champs_dossier_employe
  before update on public.employes
  for each row execute function public.garde_champs_dossier_employe();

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
begin
  if auth.uid() is null or v_role not in ('administrateur', 'rh') then
    raise exception 'Seuls les RH et l''administrateur peuvent soumettre une modification de dossier.' using errcode = '42501';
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
  v_request := jsonb_build_object(
    'modifications', p_modifications,
    'statut', 'attente_controle_interne',
    'creePar', coalesce(v_nom, auth.jwt()->>'email'),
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

create or replace function public.resoudre_modification_employe(
  p_employe_id uuid,
  p_stage text,
  p_decision text,
  p_comment text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := public.current_app_role();
  v_employe public.employes%rowtype;
  v_request jsonb;
  v_modifications jsonb;
  v_statut text;
  v_nom text;
  v_stage_workflow text;
begin
  if auth.uid() is null
     or (p_stage = 'controle' and v_role <> 'controle')
     or (p_stage = 'dg' and v_role not in ('dg', 'dga'))
     or p_stage not in ('controle', 'dg') then
    raise exception 'Accès refusé pour cette étape de validation.' using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Décision invalide.';
  end if;
  if p_decision = 'rejected' and nullif(trim(p_comment), '') is null then
    raise exception 'Un motif est requis pour refuser une modification.';
  end if;
  select * into v_employe from public.employes where id = p_employe_id for update;
  if not found then raise exception 'Dossier employé introuvable.'; end if;
  v_request := v_employe.modification_en_attente;
  if v_request is null or v_request->'modifications' is null then
    raise exception 'Aucune modification de dossier en attente.';
  end if;
  v_statut := v_request->>'statut';
  v_modifications := v_request->'modifications';
  if p_stage = 'controle' and v_statut is distinct from 'attente_controle_interne' then
    raise exception 'Cette modification n''est pas en attente du Contrôle Interne.';
  end if;
  if p_stage = 'dg' and v_statut is distinct from 'attente_dg' then
    raise exception 'Cette modification doit d''abord être vérifiée par le Contrôle Interne.';
  end if;

  select full_name into v_nom from public.profiles where id = auth.uid() and actif = true;
  if p_stage = 'controle' and p_decision = 'approved' then
    v_request := v_request || jsonb_build_object(
      'statut', 'attente_dg',
      'controleValidePar', coalesce(v_nom, auth.jwt()->>'email'),
      'controleValideLe', current_date::text,
      'motifRejet', null
    );
    v_stage_workflow := 'employee_profile_control';
  elsif p_decision = 'rejected' then
    v_request := v_request || jsonb_build_object('statut', 'rejete', 'motifRejet', trim(p_comment));
    if p_stage = 'controle' then
      v_stage_workflow := 'employee_profile_control';
    else
      v_request := v_request || jsonb_build_object(
        'valideParDG', coalesce(v_nom, auth.jwt()->>'email'),
        'dateValidationDG', current_date::text
      );
      v_stage_workflow := 'employee_profile_change';
    end if;
  else
    perform set_config('app.employee_profile_approval', 'on', true);
    update public.employes set
      nom = v_modifications->>'nom',
      poste = v_modifications->>'poste',
      department = v_modifications->>'department',
      service = v_modifications->>'service',
      position_level = v_modifications->>'positionLevel',
      position_code = nullif(v_modifications->>'positionCode', ''),
      type_contrat = v_modifications->>'typeContrat',
      date_embauche = (v_modifications->>'dateEmbauche')::date,
      salaire_base = (v_modifications->>'salaireBase')::numeric
    where id = p_employe_id;
    v_request := v_request || jsonb_build_object(
      'statut', 'valide',
      'valideParDG', coalesce(v_nom, auth.jwt()->>'email'),
      'dateValidationDG', current_date::text,
      'motifRejet', null
    );
    v_stage_workflow := 'employee_profile_change';
  end if;

  perform set_config('app.employee_change_write', 'on', true);
  update public.employes set modification_en_attente = v_request where id = p_employe_id;
  insert into public.workflow_approvals (
    table_name, record_id, record_ref, stage, decision, comment, decided_by, decided_by_name, decided_by_role
  ) values (
    'employes', p_employe_id, v_employe.ref, v_stage_workflow, p_decision,
    nullif(trim(p_comment), ''), auth.uid(), coalesce(v_nom, auth.jwt()->>'email'), v_role
  );
  return jsonb_build_object('modification_en_attente', v_request);
end
$$;

revoke all on function public.soumettre_modification_employe(uuid, jsonb) from public, anon;
revoke all on function public.resoudre_modification_employe(uuid, text, text, text) from public, anon;
grant execute on function public.soumettre_modification_employe(uuid, jsonb) to authenticated;
grant execute on function public.resoudre_modification_employe(uuid, text, text, text) to authenticated;

commit;
