-- Server-side security: audit detail, per-key settings rights, append-only journals,
-- approval stamps tied to roles (no self-approval), and status guards on money workflows.
-- Calls without a user session (service role, SQL console) are not restricted by the guards.

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */
create or replace function public.app_nom_courant() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(nullif(trim(full_name), ''), email) from public.profiles where id = auth.uid() limit 1;
$$;

create or replace function public.app_refuser(msg text) returns void
language plpgsql as $$
begin
  raise exception '%', msg using errcode = '42501';
end $$;

/* ------------------------------------------------------------------ */
/* 1. Audit log records what changed                                    */
/* ------------------------------------------------------------------ */
alter table public.audit_log add column if not exists changements jsonb;

create or replace function public.write_audit_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb;
  v_old jsonb;
  v_ref text;
  v_filiale text;
  v_name text;
  v_diff jsonb := null;
  k text;
begin
  v_row := case when TG_OP = 'DELETE' then to_jsonb(OLD) else to_jsonb(NEW) end;
  v_ref := coalesce(v_row->>'ref', v_row->>'cle', v_row->>'id');
  v_filiale := v_row->>'filiale';
  select full_name into v_name from public.profiles where id = auth.uid();
  if TG_OP = 'UPDATE' then
    v_old := to_jsonb(OLD);
    v_diff := '{}'::jsonb;
    for k in select jsonb_object_keys(v_row) loop
      if k not in ('created_at', 'jours') and (v_row->k) is distinct from (v_old->k) then
        v_diff := v_diff || jsonb_build_object(k, jsonb_build_object(
          'avant', left(coalesce(v_old->>k, ''), 400),
          'apres', left(coalesce(v_row->>k, ''), 400)));
      end if;
    end loop;
  elsif TG_OP = 'DELETE' then
    v_diff := jsonb_build_object('supprime', left(v_row::text, 1500));
  end if;
  insert into public.audit_log(table_name, row_ref, action, modifie_par_nom, modifie_le, filiale, changements)
  values (TG_TABLE_NAME, v_ref, TG_OP, coalesce(v_name, auth.jwt()->>'email', 'système'), now(), v_filiale, v_diff);
  if TG_OP = 'DELETE' then return OLD; else return NEW; end if;
end $$;

/* ------------------------------------------------------------------ */
/* 2. Settings: write rights per key                                    */
/* ------------------------------------------------------------------ */
create or replace function public.peut_ecrire_parametre(p_cle text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_cle in ('dce_historique_validations', 'dce_demandes_supprimees') then false
    when public.current_app_role() = 'administrateur' then true
    when p_cle = 'dce_app_config' then public.current_app_role() in ('dg', 'dga', 'rh')
    when p_cle in ('dce_caisse', 'dce_restes_a_payer', 'dce_tresorerie_base', 'dce_ca_objectif_mensuel', 'dce_structure_prix_carburant')
      then public.current_app_role() in ('comptabilite', 'dg', 'dga')
    when p_cle = 'dce_achats_internationaux' then public.current_app_role() in ('achats', 'controle', 'projets_marches', 'dg', 'dga')
    when p_cle like 'dce\_%' then public.current_app_role() in ('dg', 'dga')
    else public.current_app_role() in ('comptabilite', 'dg', 'dga')
  end;
$$;

drop policy if exists rbac_settings_insert on public.parametres_groupe;
drop policy if exists rbac_settings_update on public.parametres_groupe;
drop policy if exists rbac_comptabilite_insert on public.parametres_groupe;
drop policy if exists rbac_comptabilite_update on public.parametres_groupe;
drop policy if exists rbac_direction_insert on public.parametres_groupe;
drop policy if exists rbac_direction_update on public.parametres_groupe;
drop policy if exists rbac_admin_insert on public.parametres_groupe;
drop policy if exists rbac_admin_update on public.parametres_groupe;
drop policy if exists prm_ecriture_insert on public.parametres_groupe;
drop policy if exists prm_ecriture_update on public.parametres_groupe;
create policy prm_ecriture_insert on public.parametres_groupe for insert to authenticated
  with check (public.peut_ecrire_parametre(cle));
create policy prm_ecriture_update on public.parametres_groupe for update to authenticated
  using (public.peut_ecrire_parametre(cle)) with check (public.peut_ecrire_parametre(cle));

/* ------------------------------------------------------------------ */
/* 3. Append-only journals (no update / delete policy = immutable)      */
/* ------------------------------------------------------------------ */
create or replace function public.journal_signer() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  NEW.created_at := now();
  if auth.uid() is not null then
    NEW.auteur_id := auth.uid();
    NEW.auteur := public.app_nom_courant();
  end if;
  return NEW;
end $$;

create table if not exists public.journal_validations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  dossier text not null,
  action text not null,
  montant numeric,
  motif text,
  direction text,
  filiale text default 'DC Energy',
  auteur text,
  auteur_id uuid default auth.uid()
);
alter table public.journal_validations enable row level security;
drop trigger if exists trg_signer on public.journal_validations;
create trigger trg_signer before insert on public.journal_validations for each row execute function public.journal_signer();
drop policy if exists jv_insert on public.journal_validations;
create policy jv_insert on public.journal_validations for insert to authenticated
  with check (public.current_app_role() <> '');
