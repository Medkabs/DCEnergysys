begin;

drop trigger if exists app_record_owner_stamp on public.employes;

update public.employes
set
  created_by_profile_id = coalesce(
    created_by_profile_id,
    (select p.id from public.profiles p where p.role = 'administrateur' and p.actif = true order by p.created_at limit 1)
  ),
  last_action_by_profile_id = coalesce(
    last_action_by_profile_id,
    (select p.id from public.profiles p where p.role = 'administrateur' and p.actif = true order by p.created_at limit 1)
  )
where created_by_profile_id is null or last_action_by_profile_id is null;

create trigger app_record_owner_stamp
  before insert or update on public.employes
  for each row execute function public.stamp_app_record_owner();

drop policy if exists app_record_ownership_guard on public.employes;
create policy app_record_ownership_guard on public.employes
  as restrictive for all to authenticated
  using (
    public.current_app_role() in ('administrateur', 'rh', 'dg', 'dga', 'controle')
    and (
      public.current_app_scope() = 'groupe'
      or public.normalize_app_scope(filiale) = public.current_app_scope()
    )
  )
  with check (
    public.current_app_role() in ('administrateur', 'rh', 'dg', 'dga', 'controle')
    and (
      public.current_app_scope() = 'groupe'
      or public.normalize_app_scope(filiale) = public.current_app_scope()
    )
  );

commit;
