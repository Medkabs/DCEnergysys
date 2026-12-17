-- DG / DGA : pouvoir exécuter les actions des autres rôles (accès navigation déjà ouvert)
-- avec tampon « Nom (DG agissant pour …) » sur les visas hors de leur propre rôle.

create or replace function public.app_label_role(p_role text)
returns text
language sql
immutable
as $$
  select case lower(coalesce(p_role, ''))
    when 'achats' then 'Achats'
    when 'comptabilite' then 'Comptabilité'
    when 'comptable' then 'Comptabilité'
    when 'controle' then 'Contrôle Interne'
    when 'commercial' then 'Commercial'
    when 'operations' then 'Opérations'
    when 'projets_marches' then 'Projets & Marchés'
    when 'secretariat_general' then 'Secrétariat Général'
    when 'rh' then 'Ressources Humaines'
    when 'dg' then 'Direction Générale'
    when 'dga' then 'Direction Générale'
    else coalesce(nullif(p_role, ''), 'direction')
  end;
$$;

create or replace function public.app_stamp_delegation(p_target_roles jsonb)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := public.current_app_role();
  v_nom text := public.app_nom_courant();
  v_exec text;
  v_for text;
begin
  if v_nom is null or btrim(v_nom) = '' then
    v_nom := coalesce(auth.jwt()->>'email', 'Direction');
  end if;
  if v_role not in ('dg', 'dga') then
    return v_nom;
  end if;
  -- Visa propre DG/DGA : pas de mention « agissant pour »
  if p_target_roles ? v_role or (p_target_roles ? 'dg' and p_target_roles ? 'dga') then
    if (select bool_and(x in ('dg', 'dga')) from jsonb_array_elements_text(p_target_roles) x) then
      return v_nom;
    end if;
  end if;
  select public.app_label_role(x)
    into v_for
  from jsonb_array_elements_text(p_target_roles) x
  where x not in ('dg', 'dga')
  limit 1;
  if v_for is null then
    return v_nom;
  end if;
  v_exec := case when v_role = 'dga' then 'DGA' else 'DG' end;
  return v_nom || ' (' || v_exec || ' agissant pour ' || v_for || ')';
end;
$$;

create or replace function public.garde_visas() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  cfg jsonb := TG_ARGV[0]::jsonb;
  createurs text[] := string_to_array(coalesce(TG_ARGV[1], ''), ',');
  sans_soi text[] := string_to_array(coalesce(TG_ARGV[2], ''), ',');
  r text := public.current_app_role();
  nom text;
  email text := lower(coalesce(auth.jwt()->>'email', ''));
  nv jsonb := to_jsonb(NEW);
  ov jsonb := case when TG_OP = 'UPDATE' then to_jsonb(OLD) else '{}'::jsonb end;
  col text;
  roles jsonb;
  c text;
  createur text;
  patch jsonb := '{}'::jsonb;
  stamp text;
  allowed boolean;
begin
  if auth.uid() is null or r = 'administrateur' then return NEW; end if;
  nom := public.app_nom_courant();

  if TG_OP = 'UPDATE' then
    foreach c in array createurs loop
      if c <> '' and nv ? c and (nv->>c) is distinct from (ov->>c) then
        perform public.app_refuser('L''auteur d''un dossier ne peut pas être modifié.');
      end if;
    end loop;
  end if;

  for col, roles in select key, value from jsonb_each(cfg) loop
    if nv ? col and nullif(nv->>col, '') is not null and (nv->>col) is distinct from (ov->>col) then
      allowed := roles ? r;
      -- DG/DGA peuvent poser le visa d'un autre rôle (accès complet) — tampon traçable
      if not allowed and r in ('dg', 'dga') then
        allowed := true;
      end if;
      if not allowed then
        perform public.app_refuser(format('Ce visa (%s) est réservé à : %s.', col,
          (select string_agg(x, ', ') from jsonb_array_elements_text(roles) x)));
      end if;
      if col = any(sans_soi) then
        foreach c in array createurs loop
          createur := lower(trim(coalesce(ov->>c, nv->>c, '')));
          if c <> '' and createur <> '' and (
               createur = lower(trim(coalesce(nom, '')))
            or createur = email
            or createur like lower(trim(coalesce(nom, ''))) || ' (%'
          ) then
            perform public.app_refuser('Vous ne pouvez pas valider un dossier que vous avez créé.');
          end if;
        end loop;
      end if;
      stamp := nom;
      if r in ('dg', 'dga') and not (roles ? r) then
        stamp := public.app_stamp_delegation(roles);
      end if;
      -- Conserver le tampon client « Nom (DG agissant pour …) » s'il est déjà correct
      if r in ('dg', 'dga')
         and coalesce(nv->>col, '') ilike nom || ' (%agissant pour%' then
        stamp := nv->>col;
      end if;
      patch := patch || jsonb_build_object(col, stamp);
    end if;
  end loop;

  if patch <> '{}'::jsonb then
    NEW := jsonb_populate_record(NEW, patch);
  end if;
  return NEW;
