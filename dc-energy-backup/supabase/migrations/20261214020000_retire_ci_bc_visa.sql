begin;

-- Send old BC-visa-queue orders to Operations; the CI visa is no longer a workflow step.
update public.commandes_clients
set statut = 'attente_operations',
    jours = 0
where statut = 'attente_controle_bc';

-- 1. Retirer l'ancienne étape BC de l'affectation CI.
do $$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef(
    'public.can_process_assigned_stage(text,text,text,uuid)'::regprocedure
  );

  v_new := replace(
    v_def,
    '''attente_controle_seuil'', ''attente_controle_bc'', ''attente_controle_interne_vente''',
    '''attente_controle_seuil'', ''attente_controle_interne_vente'''
  );

  if v_new = v_def then
    raise exception 'Étape BC introuvable dans can_process_assigned_stage().';
  end if;

  execute v_new;
end $$;

-- 2. Ne plus envoyer de notification CI pour l'ancien statut BC.
do $$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef(
    'public.enqueue_activity_push()'::regprocedure
  );

  v_new := replace(
    v_def,
    '''attente_controle_interne_vente'', ''attente_controle_seuil'', ''attente_controle_bc''',
    '''attente_controle_interne_vente'', ''attente_controle_seuil'''
  );

  if v_new = v_def then
    raise exception 'Étape BC introuvable dans enqueue_activity_push().';
  end if;

  execute v_new;
end $$;

-- Keep the legacy status out of the workflow for authenticated app users.
create or replace function public.refuser_attente_controle_bc()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and new.statut = 'attente_controle_bc' then
    raise exception using
      errcode = '23514',
      message = 'Le visa du bon de commande par le Contrôle Interne n''est plus une étape de validation.';
  end if;
  return new;
end $$;

drop trigger if exists trg_refuser_attente_controle_bc on public.commandes_clients;
create trigger trg_refuser_attente_controle_bc
before insert or update on public.commandes_clients
for each row execute function public.refuser_attente_controle_bc();

-- Do not allow CI to add or alter historical BC visa stamps.
create or replace function public.proteger_historique_visa_bc()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and public.current_app_role() = 'controle' then
    if tg_op = 'INSERT' then
      if new.bc_vise_par is not null or new.bc_vise_le is not null then
        raise exception using
          errcode = '42501',
          message = 'Le Contrôle Interne ne peut pas créer ou modifier un visa de bon de commande.';
      end if;
    elsif new.bc_vise_par is distinct from old.bc_vise_par
      or new.bc_vise_le is distinct from old.bc_vise_le
    then
      raise exception using
        errcode = '42501',
        message = 'Le Contrôle Interne ne peut pas créer ou modifier un visa de bon de commande.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_proteger_historique_visa_bc on public.commandes_clients;
create trigger trg_proteger_historique_visa_bc
before insert or update on public.commandes_clients
for each row execute function public.proteger_historique_visa_bc();

-- Retain all other approval-role assignments; the retired BC visa has no approver.
drop trigger if exists trg_garde_visas on public.commandes_clients;
create trigger trg_garde_visas
before insert or update on public.commandes_clients
for each row execute function public.garde_visas(
  '{"valide_par_dg_dga":["dg","dga"],"controle_valide_par":["controle"],"controle_seuil_valide_par":["controle"],"comptable_seuil_valide_par":["comptabilite"],"bc_vise_par":[],"decision_autorisee_par":["dg","dga"],"decision_confirmee_par":["dg","dga"]}',
  '', '');

-- Let CI consult every order in its scope without granting writes.
drop policy if exists app_record_ownership_guard on public.commandes_clients;
drop policy if exists commandes_clients_ownership_select_guard on public.commandes_clients;
drop policy if exists commandes_clients_ownership_insert_guard on public.commandes_clients;
drop policy if exists commandes_clients_ownership_update_guard on public.commandes_clients;
drop policy if exists commandes_clients_ownership_delete_guard on public.commandes_clients;

create policy commandes_clients_ownership_select_guard on public.commandes_clients
  as restrictive for select to authenticated
  using (
    public.can_access_app_record(
      created_by_profile_id, 'commandes_clients', statut::text, filiale::text, last_action_by_profile_id
    )
    or (
      public.current_app_role() = 'controle'
      and public.current_app_scope() is not null
      and (
        public.current_app_scope() = 'groupe'
        or public.normalize_app_scope(filiale) in ('', public.current_app_scope())
      )
    )
  );

create policy commandes_clients_ownership_insert_guard on public.commandes_clients
  as restrictive for insert to authenticated
  with check (
    public.can_access_app_record(
      created_by_profile_id, 'commandes_clients', statut::text, filiale::text, last_action_by_profile_id
    )
  );

create policy commandes_clients_ownership_update_guard on public.commandes_clients
  as restrictive for update to authenticated
  using (
    public.can_access_app_record(
      created_by_profile_id, 'commandes_clients', statut::text, filiale::text, last_action_by_profile_id
    )
  )
  with check (
    public.can_access_app_record(
      created_by_profile_id, 'commandes_clients', statut::text, filiale::text, last_action_by_profile_id
    )
  );

create policy commandes_clients_ownership_delete_guard on public.commandes_clients
  as restrictive for delete to authenticated
  using (
    public.can_access_app_record(
      created_by_profile_id, 'commandes_clients', statut::text, filiale::text, last_action_by_profile_id
    )
  );

drop policy if exists commandes_clients_ci_bc_read on public.commandes_clients;
create policy commandes_clients_ci_bc_read on public.commandes_clients
  for select to authenticated
  using (
    public.current_app_role() = 'controle'
    and public.current_app_scope() is not null
    and (
      public.current_app_scope() = 'groupe'
      or public.normalize_app_scope(filiale) in ('', public.current_app_scope())
    )
  );

commit;
