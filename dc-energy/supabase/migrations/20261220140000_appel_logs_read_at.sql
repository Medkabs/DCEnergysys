alter table public.appel_logs
  add column if not exists callee_read_at timestamptz;

create or replace function public.marquer_appels_manques_lus()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  lignes_modifiees integer;
begin
  update public.appel_logs
  set callee_read_at = now()
  where callee_profile_id = auth.uid()
    and status = 'missed'
    and callee_read_at is null;

  get diagnostics lignes_modifiees = row_count;
  return lignes_modifiees;
end;
$$;

revoke all on function public.marquer_appels_manques_lus() from public, anon, authenticated;
grant execute on function public.marquer_appels_manques_lus() to authenticated;