drop policy if exists jv_select on public.journal_validations;
create policy jv_select on public.journal_validations for select to authenticated
  using (auteur_id = auth.uid() or public.has_app_role(array['controle', 'administrateur', 'dg', 'dga']));

create table if not exists public.suppressions_demandes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  ref text not null,
  titre text,
  motif text,
  ap jsonb,
  type_achat text,
  fournisseur text,
  montant numeric,
  etape text,
  filiale text default 'DC Energy',
  auteur text,
  auteur_id uuid default auth.uid()
);
alter table public.suppressions_demandes enable row level security;
drop trigger if exists trg_signer on public.suppressions_demandes;
create trigger trg_signer before insert on public.suppressions_demandes for each row execute function public.journal_signer();
drop policy if exists sd_insert on public.suppressions_demandes;
create policy sd_insert on public.suppressions_demandes for insert to authenticated
  with check (public.current_app_role() <> '');
drop policy if exists sd_select on public.suppressions_demandes;
create policy sd_select on public.suppressions_demandes for select to authenticated
  using (public.has_app_role(array['controle', 'achats', 'administrateur', 'dg', 'dga']));

create table if not exists public.caisse_comptages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  date text,
  compte numeric not null,
  solde numeric,
  ecart numeric,
  surprise boolean not null default true,
  temoin text,
  observations text,
  explication text,
  filiale text default 'DC Energy',
  auteur text,
  auteur_id uuid default auth.uid()
);
alter table public.caisse_comptages enable row level security;
drop trigger if exists trg_signer on public.caisse_comptages;
create trigger trg_signer before insert on public.caisse_comptages for each row execute function public.journal_signer();
drop policy if exists cc_insert on public.caisse_comptages;
create policy cc_insert on public.caisse_comptages for insert to authenticated
  with check (public.has_app_role(array['controle', 'comptabilite', 'administrateur']));
drop policy if exists cc_select on public.caisse_comptages;
create policy cc_select on public.caisse_comptages for select to authenticated
  using (public.has_app_role(array['controle', 'comptabilite', 'administrateur', 'dg', 'dga']));

drop trigger if exists trg_audit_log on public.journal_validations;
create trigger trg_audit_log after insert or update or delete on public.journal_validations for each row execute function public.write_audit_log();
drop trigger if exists trg_audit_log on public.suppressions_demandes;
create trigger trg_audit_log after insert or update or delete on public.suppressions_demandes for each row execute function public.write_audit_log();
drop trigger if exists trg_audit_log on public.caisse_comptages;
create trigger trg_audit_log after insert or update or delete on public.caisse_comptages for each row execute function public.write_audit_log();
drop trigger if exists trg_audit_log on public.password_reset_requests;
create trigger trg_audit_log after insert or update or delete on public.password_reset_requests for each row execute function public.write_audit_log();

/* ------------------------------------------------------------------ */
/* 4. Approval stamps                                                   */
/*    ARGV[0] = {"column": ["role", ...]}                               */
/*    ARGV[1] = creator columns, ARGV[2] = stamps refused to the creator*/
/* ------------------------------------------------------------------ */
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
      if not (roles ? r) then
        perform public.app_refuser(format('Ce visa (%s) est réservé à : %s.', col,
          (select string_agg(x, ', ') from jsonb_array_elements_text(roles) x)));
      end if;
      if col = any(sans_soi) then
        foreach c in array createurs loop
          createur := lower(trim(coalesce(ov->>c, nv->>c, '')));
          if c <> '' and createur <> '' and (createur = lower(trim(coalesce(nom, ''))) or createur = email) then
            perform public.app_refuser('Vous ne pouvez pas valider un dossier que vous avez créé.');
          end if;
        end loop;
      end if;
      patch := patch || jsonb_build_object(col, nom);
    end if;
  end loop;

  if patch <> '{}'::jsonb then
    NEW := jsonb_populate_record(NEW, patch);
  end if;
  return NEW;
