begin;

-- Optional supporting documents attached when submitting an expression de besoin.
alter table public.demandes_achat
  add column if not exists pieces_jointes jsonb;

comment on column public.demandes_achat.pieces_jointes is
  'Optional supporting documents for the purchase request (JSON array of attachment payloads).';

commit;
