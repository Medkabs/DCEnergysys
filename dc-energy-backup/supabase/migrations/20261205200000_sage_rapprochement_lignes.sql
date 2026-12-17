-- Store parsed Sage grand-livre lines + reconcile summary on bank reconciliations.
alter table if exists public.rapprochements_bancaires
  add column if not exists lignes jsonb default '[]'::jsonb,
  add column if not exists resume jsonb,
  add column if not exists source text default 'sage';

comment on column public.rapprochements_bancaires.lignes is 'Lignes Excel Sage parsées + résultat de rapprochement (matched / orphan).';
comment on column public.rapprochements_bancaires.resume is 'Compteurs : matched, orphanSage, orphanApp, totalSage, totalApp.';
comment on column public.rapprochements_bancaires.source is 'Origine du fichier (sage, excel, csv…).';
