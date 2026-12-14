-- Le Contrôle Interne consulte les demandes d'achat supprimées (manuel §5, Historique › Demandes d'achat supprimées).
drop policy if exists deletion_requests_controle_read on public.deletion_requests;
create policy deletion_requests_controle_read on public.deletion_requests
  for select to authenticated
  using (current_app_department() = 'controle' and target_table = 'demandes_achat');
