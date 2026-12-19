begin;

alter table public.demandes_achat
  add column if not exists montant_devise numeric;

comment on column public.demandes_achat.montant_devise is
  'Estimated purchase amount in the supplier currency; null for local requests.';

commit;
