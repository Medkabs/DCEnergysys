begin;

do $$
begin
  if exists (
    select 1
    from public.autorisations_paiement
    where dossier_ref like 'DA-%'
    group by dossier_ref
    having count(*) > 1
  ) then
    raise exception 'Duplicate payment authorizations exist for purchase requests; reconcile them before adding the unique index.';
  end if;
end;
$$;

create unique index if not exists autorisations_paiement_one_per_purchase_order
  on public.autorisations_paiement (dossier_ref)
  where dossier_ref like 'DA-%';

commit;
