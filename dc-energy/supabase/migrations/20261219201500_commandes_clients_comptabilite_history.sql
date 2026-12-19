begin;

drop policy if exists commandes_clients_ownership_select_guard
  on public.commandes_clients;
create policy commandes_clients_ownership_select_guard
  on public.commandes_clients as restrictive for select to authenticated
  using (
    public.can_access_app_record(
      created_by_profile_id,
      'commandes_clients',
      statut::text,
      filiale::text,
      last_action_by_profile_id
    )
    or (
      public.current_app_role() = 'controle'
      and public.current_app_scope() is not null
      and (
        public.current_app_scope() = 'groupe'
        or public.normalize_app_scope(filiale) in ('', public.current_app_scope())
      )
    )
    or (
      public.current_app_role() in ('comptabilite', 'comptable', 'daf')
      and comptable_seuil_valide_par is not null
      and public.current_app_scope() is not null
      and (
        public.current_app_scope() = 'groupe'
        or public.normalize_app_scope(filiale) = public.current_app_scope()
      )
    )
  );

drop policy if exists commandes_clients_comptabilite_history_read
  on public.commandes_clients;
create policy commandes_clients_comptabilite_history_read
  on public.commandes_clients for select to authenticated
  using (
    public.current_app_role() in ('comptabilite', 'comptable', 'daf')
    and comptable_seuil_valide_par is not null
    and public.current_app_scope() is not null
    and (
      public.current_app_scope() = 'groupe'
      or public.normalize_app_scope(filiale) = public.current_app_scope()
    )
  );

commit;
