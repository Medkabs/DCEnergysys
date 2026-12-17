-- Projets & Marchés — responsable assigné (directeur → collaborateur)
alter table if exists public.projets_extension
  add column if not exists assigne_a text,
  add column if not exists assigne_a_id uuid;

comment on column public.projets_extension.assigne_a is 'Nom du responsable opérationnel du projet';
comment on column public.projets_extension.assigne_a_id is 'Profil compte du responsable (optionnel)';
