-- Depends on the base schema, dc_energy_role_based_permissions.sql, and
-- dc_energy_hierarchy_and_deletion_workflow.sql. Prepared for review only;
-- this migration has not been applied to Supabase.
--
-- Reference catalogs (clients, suppliers, transporters, categories, tariffs,
-- and stock configuration) remain shared according to their existing policies.
-- Transactional records are owned by the profile that created them. Department
-- directors can access records created by profiles in their department, while
-- assigned workflow roles can access only the relevant pending stage.

begin;

create or replace function public.stamp_app_record_owner()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_by_profile_id := auth.uid();
      new.last_action_by_profile_id := auth.uid();
    elsif new.created_by_profile_id is null then
      raise exception 'An owner profile is required for application records.';
    end if;
  else
    if new.created_by_profile_id is distinct from old.created_by_profile_id then
      raise exception 'Record ownership cannot be changed.';
    end if;
    new.last_action_by_profile_id := auth.uid();
  end if;
  return new;
end;
$$;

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
    when 'rapprochements_bancaires' then
      v_role = 'controle' and p_status = 'attente_controle'
    when 'demandes_impression' then
      v_role = 'secretariat_general'
    else false
  end;
end;
$$;

create or replace function public.can_access_app_record(
  p_owner_id uuid,
  p_table_name text,
  p_status text,
  p_record_scope text,
  p_last_action_by uuid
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
  v_owner_department text;
  v_row_scope text := public.normalize_app_scope(p_record_scope);
begin
  if auth.uid() is null or v_scope is null then
    return false;
  end if;

  if v_scope <> 'groupe' and v_row_scope <> '' and v_row_scope <> v_scope then
    return false;
  end if;

  if p_owner_id is null then
    if public.is_app_admin() or public.is_app_executive() then
      return true;
    end if;
    if p_last_action_by = auth.uid() then
      return true;
    end if;
    return public.can_process_assigned_stage(p_table_name, p_status, p_record_scope, null);
  end if;

  select public.normalize_app_scope(p.scope), p.department
    into v_owner_scope, v_owner_department
  from public.profiles p
  where p.id = p_owner_id;

  if not found then
    return public.is_app_admin() or public.is_app_executive();
  end if;

  if v_scope <> 'groupe' and coalesce(v_owner_scope, '') <> v_scope then
    return false;
  end if;

  if public.is_app_admin() or public.is_app_executive() then
    return true;
  end if;

  if p_owner_id = auth.uid() or p_last_action_by = auth.uid() then
    return true;
  end if;

  if public.current_app_position() = 'director'
     and v_owner_department = public.current_app_department() then
    return true;
  end if;

  return public.can_process_assigned_stage(
    p_table_name, p_status, p_record_scope, p_owner_id
  );
end;
$$;

revoke all on function public.stamp_app_record_owner() from public, anon, authenticated;
revoke all on function public.can_access_app_record(uuid, text, text, text, uuid) from public, anon;
revoke all on function public.can_process_assigned_stage(text, text, text, uuid) from public, anon;
grant execute on function public.can_access_app_record(uuid, text, text, text, uuid) to authenticated;
grant execute on function public.can_process_assigned_stage(text, text, text, uuid) to authenticated;

do $$
declare
  v_table text;
  v_status_column text;
  v_status_expr text;
  v_scope_expr text;
begin
  for v_table, v_status_column in
    select * from (values
      ('demandes_achat', 'statut'),
      ('autorisations_paiement', 'statut'),
      ('commandes_clients', 'statut'),
      ('opportunites', null),
      ('creances', 'statut'),
      ('contrats', 'statut'),
      ('mouvements_stock', null),
      ('intentions_commande', 'statut'),
      ('factures_sonap', null),
      ('decades_douanes', 'statut'),
      ('rapprochements_stock_physique', null),
      ('factures_transport', null),
      ('gapd_dossiers', 'statut'),
      ('charges_financieres', null),
      ('decaissements', 'statut'),
      ('decaissements_supprimes', null),
      ('cheques_fournisseurs', 'statut'),
      ('ordres_virement', 'statut'),
      ('cheques_clients', 'statut'),
      ('rapprochements_bancaires', 'statut'),
      ('marches', 'statut'),
      ('projets_extension', 'statut'),
      ('procedures_ao', null),
      ('dossiers_ao', null),
      ('documents_administratifs', null),
      ('archives', null),
      ('courrier', null),
      ('proces_verbaux', null),
      ('demandes_impression', 'statut'),
      ('notes_service', null),
      ('employes', 'statut_validation_dg'),
      ('contrats_travail', 'statut'),
      ('conges', 'statut'),
      ('pointages', null),
      ('performances', null),
      ('bulletins_paie', 'statut'),
      ('anomalies', 'statut'),
      ('risques', null)
    ) as t(table_name, status_column)
  loop
    if to_regclass(format('public.%I', v_table)) is null then
      raise exception 'Required ownership table public.% is missing.', v_table;
    end if;

    execute format(
      'alter table public.%I
         add column if not exists created_by_profile_id uuid references public.profiles(id) on delete set null,
         add column if not exists last_action_by_profile_id uuid references public.profiles(id) on delete set null',
      v_table
    );

    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = v_table and column_name = 'cree_par'
    ) then
      execute format($sql$
        with aliases as (
          select lower(btrim(alias)) as normalized_name, p.id
          from public.profiles p
          cross join lateral (values (p.full_name), (p.email)) as names(alias)
          where nullif(btrim(alias), '') is not null
        ),
        unique_aliases as (
          select normalized_name, (array_agg(distinct id))[1] as id
          from aliases
          group by normalized_name
          having count(distinct id) = 1
        )
        update public.%I as r
        set created_by_profile_id = u.id,
            last_action_by_profile_id = coalesce(r.last_action_by_profile_id, u.id)
        from unique_aliases u
        where r.created_by_profile_id is null
          and lower(btrim(coalesce(r.cree_par, ''))) = u.normalized_name
      $sql$, v_table);
    end if;

    execute format(
      'create index if not exists %I on public.%I (created_by_profile_id)',
      v_table || '_created_by_profile_idx',
      v_table
    );
    execute format(
      'drop trigger if exists app_record_owner_stamp on public.%I',
      v_table
    );
    execute format(
      'create trigger app_record_owner_stamp
       before insert or update on public.%I
       for each row execute function public.stamp_app_record_owner()',
      v_table
    );

    select case
      when v_status_column is not null and exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = v_table and column_name = v_status_column
      ) then format('(%I)::text', v_status_column)
      else 'null::text'
    end into v_status_expr;
    select case
      when exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = v_table and column_name = 'filiale'
      ) then '(filiale)::text'
      else 'null::text'
    end into v_scope_expr;

    execute format('alter table public.%I enable row level security', v_table);
    execute format('drop policy if exists app_record_ownership_guard on public.%I', v_table);
    execute format(
      'create policy app_record_ownership_guard on public.%I
       as restrictive for all to authenticated
       using (public.can_access_app_record(
         created_by_profile_id, %L, %s, %s, last_action_by_profile_id
       ))
       with check (public.can_access_app_record(
         created_by_profile_id, %L, %s, %s, last_action_by_profile_id
       ))',
      v_table, v_table, v_status_expr, v_scope_expr,
      v_table, v_status_expr, v_scope_expr
    );
    execute format('drop policy if exists app_record_owner_read on public.%I', v_table);
    execute format(
      'create policy app_record_owner_read on public.%I
       for select to authenticated
       using (public.can_access_app_record(
         created_by_profile_id, %L, %s, %s, last_action_by_profile_id
       ))',
      v_table, v_table, v_status_expr, v_scope_expr
    );
  end loop;
