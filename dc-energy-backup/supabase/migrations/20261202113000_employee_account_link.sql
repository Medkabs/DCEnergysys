begin;

create or replace function public.normalize_app_scope(p_scope text)
returns text
language sql
immutable
strict
set search_path = public, pg_temp
as $$
  select regexp_replace(lower(trim(p_scope)), '[^a-z0-9]+', '', 'g');
$$;

alter table public.employes
  add column if not exists department text,
  add column if not exists position_level text,
  add column if not exists position_code text,
  add column if not exists service text;

update public.employes
set department = service
where department is null
  and service in (
    'achats', 'comptabilite', 'controle', 'commercial', 'operations',
    'projets_marches', 'secretariat_general', 'rh', 'transitaire'
  );

update public.employes
set position_level = 'employee'
where position_level is null;

alter table public.profiles
  add column if not exists employee_id uuid
  references public.employes(id) on delete set null;

create unique index if not exists profiles_employee_id_unique
  on public.profiles (employee_id)
  where employee_id is not null;

drop policy if exists employee_registration_hr_admin on public.employes;
create policy employee_registration_hr_admin on public.employes
  for insert to authenticated
  with check (
    public.current_app_role() in ('administrateur', 'rh')
    and public.current_app_scope() is not null
    and (
      public.current_app_scope() = 'groupe'
      or public.normalize_app_scope(filiale) = public.current_app_scope()
    )
  );

commit;
