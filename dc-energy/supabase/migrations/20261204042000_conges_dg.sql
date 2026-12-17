-- Leave requests: only the DG/DGA decides, and the approval deducts the days on the server.
create or replace function public.garde_statut_conge() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare r text := public.current_app_role();
begin
  if auth.uid() is null or r = 'administrateur' then return NEW; end if;
  if TG_OP = 'INSERT' then
    if NEW.statut in ('valide', 'rejete') then
      perform public.app_refuser('Une demande de congé est créée en attente du DG.');
    end if;
    return NEW;
  end if;
  if NEW.statut is distinct from OLD.statut and (NEW.statut in ('valide', 'rejete') or OLD.statut in ('valide', 'rejete'))
     and r not in ('dg', 'dga') then
    perform public.app_refuser('Seuls le DG ou le DGA décident d''une demande de congé.');
  end if;
  return NEW;
end $$;
drop trigger if exists trg_garde_statut on public.conges;
create trigger trg_garde_statut before insert or update on public.conges
  for each row execute function public.garde_statut_conge();

drop trigger if exists trg_garde_visas on public.conges;
create trigger trg_garde_visas before insert or update on public.conges for each row execute function public.garde_visas(
  '{"valide_par_dg":["dg","dga"]}', 'cree_par', '');

create or replace function public.deduire_conge() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_defaut numeric;
begin
  if NEW.statut = 'valide' and OLD.statut is distinct from 'valide' and NEW.employe_ref is not null then
    select nullif(valeur::jsonb->>'congesAnnuelsJours', '')::numeric into v_defaut
      from public.parametres_groupe where cle = 'dce_app_config';
    update public.employes
      set solde_conges = greatest(0, coalesce(solde_conges, v_defaut, 26) - coalesce(NEW.jours, 0))
      where ref = NEW.employe_ref;
  end if;
  return NEW;
end $$;
drop trigger if exists trg_deduire_conge on public.conges;
create trigger trg_deduire_conge after update on public.conges
  for each row execute function public.deduire_conge();
