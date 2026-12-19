begin;

create table if not exists public.demandes_decaissement (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  filiale text not null,
  nom text not null check (length(btrim(nom)) > 0),
  raison text not null check (length(btrim(raison)) > 0),
  montant numeric not null check (montant > 0),
  pieces_jointes jsonb not null default '[]'::jsonb
    check (jsonb_typeof(pieces_jointes) = 'array'),
  statut text not null default 'attente_comptable'
    check (statut in ('attente_comptable', 'attente_controle', 'attente_dg', 'attente_decaissement', 'decaisse', 'refusee')),
  cree_par text not null,
  service text not null,
  date_creation date not null default current_date,
  motif_refus text,
  refuse_par text,
  refuse_le date,
  comptable_valide_par text,
  comptable_valide_le date,
  controle_valide_par text,
  controle_valide_le date,
  dg_valide_par text,
  dg_valide_le date,
  decaisse_par text,
  decaisse_le date,
  preuve_decaissement text,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  last_action_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists demandes_decaissement_filiale_status_idx
  on public.demandes_decaissement (filiale, statut);
create index if not exists demandes_decaissement_owner_idx
  on public.demandes_decaissement (created_by_profile_id);

create or replace function public.guard_demandes_decaissement_workflow()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $function$
declare
  v_role text := public.current_app_role();
  v_actor text;
begin
  if auth.uid() is null then
    raise exception 'Une session authentifiée est requise.';
  end if;

  select coalesce(nullif(btrim(p.full_name), ''), p.email)
    into v_actor
  from public.profiles p
  where p.id = auth.uid();
  v_actor := coalesce(v_actor, auth.uid()::text);

  if tg_op = 'INSERT' then
    if public.current_app_scope() is null
       or public.normalize_app_scope(new.filiale) <> public.current_app_scope() then
      raise exception 'La demande doit appartenir au périmètre du profil.';
    end if;
    if new.statut <> 'attente_comptable' then
      raise exception 'Une demande doit être créée en attente de la Comptabilité.';
    end if;
    new.created_by_profile_id := auth.uid();
    new.last_action_by_profile_id := auth.uid();
    return new;
  end if;

  if new.created_by_profile_id is distinct from old.created_by_profile_id
     or new.ref is distinct from old.ref
     or new.filiale is distinct from old.filiale
     or new.nom is distinct from old.nom
     or new.raison is distinct from old.raison
     or new.montant is distinct from old.montant
     or new.pieces_jointes is distinct from old.pieces_jointes
     or new.cree_par is distinct from old.cree_par
     or new.service is distinct from old.service
     or new.date_creation is distinct from old.date_creation then
    raise exception 'Les informations initiales d’une demande ne peuvent pas être modifiées.';
  end if;

  if old.statut in ('decaisse', 'refusee') then
    raise exception 'Une demande clôturée ne peut pas être modifiée.';
  end if;
  if new.statut is not distinct from old.statut then
    raise exception 'Une mise à jour doit faire avancer ou clôturer la demande.';
  end if;
  if auth.uid() = old.created_by_profile_id then
    raise exception 'Vous ne pouvez pas traiter votre propre demande.';
  end if;

  if old.statut = 'attente_comptable' and v_role = 'comptabilite'
     and new.statut = 'attente_controle' then
    new.comptable_valide_par := v_actor;
    new.comptable_valide_le := current_date;
  elsif old.statut = 'attente_controle' and v_role = 'controle'
     and new.statut = 'attente_dg' then
    new.controle_valide_par := v_actor;
    new.controle_valide_le := current_date;
  elsif old.statut = 'attente_dg' and v_role in ('dg', 'dga')
     and new.statut = 'attente_decaissement' then
    new.dg_valide_par := v_actor;
    new.dg_valide_le := current_date;
  elsif old.statut = 'attente_decaissement' and v_role = 'comptabilite'
     and new.statut = 'decaisse' then
    if nullif(btrim(new.preuve_decaissement), '') is null then
      raise exception 'Une preuve est obligatoire pour confirmer le décaissement.';
    end if;
    new.decaisse_par := v_actor;
    new.decaisse_le := current_date;
  elsif new.statut = 'refusee'
     and nullif(btrim(new.motif_refus), '') is not null
     and (
       (old.statut = 'attente_comptable' and v_role = 'comptabilite')
       or (old.statut = 'attente_controle' and v_role = 'controle')
       or (old.statut = 'attente_dg' and v_role in ('dg', 'dga'))
     ) then
    new.refuse_par := v_actor;
    new.refuse_le := current_date;
  else
    raise exception 'Cette transition de demande n’est pas autorisée pour ce rôle.';
  end if;

  new.last_action_by_profile_id := auth.uid();
  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists guard_demandes_decaissement_workflow on public.demandes_decaissement;
create trigger guard_demandes_decaissement_workflow
before insert or update on public.demandes_decaissement
for each row execute function public.guard_demandes_decaissement_workflow();

alter table public.demandes_decaissement enable row level security;

drop policy if exists demandes_decaissement_select on public.demandes_decaissement;
create policy demandes_decaissement_select on public.demandes_decaissement
for select to authenticated
using (
  public.current_app_scope() is not null
  and public.normalize_app_scope(filiale) = public.current_app_scope()
  and (
    created_by_profile_id = auth.uid()
    or public.current_app_role() in ('comptabilite', 'dg', 'dga', 'controle', 'administrateur')
  )
);

drop policy if exists demandes_decaissement_insert on public.demandes_decaissement;
create policy demandes_decaissement_insert on public.demandes_decaissement
for insert to authenticated
with check (
  public.current_app_scope() is not null
  and public.normalize_app_scope(filiale) = public.current_app_scope()
  and created_by_profile_id = auth.uid()
  and statut = 'attente_comptable'
);

drop policy if exists demandes_decaissement_update on public.demandes_decaissement;
create policy demandes_decaissement_update on public.demandes_decaissement
for update to authenticated
using (
  public.current_app_scope() is not null
  and public.normalize_app_scope(filiale) = public.current_app_scope()
  and (
    (public.current_app_role() = 'comptabilite' and statut in ('attente_comptable', 'attente_decaissement'))
    or (public.current_app_role() = 'controle' and statut = 'attente_controle')
    or (public.current_app_role() in ('dg', 'dga') and statut = 'attente_dg')
  )
)
with check (
  public.current_app_scope() is not null
  and public.normalize_app_scope(filiale) = public.current_app_scope()
  and last_action_by_profile_id = auth.uid()
  and (
    (public.current_app_role() = 'comptabilite' and statut in ('attente_controle', 'decaisse', 'refusee'))
    or (public.current_app_role() = 'controle' and statut in ('attente_dg', 'refusee'))
    or (public.current_app_role() in ('dg', 'dga') and statut in ('attente_decaissement', 'refusee'))
  )
);

grant select, insert, update on public.demandes_decaissement to authenticated;

do $publication$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'demandes_decaissement'
     ) then
    execute 'alter publication supabase_realtime add table public.demandes_decaissement';
  end if;
end;
$publication$;

commit;
