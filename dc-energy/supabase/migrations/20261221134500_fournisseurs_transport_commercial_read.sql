begin;

alter table public.fournisseurs_transport enable row level security;

drop policy if exists fournisseurs_transport_operational_read on public.fournisseurs_transport;
create policy fournisseurs_transport_operational_read
  on public.fournisseurs_transport
  for select
  to authenticated
  using (
    public.has_app_role(array[
      'administrateur',
      'dg',
      'dga',
      'achats',
      'comptable',
      'comptabilite',
      'daf',
      'controle',
      'operations',
      'directeur_operations',
      'commercial'
    ])
  );

commit;
