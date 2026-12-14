-- Visibilité / écritures croisées : Mon RH (self-read employes),
-- congés sans filiale, paramètres domaine (dce_app_config), push congés.

begin;

-- 1) Employés : chaque compte lié lit sa propre fiche (Mon RH / demande de congé).
--    Écriture toujours limitée RH / CI / DG / admin.
drop policy if exists app_record_ownership_guard on public.employes;
create policy app_record_ownership_guard on public.employes
  as restrictive for all to authenticated
  using (
    (
      public.current_app_role() in ('administrateur', 'rh', 'dg', 'dga', 'controle')
      and (
        public.current_app_scope() = 'groupe'
        or public.normalize_app_scope(filiale) = public.current_app_scope()
        or public.normalize_app_scope(filiale) = ''
      )
    )
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.employee_id is not null
        and p.employee_id = employes.id
    )
  )
  with check (
    public.current_app_role() in ('administrateur', 'rh', 'dg', 'dga', 'controle')
    and (
      public.current_app_scope() = 'groupe'
      or public.normalize_app_scope(filiale) = public.current_app_scope()
      or public.normalize_app_scope(filiale) = ''
    )
  );

-- 2) Backfill filiale manquante (lignes invisibles pour RH/CI non-groupe).
update public.conges
set filiale = 'DC Energy'
where filiale is null or btrim(filiale) = '';

update public.contrats_travail
set filiale = 'DC Energy'
where filiale is null or btrim(filiale) = '';

update public.employes
set filiale = 'DC Energy'
where filiale is null or btrim(filiale) = '';

-- 3) Stages assignés : filiale vide = périmètre courant pour tables RH / congés.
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
  v_hr_tables text[] := array[
    'conges', 'contrats_travail', 'employes', 'pointages',
    'employe_documents', 'onboarding_checklists', 'bulletins_paie', 'performances'
  ];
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
    if v_scope <> 'groupe' and coalesce(v_owner_scope, '') <> '' and v_owner_scope <> v_scope then
      return false;
    end if;
  elsif v_scope <> 'groupe' and public.normalize_app_scope(p_record_scope) = '' then
    if not (p_table_name = any (v_hr_tables)) then
      return false;
    end if;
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

-- 4) Paramètres métier par direction : directeurs (et CI) peuvent écrire dce_app_config.
create or replace function public.peut_ecrire_parametre(p_cle text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_cle in ('dce_historique_validations', 'dce_demandes_supprimees') then false
    when public.current_app_role() = 'administrateur' then true
    when p_cle = 'dce_app_config' then public.current_app_role() in (
      'dg', 'dga', 'rh', 'controle', 'comptabilite', 'commercial', 'operations',
      'achats', 'secretariat_general', 'projets_marches'
    )
    when p_cle in ('dce_app_config_pending', 'dce_parametres_financiers_pending')
      then public.current_app_role() in ('controle', 'dg', 'dga', 'comptabilite')
    when p_cle = 'dce_ci_control'
      then public.current_app_role() in ('controle', 'dg', 'dga')
    when p_cle in (
      'dce_caisse', 'dce_restes_a_payer', 'dce_tresorerie_base', 'dce_ca_objectif_mensuel',
      'dce_structure_prix_carburant', 'dce_proformas_carburant', 'dce_cautions_bancaires',
      'dce_declarations_douane'
    ) then public.current_app_role() in ('comptabilite', 'dg', 'dga')
    when p_cle = 'dce_achats_internationaux'
      then public.current_app_role() in ('achats', 'controle', 'projets_marches', 'dg', 'dga')
    when p_cle = 'dce_visas_sorties'
      then public.current_app_role() in ('controle', 'comptabilite', 'dg', 'dga')
    when p_cle = 'dce_clients_parametres'
      then public.current_app_role() in ('commercial', 'dg', 'dga')
    when p_cle = 'dce_marketing'
      then public.current_app_role() in ('commercial', 'dg', 'dga')
    when p_cle = 'dce_reunions' then public.current_app_role() <> ''
    when p_cle = 'dce_ordres_dg' then public.current_app_role() <> ''
    when p_cle like 'dce\_%' then public.current_app_role() in ('dg', 'dga')
    else public.current_app_role() in ('comptabilite', 'dg', 'dga')
  end;
$$;

-- 5) Push congés : garder /#/conges_a_valider (alias RH côté client → rh_conges).
create or replace function public.enqueue_activity_push()
returns trigger
language plpgsql
security definer
set search_path = public, net
as $$
declare
  roles text[] := array[]::text[];
  ids text[] := array[]::text[];
  title text := 'DC Energy';
  body text := 'Nouvelle activité';
  dest text := '/#/attente';
  ref text := '';
  secret text;
