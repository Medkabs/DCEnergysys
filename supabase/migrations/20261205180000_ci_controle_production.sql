-- Contrôle Interne production: congés CI → DG, colonnes de visa CI, assouplissement des gardes.

alter table public.conges
  add column if not exists controle_valide_par text,
  add column if not exists controle_valide_le text,
  add column if not exists motif_rejet text;

-- Création : forcément en attente CI (sauf admin). Décision finale valide/rejete : DG/DGA seulement.
-- Le Contrôle Interne peut viser (→ attente_dg) ou rejeter depuis attente_controle_interne.
create or replace function public.garde_statut_conge() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare r text := public.current_app_role();
begin
  if auth.uid() is null or r = 'administrateur' then return NEW; end if;

  if TG_OP = 'INSERT' then
    if NEW.statut in ('valide', 'rejete', 'attente_dg') then
      perform public.app_refuser('Une demande de congé est créée en attente du Contrôle Interne.');
    end if;
    NEW.statut := coalesce(nullif(NEW.statut, ''), 'attente_controle_interne');
    if NEW.statut is distinct from 'attente_controle_interne' then
      perform public.app_refuser('Une demande de congé est créée en attente du Contrôle Interne.');
    end if;
    return NEW;
  end if;

  if NEW.statut is distinct from OLD.statut then
    -- CI : attente_controle_interne → attente_dg | rejete
    if OLD.statut = 'attente_controle_interne'
       and NEW.statut in ('attente_dg', 'rejete')
       and r = 'controle' then
      return NEW;
    end if;
    -- DG/DGA : attente_dg → valide | rejete
    if OLD.statut = 'attente_dg'
       and NEW.statut in ('valide', 'rejete')
       and r in ('dg', 'dga') then
      return NEW;
    end if;
    -- Admin déjà géré plus haut ; tout autre changement de statut est refusé
    if NEW.statut in ('valide', 'rejete') or OLD.statut in ('valide', 'rejete')
       or NEW.statut is distinct from OLD.statut then
      if r not in ('dg', 'dga', 'controle') then
        perform public.app_refuser('Seuls le Contrôle Interne (visa) ou le DG/DGA (décision) traitent un congé.');
      elsif r = 'controle' and not (OLD.statut = 'attente_controle_interne' and NEW.statut in ('attente_dg', 'rejete')) then
        perform public.app_refuser('Le Contrôle Interne ne peut que viser ou rejeter une demande en attente CI.');
      elsif r in ('dg', 'dga') and not (OLD.statut = 'attente_dg' and NEW.statut in ('valide', 'rejete')) then
        perform public.app_refuser('Le DG/DGA décide uniquement après le visa du Contrôle Interne.');
      end if;
    end if;
  end if;
  return NEW;
end $$;

drop trigger if exists trg_garde_statut on public.conges;
create trigger trg_garde_statut before insert or update on public.conges
  for each row execute function public.garde_statut_conge();

-- Visas : CI peut poser controle_valide_* ; DG/DGA pose valide_par_dg
drop trigger if exists trg_garde_visas on public.conges;
create trigger trg_garde_visas before insert or update on public.conges for each row execute function public.garde_visas(
  '{"controle_valide_par":["controle"],"valide_par_dg":["dg","dga"]}', 'cree_par', '');