end;
$$;

do $$
declare
  v_table text;
  v_status_column text;
  v_status_expr text;
  v_scope_expr text;
  v_pending_update_expr text;
  v_update_check_expr text;
begin
  for v_table, v_status_column in
    select * from (values
      ('demandes_achat', 'statut'),
      ('autorisations_paiement', 'statut'),
      ('decaissements', 'statut'),
      ('commandes_clients', 'statut'),
      ('contrats', 'statut'),
      ('employes', 'statut_validation_dg'),
      ('contrats_travail', 'statut'),
      ('rapprochements_bancaires', 'statut'),
      ('demandes_impression', 'statut')
    ) as t(table_name, status_column)
  loop
    select case
      when exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = v_table and column_name = v_status_column
      ) then format('(%I)::text', v_status_column)
      else 'null::text'
    end into v_status_expr;
    select case
      when exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = v_table and column_name = 'filiale'
      ) then '(filiale)::text'
      else 'null::text'
    end into v_scope_expr;

    v_pending_update_expr := case
      when v_table = 'demandes_impression' then format('%s = %L', v_status_expr, 'en_attente')
      else 'true'
    end;
    v_update_check_expr := case
      when v_table = 'demandes_impression' then
        format('%s = %L and last_action_by_profile_id = auth.uid()', v_status_expr, 'traitee')
      else 'last_action_by_profile_id = auth.uid()'
    end;

    execute format('drop policy if exists app_assigned_stage_read on public.%I', v_table);
    execute format(
      'create policy app_assigned_stage_read on public.%I
       for select to authenticated
       using (
         public.can_process_assigned_stage(%L, %s, %s, created_by_profile_id)
         or last_action_by_profile_id = auth.uid()
       )',
      v_table, v_table, v_status_expr, v_scope_expr
    );
    execute format('drop policy if exists app_assigned_stage_update on public.%I', v_table);
    execute format(
      'create policy app_assigned_stage_update on public.%I
       for update to authenticated
       using (
         public.can_process_assigned_stage(%L, %s, %s, created_by_profile_id)
         and %s
       )
       with check (%s)',
      v_table, v_table, v_status_expr, v_scope_expr,
      v_pending_update_expr, v_update_check_expr
    );
  end loop;
end;
$$;

drop policy if exists app_demandes_impression_insert on public.demandes_impression;
create policy app_demandes_impression_insert on public.demandes_impression
  for insert to authenticated
  with check (
    public.current_app_scope() is not null
    and created_by_profile_id = auth.uid()
  );

commit;
