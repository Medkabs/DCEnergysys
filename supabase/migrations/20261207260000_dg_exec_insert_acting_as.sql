-- DG/DGA agissant pour un autre rôle : pouvoir CRÉER des dossiers (ex. congés RH).
-- Constat : rbac_exec_update existait, mais aucun rbac_exec_insert
-- → « new row violates row-level security policy for table "conges" ».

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
      and pol.polname like 'rbac\_%\_insert' escape '\'
      and pol.polname <> 'rbac_admin_insert'
      and c.relname <> 'profiles'
    order by 1
  loop
    execute format('drop policy if exists rbac_exec_insert on public.%I', t);
    execute format(
      'create policy rbac_exec_insert on public.%I for insert to authenticated with check (public.has_app_role(array[''dg'', ''dga'']))',
      t
    );
  end loop;

  -- Garantir congés même si le listing ci-dessus change
  if to_regclass('public.conges') is not null then
    execute 'drop policy if exists rbac_exec_insert on public.conges';
    execute $p$
      create policy rbac_exec_insert on public.conges
        for insert to authenticated
        with check (public.has_app_role(array['dg', 'dga']))
    $p$;
  end if;
end $$;