end $$;

create or replace function public.can_process_assigned_stage(
  p_table_name text,
  p_status text,
  p_record_scope text,
  p_owner_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_scope text := public.current_app_scope();
  v_owner_scope text;
  v_role text := public.current_app_role();
  v_ok boolean;
begin
  if auth.uid() is null or v_scope is null then
    return false;
  end if;

  if v_scope <> 'groupe'
     and public.normalize_app_scope(p_record_scope) <> ''
     and public.normalize_app_scope(p_record_scope) <> v_scope then
    return false;
  end if;

  if p_owner_id is not null then
    select public.normalize_app_scope(p.scope)
      into v_owner_scope
    from public.profiles p
    where p.id = p_owner_id;
    if v_scope <> 'groupe' and coalesce(v_owner_scope, '') <> v_scope then
      return false;
    end if;
  elsif v_scope <> 'groupe' and public.normalize_app_scope(p_record_scope) = '' then
    return false;
  end if;

  v_ok := case p_table_name
    when 'demandes_achat' then
      (v_role = 'achats' and p_status in ('attente_achats', 'consultation_fournisseurs'))
      or (v_role = 'controle' and p_status = 'attente_validation_fournisseur')
      or (v_role in ('dg', 'dga') and p_status in (
        'attente_achats', 'consultation_fournisseurs',
        'attente_validation_fournisseur',
        'attente_dg', 'attente_validation_dg_fournisseur'
      ))
    when 'autorisations_paiement' then
      (v_role = 'comptabilite' and p_status in ('attente_comptable', 'attente_comptable_pm', 'autorisee'))
      or (v_role = 'controle' and p_status = 'attente_controle_interne')
      or (v_role = 'achats' and p_status = 'attente_achats_justificatif')
      or (v_role in ('dg', 'dga') and p_status in (
        'attente_comptable', 'attente_comptable_pm', 'autorisee',
        'attente_controle_interne', 'attente_achats_justificatif', 'attente_dg'
      ))
    when 'decaissements' then
      (v_role = 'comptabilite' and p_status in ('attente_comptable', 'attente_decaissement'))
      or (v_role = 'controle' and p_status = 'attente_controle')
      or (v_role = 'achats' and p_status = 'attente_achats_justificatif')
      or (v_role in ('dg', 'dga') and p_status in (
        'attente_comptable', 'attente_decaissement', 'attente_controle',
        'attente_achats_justificatif', 'attente_dg'
      ))
    when 'commandes_clients' then
      (v_role = 'commercial' and p_status = 'attente_commercial')
      or (v_role = 'comptabilite' and p_status = 'attente_comptable_seuil')
      or (v_role = 'controle' and p_status in (
        'attente_controle_seuil', 'attente_controle_bc', 'attente_controle_interne_vente'
      ))
      or (v_role = 'operations' and p_status in (
        'attente_operations', 'en_cours', 'attente_controle_interne_vente'
      ))
      or (v_role in ('dg', 'dga') and p_status in (
        'attente_commercial', 'attente_comptable_seuil',
        'attente_controle_seuil', 'attente_controle_bc', 'attente_controle_interne_vente',
        'attente_operations', 'en_cours', 'attente_dg_final'
      ))
    when 'contrats' then
      (v_role = 'controle' and p_status = 'attente_controle')
      or (v_role in ('dg', 'dga') and p_status in ('attente_controle', 'attente_signature_dg'))
    when 'employes' then
      (v_role = 'controle' and p_status = 'attente_controle_interne')
      or (v_role = 'rh')
      or (v_role in ('dg', 'dga'))
    when 'contrats_travail' then
      (v_role = 'controle' and p_status = 'attente_controle_interne')
      or (v_role = 'rh')
      or (v_role in ('dg', 'dga') and p_status in ('attente_controle_interne', 'attente_dg'))
    when 'conges' then
      (v_role = 'controle' and p_status = 'attente_controle_interne')
      or (v_role = 'rh')
      or (v_role in ('dg', 'dga') and p_status in ('attente_controle_interne', 'attente_dg'))
    when 'intentions_commande' then
      (v_role in ('dg', 'dga') and p_status in ('attente_dg', 'validee', 'envoyee', 'reponse_recue'))
      or (v_role = 'operations' and p_status in ('validee', 'envoyee', 'reponse_recue'))
    when 'rapprochements_bancaires' then
      v_role in ('controle', 'dg', 'dga') and p_status = 'attente_controle'
    when 'demandes_impression' then
      v_role in ('secretariat_general', 'dg', 'dga')
    else false
  end;

  return coalesce(v_ok, false);
end;
$$;

create or replace function public.garde_statut_paiement() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare r text := public.current_app_role();
begin
  if auth.uid() is null or r = 'administrateur' then return NEW; end if;
  if TG_OP = 'INSERT' then
    if NEW.statut in ('autorisee', 'payee', 'attente_dg') then
      perform public.app_refuser('Un paiement est créé en attente de vérification, jamais déjà autorisé ou payé.');
    end if;
    return NEW;
  end if;
  if OLD.statut = 'payee' and (NEW.statut is distinct from OLD.statut or NEW.montant is distinct from OLD.montant
      or NEW.montant_autorise is distinct from OLD.montant_autorise or NEW.fournisseur is distinct from OLD.fournisseur) then
    perform public.app_refuser('Un paiement payé ne peut plus être modifié.');
  end if;
  if NEW.statut is distinct from OLD.statut then
    if NEW.statut = 'autorisee' and r not in ('dg', 'dga') then
      perform public.app_refuser('Seuls le DG ou le DGA autorisent un paiement.');
    end if;
    if NEW.statut = 'payee' and (r not in ('comptabilite', 'dg', 'dga') or OLD.statut <> 'autorisee') then
      perform public.app_refuser('Seul le Comptable (ou DG/DGA agissant pour la Comptabilité) paie un paiement autorisé.');
    end if;
    if NEW.statut = 'attente_dg' and OLD.statut = 'attente_controle_interne' and r not in ('controle', 'dg', 'dga') then
      perform public.app_refuser('Le paiement doit d''abord être vérifié par le Contrôle Interne (ou la DG agissant pour ce rôle).');
    end if;
  end if;
  if OLD.statut = 'autorisee' and (NEW.montant is distinct from OLD.montant
      or NEW.montant_autorise is distinct from OLD.montant_autorise or NEW.fournisseur is distinct from OLD.fournisseur) then
    perform public.app_refuser('Montant et bénéficiaire sont verrouillés après l''autorisation du DG.');
  end if;
  return NEW;
end $$;

create or replace function public.garde_statut_decaissement() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare r text := public.current_app_role();
begin
  if auth.uid() is null or r = 'administrateur' then return NEW; end if;
  if TG_OP = 'INSERT' then
    if NEW.statut in ('attente_dg', 'attente_decaissement', 'decaisse') then
      perform public.app_refuser('Un décaissement est créé en attente de la Comptabilité.');
    end if;
    return NEW;
  end if;
  if OLD.statut = 'decaisse' and (NEW.statut is distinct from OLD.statut or NEW.montant is distinct from OLD.montant) then
    perform public.app_refuser('Un décaissement effectué ne peut plus être modifié.');
  end if;
  if NEW.statut is distinct from OLD.statut then
    if NEW.statut = 'attente_dg' and r not in ('controle', 'dg', 'dga') then
      perform public.app_refuser('Le décaissement doit être vérifié par le Contrôle Interne (ou la DG agissant pour ce rôle).');
    end if;
    if NEW.statut = 'attente_decaissement' and r not in ('dg', 'dga') then
      perform public.app_refuser('Seuls le DG ou le DGA valident un décaissement.');
    end if;
    if NEW.statut = 'decaisse' and (r not in ('comptabilite', 'dg', 'dga') or OLD.statut <> 'attente_decaissement') then
      perform public.app_refuser('Seul le Comptable (ou DG/DGA agissant pour la Comptabilité) décaisse après validation du DG.');
    end if;
  end if;
  if OLD.statut in ('attente_dg', 'attente_decaissement')
      and (NEW.montant is distinct from OLD.montant or NEW.lignes::text is distinct from OLD.lignes::text) then
    perform public.app_refuser('Le montant est verrouillé après la vérification du Contrôle Interne.');
  end if;
  return NEW;
end $$;

create or replace function public.garde_statut_demande_achat() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare r text := public.current_app_role();
begin
  if auth.uid() is null or r = 'administrateur' then return NEW; end if;
  if TG_OP = 'UPDATE' and NEW.statut is distinct from OLD.statut then
    if OLD.statut = 'attente_dg' and r not in ('dg', 'dga') then
      perform public.app_refuser('Cette demande attend la décision du DG ou du DGA.');
    end if;
    if NEW.statut = 'attente_validation_dg_fournisseur' and r not in ('controle', 'dg', 'dga') then
      perform public.app_refuser('Le choix du fournisseur doit être validé par le Contrôle Interne (ou la DG agissant pour ce rôle).');
    end if;
  end if;
  return NEW;
end $$;

create or replace function public.garde_statut_employe() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare r text := public.current_app_role();
begin
  if auth.uid() is null or r = 'administrateur' then return NEW; end if;
  if TG_OP = 'INSERT' then
    if NEW.statut_validation_dg in ('valide', 'attente_dg') then
      perform public.app_refuser('Un dossier employé est créé en attente du Contrôle Interne.');
    end if;
    return NEW;
  end if;
  if NEW.statut_validation_dg is distinct from OLD.statut_validation_dg then
    if NEW.statut_validation_dg = 'valide' and r not in ('dg', 'dga') then
      perform public.app_refuser('Seuls le DG ou le DGA valident un dossier employé.');
    end if;
    if NEW.statut_validation_dg = 'attente_dg' and r not in ('controle', 'dg', 'dga') then
      perform public.app_refuser('Le dossier doit d''abord être vérifié par le Contrôle Interne (ou la DG agissant pour ce rôle).');
    end if;
    if NEW.statut_validation_dg = 'rejete'
       and OLD.statut_validation_dg in ('attente_dg', 'attente_controle_interne')
       and r not in ('dg', 'dga', 'controle') then
      perform public.app_refuser('Ce dossier attend la décision du Contrôle, du DG ou du DGA.');
    end if;
  end if;
  if OLD.statut_validation_dg = 'valide' and NEW.salaire_base is distinct from OLD.salaire_base and r not in ('dg', 'dga') then
    perform public.app_refuser('Le salaire d''un employé validé ne change qu''avec l''accord du DG.');
  end if;
  return NEW;
end $$;

create or replace function public.garde_statut_contrat_travail() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare r text := public.current_app_role();
begin
  if auth.uid() is null or r = 'administrateur' then return NEW; end if;
  if TG_OP = 'INSERT' then
    if NEW.statut in ('valide', 'attente_dg') then
      perform public.app_refuser('Un contrat de travail est créé en attente du Contrôle Interne.');
    end if;
    return NEW;
  end if;
  if NEW.statut is distinct from OLD.statut then
    if NEW.statut = 'valide' and r not in ('dg', 'dga') then
      perform public.app_refuser('Seuls le DG ou le DGA valident un contrat de travail.');
    end if;
    if NEW.statut = 'attente_dg' and r not in ('controle', 'dg', 'dga') then
      perform public.app_refuser('Le contrat doit d''abord être vérifié par le Contrôle Interne (ou la DG agissant pour ce rôle).');
    end if;
    if NEW.statut = 'rejete'
       and OLD.statut in ('attente_dg', 'attente_controle_interne')
       and r not in ('dg', 'dga', 'controle') then
      perform public.app_refuser('Ce contrat attend la décision du Contrôle, du DG ou du DGA.');
    end if;
  end if;
  return NEW;
end $$;

create or replace function public.garde_statut_transporteur() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare r text := public.current_app_role();
begin
  if auth.uid() is null or r = 'administrateur' then return NEW; end if;
  if TG_OP = 'INSERT' then
    if NEW.statut in ('actif', 'attente_comptable') then
      perform public.app_refuser('Un transporteur est créé en attente du Contrôle Interne.');
    end if;
    return NEW;
  end if;
  if (NEW.banque is distinct from OLD.banque or NEW.numero_compte is distinct from OLD.numero_compte) then
    NEW.statut := 'attente_controle';
    NEW.controle_valide_par := null;
    NEW.controle_valide_le := null;
    NEW.comptable_enregistre_par := null;
    NEW.comptable_enregistre_le := null;
    return NEW;
  end if;
  if NEW.statut is distinct from OLD.statut then
    if NEW.statut = 'attente_comptable' and r not in ('controle', 'dg', 'dga') then
      perform public.app_refuser('Le transporteur doit être validé par le Contrôle Interne (ou la DG agissant pour ce rôle).');
    end if;
    if NEW.statut = 'actif' and (r not in ('comptabilite', 'dg', 'dga') or OLD.statut <> 'attente_comptable') then
      perform public.app_refuser('Seul le Comptable (ou DG/DGA agissant pour la Comptabilité) active un transporteur après le Contrôle.');
    end if;
  end if;
  return NEW;
end $$;
