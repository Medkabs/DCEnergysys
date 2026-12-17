begin;

alter table public.employes
  add column if not exists approval_exempt boolean not null default false,
  add column if not exists approval_exempt_by uuid
    references public.profiles(id) on delete set null,
  add column if not exists approval_exempt_at timestamptz,
  add column if not exists approval_exempt_reason text;

alter table public.profiles
  add column if not exists position_code text;

commit;
