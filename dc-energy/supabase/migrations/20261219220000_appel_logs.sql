create table if not exists public.appel_logs (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null,
  caller_profile_id uuid not null references public.profiles(id) on delete cascade,
  callee_profile_id uuid not null references public.profiles(id) on delete cascade,
  caller_name text not null,
  callee_name text not null,
  kind text not null check (kind in ('audio', 'video')),
  status text not null default 'ringing'
    check (status in ('ringing', 'missed', 'declined', 'answered', 'completed')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  unique (room_id, callee_profile_id),
  check (caller_profile_id <> callee_profile_id)
);

create index if not exists appel_logs_caller_started_idx
  on public.appel_logs (caller_profile_id, started_at desc);
create index if not exists appel_logs_callee_started_idx
  on public.appel_logs (callee_profile_id, started_at desc);

alter table public.appel_logs enable row level security;

drop policy if exists appel_logs_participant_select on public.appel_logs;
create policy appel_logs_participant_select on public.appel_logs for select to authenticated
  using (
    (caller_profile_id = auth.uid() or callee_profile_id = auth.uid())
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and public.normalize_app_scope(p.scope) = public.current_app_scope()
    )
  );

drop policy if exists appel_logs_caller_insert on public.appel_logs;
create policy appel_logs_caller_insert on public.appel_logs for insert to authenticated
  with check (
    caller_profile_id = auth.uid()
    and status = 'ringing'
    and exists (
      select 1
      from public.profiles caller
      join public.profiles callee on callee.id = callee_profile_id
      where caller.id = auth.uid()
        and caller.actif is true
        and public.normalize_app_scope(caller.scope) = public.current_app_scope()
        and callee.actif is true
        and (
          public.current_app_scope() = 'groupe'
          or public.normalize_app_scope(callee.scope) = public.current_app_scope()
        )
    )
  );

drop policy if exists appel_logs_caller_update on public.appel_logs;
create policy appel_logs_caller_update on public.appel_logs for update to authenticated
  using (caller_profile_id = auth.uid())
  with check (caller_profile_id = auth.uid());

drop policy if exists appel_logs_callee_update on public.appel_logs;
create policy appel_logs_callee_update on public.appel_logs for update to authenticated
  using (callee_profile_id = auth.uid() and status = 'ringing')
  with check (callee_profile_id = auth.uid() and status in ('missed', 'declined'));

drop policy if exists appel_logs_callee_complete on public.appel_logs;
create policy appel_logs_callee_complete on public.appel_logs for update to authenticated
  using (callee_profile_id = auth.uid() and status in ('ringing', 'answered'))
  with check (callee_profile_id = auth.uid() and status = 'completed');

revoke all on public.appel_logs from public, anon, authenticated;
grant select on public.appel_logs to authenticated;
grant insert (room_id, caller_profile_id, callee_profile_id, caller_name, callee_name, kind, status, started_at)
  on public.appel_logs to authenticated;
grant update (status, ended_at, duration_seconds) on public.appel_logs to authenticated;
