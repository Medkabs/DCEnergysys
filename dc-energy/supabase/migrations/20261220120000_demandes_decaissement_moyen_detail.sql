begin;

alter table public.demandes_decaissement
  add column if not exists moyen_paiement text;

alter table public.demandes_decaissement
  drop constraint if exists demandes_decaissement_moyen_paiement_check;

alter table public.demandes_decaissement
  add constraint demandes_decaissement_moyen_paiement_check
  check (
    moyen_paiement is null
    or moyen_paiement in ('especes', 'cheque', 'virement')
  );

create or replace function public.guard_demandes_decaissement_payment_method()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $function$
begin
  if tg_op = 'INSERT' then
    if new.paye_par_banque
       or new.moyen_paiement is not null then
      raise exception
        'Le moyen de paiement est renseigné uniquement à la confirmation du décaissement.';
    end if;

    return new;
  end if;

  if (
    new.paye_par_banque is distinct from old.paye_par_banque
    or new.moyen_paiement is distinct from old.moyen_paiement
  ) then
    if not (
      old.statut = 'attente_decaissement'
      and new.statut = 'decaisse'
    ) then
      raise exception
        'Le moyen de paiement ne peut être modifié qu’à la confirmation du décaissement.';
    end if;
  end if;

  if new.moyen_paiement is not null then
    if new.paye_par_banque is distinct from
       (new.moyen_paiement in ('cheque', 'virement')) then
      raise exception
        'Le moyen de paiement et le mode bancaire sont incohérents.';
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists guard_demandes_decaissement_payment_method
  on public.demandes_decaissement;

create trigger guard_demandes_decaissement_payment_method
before insert or update on public.demandes_decaissement
for each row
execute function public.guard_demandes_decaissement_payment_method();

commit;