end $$;

drop trigger if exists trg_garde_visas on public.decaissements;
create trigger trg_garde_visas before insert or update on public.decaissements for each row execute function public.garde_visas(
  '{"comptable_confirme_par":["comptabilite"],"montant_renseigne_par":["comptabilite"],"controle_verifie_par":["controle"],"dg_valide_par":["dg","dga"],"decaisse_par":["comptabilite"]}',
  'cree_par,demandeur', 'controle_verifie_par,dg_valide_par');

drop trigger if exists trg_garde_visas on public.autorisations_paiement;
create trigger trg_garde_visas before insert or update on public.autorisations_paiement for each row execute function public.garde_visas(
  '{"decision_autorisee_par":["dg","dga"],"decision_confirmee_par":["dg","dga"]}',
  'emis_par', 'decision_autorisee_par,decision_confirmee_par');

drop trigger if exists trg_garde_visas on public.demandes_achat;
create trigger trg_garde_visas before insert or update on public.demandes_achat for each row execute function public.garde_visas(
  '{"achats_valide_par":["achats"],"dg_confirme_par":["dg","dga"],"controle_valide_fournisseur_par":["controle"],"decision_autorisee_par":["dg","dga"],"decision_confirmee_par":["dg","dga"],"bc_emis_par":["achats"],"fournisseur_propose_par":["achats"],"cloture_par":["achats"]}',
  'cree_par,demandeur', 'dg_confirme_par,controle_valide_fournisseur_par,decision_autorisee_par,decision_confirmee_par');

drop trigger if exists trg_garde_visas on public.commandes_clients;
create trigger trg_garde_visas before insert or update on public.commandes_clients for each row execute function public.garde_visas(
  '{"valide_par_dg_dga":["dg","dga"],"controle_valide_par":["controle"],"controle_seuil_valide_par":["controle"],"comptable_seuil_valide_par":["comptabilite"],"bc_vise_par":["controle"],"decision_autorisee_par":["dg","dga"],"decision_confirmee_par":["dg","dga"]}',
  '', '');

drop trigger if exists trg_garde_visas on public.employes;
create trigger trg_garde_visas before insert or update on public.employes for each row execute function public.garde_visas(
  '{"valide_par_dg":["dg","dga"],"controle_valide_par":["controle"]}',
  'cree_par', 'valide_par_dg,controle_valide_par');

drop trigger if exists trg_garde_visas on public.contrats_travail;
create trigger trg_garde_visas before insert or update on public.contrats_travail for each row execute function public.garde_visas(
  '{"valide_par_dg":["dg","dga"],"controle_valide_par":["controle"]}',
  'cree_par', 'valide_par_dg,controle_valide_par');

drop trigger if exists trg_garde_visas on public.contrats;
create trigger trg_garde_visas before insert or update on public.contrats for each row execute function public.garde_visas(
  '{"controle_valide_par":["controle"]}', 'cree_par', 'controle_valide_par');

drop trigger if exists trg_garde_visas on public.fournisseurs_transport;
create trigger trg_garde_visas before insert or update on public.fournisseurs_transport for each row execute function public.garde_visas(
  '{"controle_valide_par":["controle"],"comptable_enregistre_par":["comptabilite"]}',
  'cree_par', 'controle_valide_par,comptable_enregistre_par');

drop trigger if exists trg_garde_visas on public.rapprochements_bancaires;
create trigger trg_garde_visas before insert or update on public.rapprochements_bancaires for each row execute function public.garde_visas(
  '{"controle_verifie_par":["controle"]}', 'cree_par', 'controle_verifie_par');

drop trigger if exists trg_garde_visas on public.intentions_commande;
create trigger trg_garde_visas before insert or update on public.intentions_commande for each row execute function public.garde_visas(
  '{"dg_valide_par":["dg","dga"]}', '', '');

/* ------------------------------------------------------------------ */
/* 5. Status guards                                                     */
/* ------------------------------------------------------------------ */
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
    if NEW.statut = 'payee' and (r <> 'comptabilite' or OLD.statut <> 'autorisee') then
      perform public.app_refuser('Seule la Comptabilité paie, et uniquement un paiement autorisé par le DG.');
    end if;
    if NEW.statut = 'attente_dg' and OLD.statut = 'attente_controle_interne' and r <> 'controle' then
      perform public.app_refuser('Le paiement doit d''abord être vérifié par le Contrôle Interne.');
    end if;
  end if;
  if OLD.statut = 'autorisee' and (NEW.montant is distinct from OLD.montant
      or NEW.montant_autorise is distinct from OLD.montant_autorise or NEW.fournisseur is distinct from OLD.fournisseur) then
    perform public.app_refuser('Montant et bénéficiaire sont verrouillés après l''autorisation du DG.');
  end if;
  return NEW;
