-- Password reset requests routed User -> RH (identity check) -> Administrateur (sets the password).
create table if not exists public.password_reset_requests (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  nom text,
  email text,
  message text,
  statut text not null default 'en_attente_rh'
    check (statut in ('en_attente_rh', 'transmis_admin', 'rejete', 'traite')),
  rh_par text,
  rh_le timestamptz,
  rh_motif text,
  admin_par text,
  admin_le timestamptz,
  created_at timestamptz not null default now()
);

alter table public.password_reset_requests enable row level security;

drop policy if exists prr_insert_own on public.password_reset_requests;
create policy prr_insert_own on public.password_reset_requests for insert to authenticated
  with check (profile_id = auth.uid() and statut = 'en_attente_rh');

drop policy if exists prr_select on public.password_reset_requests;
create policy prr_select on public.password_reset_requests for select to authenticated
  using (profile_id = auth.uid() or has_app_role(array['rh', 'administrateur']));

drop policy if exists prr_rh_update on public.password_reset_requests;
create policy prr_rh_update on public.password_reset_requests for update to authenticated
  using (has_app_role(array['rh']) and statut = 'en_attente_rh')
  with check (has_app_role(array['rh']) and statut in ('transmis_admin', 'rejete'));

drop policy if exists prr_admin_update on public.password_reset_requests;
create policy prr_admin_update on public.password_reset_requests for update to authenticated
  using (has_app_role(array['administrateur']))
  with check (has_app_role(array['administrateur']));
