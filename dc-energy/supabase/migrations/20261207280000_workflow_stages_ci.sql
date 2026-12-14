-- Contrôle Interne : les étapes employee_profile_* étaient écrites dans
-- workflow_approvals mais absentes du CHECK → échec au visa CI.
-- DG/DGA peuvent aussi viser l'étape Contrôle (agissant pour ce rôle).

alter table public.workflow_approvals
  drop constraint if exists workflow_approvals_stage_check;

alter table public.workflow_approvals
  add constraint workflow_approvals_stage_check check (
    stage = any (array[
      'dg_confirmation',
      'payment_authorization',
      'payment_confirmation',
      'customer_order',
      'employee',
      'employment_contract',
      'leave',
      'employee_profile_control',
      'employee_profile_change'
    ]::text[])
  );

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
  v_stamp text;
  v_stage_workflow text;
begin
  if auth.uid() is null
     or (p_stage = 'controle' and v_role not in ('controle', 'dg', 'dga'))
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
  v_nom := coalesce(v_nom, auth.jwt()->>'email');
  if p_stage = 'controle' and v_role in ('dg', 'dga') then
    v_stamp := v_nom || ' (' || case when v_role = 'dga' then 'DGA' else 'DG' end
      || ' agissant pour Contrôle Interne)';
  else
    v_stamp := v_nom;
  end if;

  if p_stage = 'controle' and p_decision = 'approved' then
    v_request := v_request || jsonb_build_object(
      'statut', 'attente_dg',
      'controleValidePar', v_stamp,
      'controleValideLe', current_date::text,
      'motifRejet', null
    );
    v_stage_workflow := 'employee_profile_control';
  elsif p_decision = 'rejected' then
    v_request := v_request || jsonb_build_object('statut', 'rejete', 'motifRejet', trim(p_comment));
    if p_stage = 'controle' then
      v_request := v_request || jsonb_build_object('controleValidePar', v_stamp, 'controleValideLe', current_date::text);
      v_stage_workflow := 'employee_profile_control';
    else
      v_request := v_request || jsonb_build_object(
        'valideParDG', v_stamp,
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
      'valideParDG', v_stamp,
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
    nullif(trim(p_comment), ''), auth.uid(), v_stamp, v_role
  );
  return jsonb_build_object('modification_en_attente', v_request);
end
$$;
