alter table public.appel_logs
  add column if not exists caller_read_at timestamptz;

create or replace function public.marquer_appels_manques_lus()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  lignes_modifiees integer;
  total_modifie integer := 0;
begin
  update public.appel_logs
  set callee_read_at = now()
  where callee_profile_id = auth.uid()
    and status in ('missed', 'declined')
    and callee_read_at is null;

  get diagnostics lignes_modifiees = row_count;
  total_modifie := total_modifie + lignes_modifiees;

  update public.appel_logs
  set caller_read_at = now()
  where caller_profile_id = auth.uid()
    and status in ('missed', 'declined')
    and caller_read_at is null;

  get diagnostics lignes_modifiees = row_count;
  total_modifie := total_modifie + lignes_modifiees;

  return total_modifie;
end;
$$;
