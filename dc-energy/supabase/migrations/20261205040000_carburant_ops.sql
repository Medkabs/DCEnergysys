-- Optional columns / notes for the fuel procurement extensions.
-- Proformas, cautions and DA are stored in parametres_groupe (JSON) like the
-- monthly price structure, so the app works without waiting on this migration.
-- Apply when you want native columns on decades and citernes documentation.

alter table public.decades_douanes
  add column if not exists date_liquidation text;

comment on column public.decades_douanes.date_liquidation is
  'Date de liquidation douanière (distincte de la déclaration).';

-- Citerne JSON on commandes_clients may carry:
-- client_predestine / client_final / regime_predestine / regime_final
-- date_expression_besoin / date_declaration / date_liquidation_douane
-- No schema change required (citernes is jsonb).
