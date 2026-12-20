begin;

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
  v_role text := public.current_app_role();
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

revoke all on function public.can_view_emitted_purchase_order(text, text, uuid) from public, anon;
grant execute on function public.can_view_emitted_purchase_order(text, text, uuid) to authenticated;

drop policy if exists app_record_ownership_guard on public.demandes_achat;
drop policy if exists app_record_ownership_guard_select on public.demandes_achat;
drop policy if exists app_record_ownership_guard_insert on public.demandes_achat;
drop policy if exists app_record_ownership_guard_update on public.demandes_achat;
drop policy if exists app_record_ownership_guard_delete on public.demandes_achat;
drop policy if exists app_purchase_order_history_read on public.demandes_achat;

create policy app_record_ownership_guard_select on public.demandes_achat
  as restrictive for select to authenticated
  using (
    public.can_access_app_record(
      created_by_profile_id, 'demandes_achat', statut::text, filiale::text, last_action_by_profile_id
    )
    or public.can_view_emitted_purchase_order(statut::text, filiale::text, created_by_profile_id)
  );

create policy app_record_ownership_guard_insert on public.demandes_achat
  as restrictive for insert to authenticated
  with check (
    public.can_access_app_record(
      created_by_profile_id, 'demandes_achat', statut::text, filiale::text, last_action_by_profile_id
    )
  );

create policy app_record_ownership_guard_update on public.demandes_achat
  as restrictive for update to authenticated
  using (
    public.can_access_app_record(
      created_by_profile_id, 'demandes_achat', statut::text, filiale::text, last_action_by_profile_id
    )
  )
  with check (
    public.can_access_app_record(
      created_by_profile_id, 'demandes_achat', statut::text, filiale::text, last_action_by_profile_id
    )
  );

create policy app_record_ownership_guard_delete on public.demandes_achat
  as restrictive for delete to authenticated
  using (
    public.can_access_app_record(
      created_by_profile_id, 'demandes_achat', statut::text, filiale::text, last_action_by_profile_id
    )
  );

create policy app_purchase_order_history_read on public.demandes_achat
  for select to authenticated
  using (
    public.can_view_emitted_purchase_order(statut::text, filiale::text, created_by_profile_id)
  );

commit;