begin
  if tg_table_name <> 'messages' then
    ref := coalesce(to_jsonb(new)->>'ref', '');
  end if;

  if tg_table_name = 'messages' then
    if tg_op <> 'INSERT' then return new; end if;
    title := 'Nouveau message';
    body := left(coalesce(new.contenu, 'Vous avez un message.'), 140);
    if coalesce(new.channel, '') like 'DM:%' then
      ids := string_to_array(substring(new.channel from 4), '|');
      ids := array_remove(ids, coalesce(new.auteur_id, ''));
    end if;
  elsif tg_op = 'UPDATE' and to_jsonb(new)->>'statut' is not distinct from to_jsonb(old)->>'statut' then
    return new;
  elsif tg_table_name = 'demandes_achat' then
    if new.statut in ('attente_achats', 'consultation_fournisseurs') then roles := array['achats'];
    elsif new.statut in ('attente_dg', 'attente_validation_dg_fournisseur') then roles := array['dg', 'dga', 'administrateur'];
    elsif new.statut = 'attente_validation_fournisseur' then roles := array['controle'];
    elsif new.statut = 'attente_comptable_pm' then roles := array['comptable'];
    end if;
    body := 'Demande ' || ref;
  elsif tg_table_name = 'autorisations_paiement' then
    if new.statut in ('attente_comptable', 'autorisee') then roles := array['comptable'];
    elsif new.statut = 'attente_controle_interne' then roles := array['controle'];
    elsif new.statut = 'attente_dg' then roles := array['dg', 'dga', 'administrateur'];
    elsif new.statut = 'attente_achats_justificatif' then roles := array['achats'];
    end if;
    body := 'Paiement ' || ref;
  elsif tg_table_name = 'decaissements' then
    if new.statut = 'attente_controle' then roles := array['controle'];
    elsif new.statut = 'attente_dg' then roles := array['dg', 'dga', 'administrateur'];
    elsif new.statut = 'attente_decaissement' then roles := array['comptable'];
    end if;
    body := 'Décaissement ' || ref;
    dest := '/#/decaissement_a_valider';
  elsif tg_table_name = 'commandes_clients' then
    if new.statut = 'attente_operations' then roles := array['operations'];
    elsif new.statut = 'attente_commercial' then roles := array['commercial'];
    elsif new.statut = 'attente_dg_final' then roles := array['dg', 'dga', 'administrateur'];
    elsif new.statut in ('attente_controle_interne_vente', 'attente_controle_seuil', 'attente_controle_bc') then roles := array['controle'];
    elsif new.statut = 'attente_comptable_seuil' then roles := array['comptable'];
    end if;
    body := 'Commande ' || ref;
  elsif tg_table_name = 'conges' then
    if new.statut = 'attente_dg' then roles := array['dg', 'dga', 'rh', 'administrateur'];
    elsif new.statut = 'attente_controle_interne' then roles := array['controle', 'rh'];
    end if;
    body := 'Congé de ' || coalesce(new.employe_nom, ref);
    dest := '/#/conges_a_valider';
  elsif tg_table_name = 'demandes_impression' then
    if new.statut = 'en_attente' then roles := array['secretariat_general']; end if;
    body := 'Impression ' || ref;
    dest := '/#/sg_impressions';
  elsif tg_table_name = 'intentions_commande' then
    if new.statut = 'attente_dg' then roles := array['dg', 'dga', 'administrateur']; end if;
    body := 'Intention ' || ref;
    dest := '/#/intentions_a_valider';
  end if;

  if coalesce(array_length(roles, 1), 0) = 0 and coalesce(array_length(ids, 1), 0) = 0 then
    return new;
  end if;

  select h.secret into secret from public.push_hook h where h.id = 1;
  if secret is null or secret = '' then return new; end if;

  perform net.http_post(
    url := 'https://pmfkovfzwsokzwucoxzt.supabase.co/functions/v1/notify-activity',
    body := jsonb_build_object('roles', to_jsonb(roles), 'profileIds', to_jsonb(ids), 'title', title, 'body', body, 'url', dest, 'tag', tg_table_name),
    params := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-hook', secret),
    timeout_milliseconds := 20000
  );
  return new;
end;
$$;

commit;
