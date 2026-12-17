-- Contrôle Interne: read access to everything the procedures manual asks it to review.
do $$
declare t text;
begin
  foreach t in array array[
    'fournisseurs_transport', 'fournisseurs_autres', 'tarifs_transport', 'factures_transport',
    'bulletins_paie', 'cheques_clients', 'cheques_fournisseurs', 'ordres_virement',
    'factures_sonap', 'intentions_commande', 'rapprochements_stock_physique',
    'decaissements_supprimes', 'audit_log', 'archives', 'demandes_impression'
  ] loop
    execute format('drop policy if exists ci_controle_read on public.%I', t);
    execute format('create policy ci_controle_read on public.%I for select to authenticated using (has_app_role(array[''controle'']))', t);
  end loop;
end $$;

drop policy if exists ci_controle_update on public.fournisseurs_transport;
create policy ci_controle_update on public.fournisseurs_transport for update to authenticated
  using (has_app_role(array['controle'])) with check (has_app_role(array['controle']));

drop policy if exists ci_controle_insert on public.demandes_impression;
create policy ci_controle_insert on public.demandes_impression for insert to authenticated
  with check (has_app_role(array['controle']));