end $$;
drop trigger if exists trg_garde_statut on public.autorisations_paiement;
create trigger trg_garde_statut before insert or update on public.autorisations_paiement
  for each row execute function public.garde_statut_paiement();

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
    if NEW.statut = 'attente_dg' and r <> 'controle' then
      perform public.app_refuser('Le décaissement doit être vérifié par le Contrôle Interne.');
    end if;
    if NEW.statut = 'attente_decaissement' and r not in ('dg', 'dga') then
      perform public.app_refuser('Seuls le DG ou le DGA valident un décaissement.');
    end if;
    if NEW.statut = 'decaisse' and (r <> 'comptabilite' or OLD.statut <> 'attente_decaissement') then
      perform public.app_refuser('Seule la Comptabilité décaisse, après validation du DG.');
    end if;
  end if;
  if OLD.statut in ('attente_dg', 'attente_decaissement')
      and (NEW.montant is distinct from OLD.montant or NEW.lignes::text is distinct from OLD.lignes::text) then
    perform public.app_refuser('Le montant est verrouillé après la vérification du Contrôle Interne.');
  end if;
  return NEW;
end $$;
drop trigger if exists trg_garde_statut on public.decaissements;
create trigger trg_garde_statut before insert or update on public.decaissements
  for each row execute function public.garde_statut_decaissement();

create or replace function public.garde_statut_demande_achat() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare r text := public.current_app_role();
begin
  if auth.uid() is null or r = 'administrateur' then return NEW; end if;
  if TG_OP = 'UPDATE' and NEW.statut is distinct from OLD.statut then
    if OLD.statut = 'attente_dg' and r not in ('dg', 'dga') then
      perform public.app_refuser('Cette demande attend la décision du DG ou du DGA.');
    end if;
    if NEW.statut = 'attente_validation_dg_fournisseur' and r <> 'controle' then
      perform public.app_refuser('Le choix du fournisseur doit être validé par le Contrôle Interne.');
    end if;
  end if;
  return NEW;
end $$;
drop trigger if exists trg_garde_statut on public.demandes_achat;
create trigger trg_garde_statut before update on public.demandes_achat
  for each row execute function public.garde_statut_demande_achat();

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
    if NEW.statut_validation_dg = 'attente_dg' and r <> 'controle' then
      perform public.app_refuser('Le dossier doit d''abord être vérifié par le Contrôle Interne.');
    end if;
    if NEW.statut_validation_dg = 'rejete' and OLD.statut_validation_dg = 'attente_dg' and r not in ('dg', 'dga') then
      perform public.app_refuser('Ce dossier attend la décision du DG ou du DGA.');
    end if;
  end if;
  if OLD.statut_validation_dg = 'valide' and NEW.salaire_base is distinct from OLD.salaire_base and r not in ('dg', 'dga') then
    perform public.app_refuser('Le salaire d''un employé validé ne change qu''avec l''accord du DG.');
  end if;
  return NEW;
end $$;
drop trigger if exists trg_garde_statut on public.employes;
create trigger trg_garde_statut before insert or update on public.employes
  for each row execute function public.garde_statut_employe();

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
    if NEW.statut = 'attente_dg' and r <> 'controle' then
      perform public.app_refuser('Le contrat doit d''abord être vérifié par le Contrôle Interne.');
    end if;
    if NEW.statut = 'rejete' and OLD.statut = 'attente_dg' and r not in ('dg', 'dga') then
      perform public.app_refuser('Ce contrat attend la décision du DG ou du DGA.');
    end if;
  end if;
  return NEW;
end $$;
drop trigger if exists trg_garde_statut on public.contrats_travail;
create trigger trg_garde_statut before insert or update on public.contrats_travail
  for each row execute function public.garde_statut_contrat_travail();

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
    if NEW.statut = 'attente_comptable' and r <> 'controle' then
      perform public.app_refuser('Le transporteur doit être validé par le Contrôle Interne.');
    end if;
    if NEW.statut = 'actif' and (r <> 'comptabilite' or OLD.statut <> 'attente_comptable') then
      perform public.app_refuser('Seule la Comptabilité active un transporteur, après le Contrôle Interne.');
    end if;
  end if;
  return NEW;
end $$;
drop trigger if exists trg_garde_statut on public.fournisseurs_transport;
create trigger trg_garde_statut before insert or update on public.fournisseurs_transport
  for each row execute function public.garde_statut_transporteur();
