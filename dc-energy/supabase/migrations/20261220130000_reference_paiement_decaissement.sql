begin;

alter table public.demandes_decaissement
  add column if not exists reference_paiement text;

alter table public.decaissements
  add column if not exists reference_paiement text;

create or replace function public.guard_demandes_decaissement_payment_method()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $function$
begin
  if tg_op = 'INSERT' then
    if new.paye_par_banque
       or new.moyen_paiement is not null
       or new.reference_paiement is not null then
      raise exception
        'Le moyen et la référence de paiement sont renseignés uniquement à la confirmation du décaissement.';
    end if;

    return new;
  end if;

  if (
    new.paye_par_banque is distinct from old.paye_par_banque
    or new.moyen_paiement is distinct from old.moyen_paiement
    or new.reference_paiement is distinct from old.reference_paiement
  ) then
    if not (
      old.statut = 'attente_decaissement'
      and new.statut = 'decaisse'
    ) then
      raise exception
        'Le moyen et la référence de paiement ne peuvent être renseignés qu’à la confirmation du décaissement.';
    end if;
  end if;

  if new.moyen_paiement is not null then
    if new.paye_par_banque is distinct from
       (new.moyen_paiement in ('cheque', 'virement')) then
      raise exception
        'Le moyen de paiement et le mode bancaire sont incohérents.';
    end if;
  end if;

  if new.statut = 'decaisse'
     and old.statut is distinct from 'decaisse'
     and (new.paye_par_banque or new.moyen_paiement in ('cheque', 'virement'))
     and nullif(btrim(new.reference_paiement), '') is null then
    raise exception
      'La référence bancaire du chèque ou du virement est obligatoire.';
  end if;

  return new;
end;
$function$;

create or replace function public.guard_decaissements_payment_method()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $function$
begin
  if tg_op = 'INSERT' then
    if new.paye_par_banque
       or new.moyen_paiement is not null
       or new.reference_paiement is not null then
      raise exception
        'Le moyen et la référence de paiement sont renseignés uniquement à la confirmation du décaissement.';
    end if;

    return new;
  end if;

  if (
    new.paye_par_banque is distinct from old.paye_par_banque
    or new.moyen_paiement is distinct from old.moyen_paiement
    or new.reference_paiement is distinct from old.reference_paiement
  ) then
    if not (
      old.statut is distinct from 'decaisse'
      and new.statut = 'decaisse'
    ) then
      raise exception
        'Le moyen et la référence de paiement ne peuvent être renseignés qu’à la confirmation du décaissement.';
    end if;
  end if;

  if new.moyen_paiement is not null then
    if new.paye_par_banque is distinct from
       (new.moyen_paiement in ('cheque', 'virement')) then
      raise exception
        'Le moyen de paiement et le mode bancaire sont incohérents.';
    end if;
  end if;

  if new.statut = 'decaisse'
     and old.statut is distinct from 'decaisse'
     and (new.paye_par_banque or new.moyen_paiement in ('cheque', 'virement'))
     and nullif(btrim(new.reference_paiement), '') is null then
    raise exception
      'La référence bancaire du chèque ou du virement est obligatoire.';
  end if;

  return new;
end;
$function$;

commit;
