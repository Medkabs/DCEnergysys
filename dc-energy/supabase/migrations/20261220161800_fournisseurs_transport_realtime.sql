do $publication$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and to_regclass('public.fournisseurs_transport') is not null
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'fournisseurs_transport'
     ) then
    execute 'alter publication supabase_realtime add table public.fournisseurs_transport';
  end if;
end;
$publication$;
