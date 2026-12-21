begin;

create or replace function public.dce_can_manage_transport_invoice_storage()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and p.scope = 'dcenergy'
        and p.role = any(array[
          'administrateur', 'dg', 'dga', 'comptable', 'comptabilite', 'daf'
        ]::text[])
    );
$$;

revoke all on function public.dce_can_manage_transport_invoice_storage()
  from public, anon;
grant execute on function public.dce_can_manage_transport_invoice_storage()
  to authenticated;

drop policy if exists dce_transport_invoice_pdf_insert on storage.objects;
create policy dce_transport_invoice_pdf_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'documents'
    and name like 'factures-transport/%'
    and public.dce_can_manage_transport_invoice_storage()
  );

drop policy if exists dce_transport_invoice_pdf_read on storage.objects;
create policy dce_transport_invoice_pdf_read
  on storage.objects for select to authenticated
  using (
    bucket_id = 'documents'
    and name like 'factures-transport/%'
    and public.dce_can_read_facture_transport()
  );

drop policy if exists dce_transport_invoice_pdf_delete on storage.objects;
create policy dce_transport_invoice_pdf_delete
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'documents'
    and name like 'factures-transport/%'
    and public.dce_can_manage_transport_invoice_storage()
  );

commit;
