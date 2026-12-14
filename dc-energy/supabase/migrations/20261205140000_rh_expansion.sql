begin;

-- Probation / turnover on employee dossiers
alter table public.employes
  add column if not exists date_fin_essai date,
  add column if not exists date_sortie date;

-- Contract renewal alerts
alter table public.contrats_travail
  add column if not exists decision_renouvellement text,
  add column if not exists alerte_envoyee_le date,
  add column if not exists date_fin_essai date;

comment on column public.contrats_travail.decision_renouvellement is
  'a_decider | renouveler | ne_pas_renouveler | converti_cdi';

-- Employee document vault
create table if not exists public.employe_documents (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  ref text,
  employe_ref text not null,
  employe_nom text,
  type_document text not null,
  fichier text,
  date_expiration date,
  obligatoire boolean not null default false,
  statut text not null default 'fourni',
  cree_par text,
  filiale text,
  date_creation date
);

create index if not exists employe_documents_employe_ref_idx
  on public.employe_documents (employe_ref);

alter table public.employe_documents enable row level security;

drop policy if exists employe_documents_authenticated on public.employe_documents;
create policy employe_documents_authenticated on public.employe_documents
  for all to authenticated using (true) with check (true);

-- Recruitment candidates
create table if not exists public.candidats (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  ref text unique,
  nom text not null,
  poste_vise text,
  department text,
  email text,
  telephone text,
  stage text not null default 'recu',
  notes text,
  employe_ref text,
  cree_par text,
  filiale text,
  date_creation date,
  date_mise_a_jour date
);

create index if not exists candidats_stage_idx on public.candidats (stage);

alter table public.candidats enable row level security;

drop policy if exists candidats_authenticated on public.candidats;
create policy candidats_authenticated on public.candidats
  for all to authenticated using (true) with check (true);

-- Onboarding checklists
create table if not exists public.onboarding_checklists (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  ref text unique,
  employe_ref text not null,
  employe_nom text,
  items jsonb not null default '[]'::jsonb,
  statut text not null default 'en_cours',
  cree_par text,
  filiale text,
  date_creation date,
  date_cloture date
);

create index if not exists onboarding_checklists_employe_ref_idx
  on public.onboarding_checklists (employe_ref);

alter table public.onboarding_checklists enable row level security;

drop policy if exists onboarding_checklists_authenticated on public.onboarding_checklists;
create policy onboarding_checklists_authenticated on public.onboarding_checklists
  for all to authenticated using (true) with check (true);

-- Suivi employé (notes / tasks) if missing from earlier environments
create table if not exists public.suivi_employe (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  employe_ref text not null,
  type text not null default 'note',
  titre text,
  contenu text,
  statut text,
  echeance date,
  cree_par text,
  filiale text
);

alter table public.suivi_employe enable row level security;

drop policy if exists suivi_employe_authenticated on public.suivi_employe;
create policy suivi_employe_authenticated on public.suivi_employe
  for all to authenticated using (true) with check (true);

commit;
