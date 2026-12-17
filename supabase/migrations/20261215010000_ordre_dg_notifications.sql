begin;

create or replace function public.roles_ordre_dg(p_direction text)
returns text[]
language sql
immutable
set search_path = public, pg_temp
as $$
  select case p_direction
    when 'achats' then array['achats']::text[]
    when 'comptable' then array['comptable', 'comptabilite', 'daf']::text[]
    when 'controle' then array['controle']::text[]
    when 'commercial' then array['commercial']::text[]
    when 'operations' then array['operations', 'directeur_operations', 'transitaire']::text[]
    when 'projets_marches' then array['projets_marches']::text[]
    when 'secretariat_general' then array['secretariat_general']::text[]
    when 'rh' then array['rh']::text[]
    else null
  end;
$$;

create or replace function public.creer_notifications_ordre_dg(
  p_order_id text,
  p_roles text[],
  p_view text
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_role text;
  v_order jsonb;
  v_roles text[];
  v_title text;
  v_body text;
  v_inserted integer;
begin
  if auth.uid() is null then
    raise exception 'Session requise pour créer une notification d''ordre DG.';
  end if;

  select p.role into v_actor_role
  from public.profiles p
  where p.id = auth.uid()
    and p.actif is true
    and p.scope = 'dcenergy';

  if v_actor_role is null or v_actor_role not in ('dg', 'dga') then
    raise exception 'La création des notifications d''ordre est réservée au DG et au DGA.'
      using errcode = '42501';
  end if;

  select item.value into v_order
  from public.parametres_groupe pg
  cross join lateral jsonb_array_elements(pg.valeur::jsonb) as item(value)
  where pg.cle = 'dce_ordres_dg'
    and item.value->>'id' = p_order_id
  limit 1;

  if v_order is null then
    raise exception 'Événement d''ordre DG introuvable.';
  end if;
  if (v_order->>'parRole') is distinct from
     (case v_actor_role when 'dg' then 'DG' else 'DGA' end) then
    raise exception 'L''auteur de l''ordre ne correspond pas au profil connecté.'
      using errcode = '42501';
  end if;

  v_roles := public.roles_ordre_dg(v_order->>'dir');
  if v_roles is null or p_roles is distinct from v_roles then
    raise exception 'La liste des rôles destinataires ne correspond pas à la direction de l''ordre.'
      using errcode = '42501';
  end if;

  v_title := concat(
    'Ordre ', coalesce(v_order->>'parRole', 'DG'), ' — ',
    coalesce(v_order->>'objet', 'Action de la Direction Générale'),
    case when nullif(v_order->>'ref', '') is null then '' else ' ' || (v_order->>'ref') end
  );
  v_body := concat_ws(
    ' ',
    nullif(v_order->>'par', ''),
    nullif(v_order->>'action', ''),
    nullif(v_order->>'detail', '')
  );

  insert into public.notifications (
    profile_id, scope, type, title, body, view, source_table, source_id, dedupe_key
  )
  select
    p.id,
    'dcenergy',
    'ordre_dg',
    v_title,
    v_body,
    coalesce(nullif(p_view, ''), 'ordres_dg'),
    'dce_ordres_dg',
    null,
    'ordre-dg:' || p_order_id
  from public.profiles p
  where p.actif is true
    and p.scope = 'dcenergy'
    and p.role = any(v_roles)
    and p.id <> auth.uid()
  on conflict (profile_id, dedupe_key) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

create or replace function public.traiter_notification_ordre_dg(p_notification_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_role text;
  v_notification public.notifications%rowtype;
  v_order jsonb;
  v_order_id text;
  v_roles text[];
  v_processed_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Session requise pour traiter une notification.';
  end if;

  select p.role into v_actor_role
  from public.profiles p
  where p.id = auth.uid()
    and p.actif is true
    and p.scope = 'dcenergy';

  if v_actor_role is null then
    raise exception 'Profil DC Energy actif introuvable.'
      using errcode = '42501';
  end if;

  select n.* into v_notification
  from public.notifications n
  where n.id::text = p_notification_id
  for update;

  if not found
     or v_notification.scope is distinct from 'dcenergy'
     or coalesce(v_notification.dedupe_key, '') not like 'ordre-dg:%' then
    raise exception 'Notification d''ordre DG introuvable.'
      using errcode = '42501';
  end if;

  if v_actor_role <> 'administrateur' then
    if v_notification.profile_id is distinct from auth.uid() then
      raise exception 'Seul le destinataire de cette notification peut la traiter.'
        using errcode = '42501';
    end if;

    v_order_id := substr(v_notification.dedupe_key, length('ordre-dg:') + 1);
    select item.value into v_order
    from public.parametres_groupe pg
    cross join lateral jsonb_array_elements(pg.valeur::jsonb) as item(value)
    where pg.cle = 'dce_ordres_dg'
      and item.value->>'id' = v_order_id
    limit 1;

    if v_order is null then
      raise exception 'Événement historique associé à la notification introuvable.';
    end if;
    v_roles := public.roles_ordre_dg(v_order->>'dir');
    if v_roles is null or not (v_actor_role = any(v_roles)) then
      raise exception 'Cette notification ne relève pas de votre direction.'
        using errcode = '42501';
    end if;
  end if;

  if v_notification.status = 'traitee' then
    return jsonb_build_object(
      'success', true,
      'status', v_notification.status,
      'processed_at', v_notification.processed_at
    );
  end if;

  update public.notifications
  set status = 'traitee',
      processed_at = now()
  where id::text = p_notification_id
  returning processed_at into v_processed_at;

  return jsonb_build_object(
    'success', true,
    'status', 'traitee',
    'processed_at', v_processed_at
  );
end;
$$;

revoke all on function public.roles_ordre_dg(text) from public, anon;
revoke all on function public.creer_notifications_ordre_dg(text, text[], text) from public, anon;
revoke all on function public.traiter_notification_ordre_dg(text) from public, anon;
grant execute on function public.creer_notifications_ordre_dg(text, text[], text) to authenticated;
grant execute on function public.traiter_notification_ordre_dg(text) to authenticated;

alter table public.notifications enable row level security;

drop policy if exists notifications_ordre_dg_select_guard on public.notifications;
create policy notifications_ordre_dg_select_guard
  on public.notifications as restrictive for select to authenticated
  using (
    coalesce(dedupe_key, '') not like 'ordre-dg:%'
    or (
      scope = 'dcenergy'
      and exists (
        select 1 from public.profiles p
        where p.id = auth.uid()
          and p.actif is true
          and p.scope = 'dcenergy'
          and (notifications.profile_id = auth.uid() or p.role = 'administrateur')
      )
    )
  );

drop policy if exists notifications_ordre_dg_select on public.notifications;
create policy notifications_ordre_dg_select
  on public.notifications for select to authenticated
  using (
    scope = 'dcenergy'
    and coalesce(dedupe_key, '') like 'ordre-dg:%'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and p.scope = 'dcenergy'
        and (notifications.profile_id = auth.uid() or p.role = 'administrateur')
    )
  );

drop policy if exists notifications_ordre_dg_update_guard on public.notifications;
create policy notifications_ordre_dg_update_guard
  on public.notifications as restrictive for update to authenticated
  using (
    coalesce(dedupe_key, '') not like 'ordre-dg:%'
    or (
      scope = 'dcenergy'
      and exists (
        select 1 from public.profiles p
        where p.id = auth.uid()
          and p.actif is true
          and p.scope = 'dcenergy'
          and (notifications.profile_id = auth.uid() or p.role = 'administrateur')
      )
    )
  )
  with check (
    coalesce(dedupe_key, '') not like 'ordre-dg:%'
    or (
      scope = 'dcenergy'
      and exists (
        select 1 from public.profiles p
        where p.id = auth.uid()
          and p.actif is true
          and p.scope = 'dcenergy'
          and (notifications.profile_id = auth.uid() or p.role = 'administrateur')
      )
    )
  );

drop policy if exists notifications_ordre_dg_update on public.notifications;
create policy notifications_ordre_dg_update
  on public.notifications for update to authenticated
  using (
    scope = 'dcenergy'
    and coalesce(dedupe_key, '') like 'ordre-dg:%'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and p.scope = 'dcenergy'
        and (notifications.profile_id = auth.uid() or p.role = 'administrateur')
    )
  )
  with check (
    scope = 'dcenergy'
    and coalesce(dedupe_key, '') like 'ordre-dg:%'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and p.scope = 'dcenergy'
        and (notifications.profile_id = auth.uid() or p.role = 'administrateur')
    )
  );

drop policy if exists notifications_ordre_dg_insert_guard on public.notifications;
create policy notifications_ordre_dg_insert_guard
  on public.notifications as restrictive for insert to authenticated
  with check (coalesce(dedupe_key, '') not like 'ordre-dg:%');

drop policy if exists notifications_ordre_dg_delete_guard on public.notifications;
create policy notifications_ordre_dg_delete_guard
  on public.notifications as restrictive for delete to authenticated
  using (coalesce(dedupe_key, '') not like 'ordre-dg:%');

revoke update on public.notifications from public, anon, authenticated;
grant update (read_at) on public.notifications to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1
       from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'notifications'
     ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;

commit;
