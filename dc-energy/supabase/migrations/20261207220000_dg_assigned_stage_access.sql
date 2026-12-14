-- DG / DGA : pouvoir LIRE et VALIDER les dossiers en attente de leur visa.
-- Constat production :
--  * rbac_exec_read = SELECT seulement
--  * la seule voie UPDATE pour le DG est app_assigned_stage_update → can_process_assigned_stage
--  * can_process_assigned_stage n'incluait PAS dg/dga sur attente_dg / attente_dg_final
--    → le DG voyait (ou pas) les dossiers mais ne pouvait pas les valider ; les notifications
--      arrivaient dans le vide.
-- On corrige la fonction + on ajoute des politiques UPDATE explicites DG/DGA.

create or replace function public.current_app_scope()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.normalize_app_scope(scope)
  from public.profiles
  where id = auth.uid()
    and coalesce(actif, false) = true
  limit 1;
$$;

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

  return case p_table_name
    when 'demandes_achat' then
      (v_role = 'achats' and p_status in ('attente_achats', 'consultation_fournisseurs'))
      or (v_role = 'controle' and p_status = 'attente_validation_fournisseur')
      or (v_role in ('dg', 'dga') and p_status in ('attente_dg', 'attente_validation_dg_fournisseur'))
    when 'autorisations_paiement' then
      (v_role = 'comptabilite' and p_status in ('attente_comptable', 'attente_comptable_pm'))
      or (v_role = 'controle' and p_status = 'attente_controle_interne')
      or (v_role = 'achats' and p_status = 'attente_achats_justificatif')
      or (v_role in ('dg', 'dga') and p_status = 'attente_dg')
    when 'decaissements' then
      (v_role = 'comptabilite' and p_status in ('attente_comptable', 'attente_decaissement'))
      or (v_role = 'controle' and p_status = 'attente_controle')
      or (v_role = 'achats' and p_status = 'attente_achats_justificatif')
      or (v_role in ('dg', 'dga') and p_status = 'attente_dg')
    when 'commandes_clients' then
      (v_role = 'commercial' and p_status = 'attente_commercial')
      or (v_role = 'comptabilite' and p_status = 'attente_comptable_seuil')
      or (v_role = 'controle' and p_status in (
        'attente_controle_seuil', 'attente_controle_bc', 'attente_controle_interne_vente'
      ))
      or (v_role = 'operations' and p_status in (
        'attente_operations', 'en_cours', 'attente_controle_interne_vente'
      ))
      or (v_role in ('dg', 'dga') and p_status = 'attente_dg_final')
    when 'contrats' then
      (v_role = 'controle' and p_status = 'attente_controle')
      or (v_role in ('dg', 'dga') and p_status = 'attente_signature_dg')
    when 'employes' then
      (v_role = 'controle' and p_status = 'attente_controle_interne')
      or (v_role in ('dg', 'dga') and p_status = 'attente_dg')
    when 'contrats_travail' then
      (v_role = 'controle' and p_status = 'attente_controle_interne')
      or (v_role in ('dg', 'dga') and p_status = 'attente_dg')
    when 'conges' then
      (v_role = 'controle' and p_status = 'attente_controle_interne')
      or (v_role in ('dg', 'dga') and p_status = 'attente_dg')
    when 'intentions_commande' then
      (v_role in ('dg', 'dga') and p_status = 'attente_dg')
      or (v_role = 'operations' and p_status in ('validee', 'envoyee', 'reponse_recue'))
    when 'rapprochements_bancaires' then
      v_role = 'controle' and p_status = 'attente_controle'
    when 'demandes_impression' then
      v_role = 'secretariat_general'
    else false
  end;
end;
$$;

-- Politiques UPDATE explicites DG/DGA (en plus de app_assigned_stage_update).
do $$
declare
  t text;
begin
  foreach t in array array[
    'demandes_achat',
    'autorisations_paiement',
    'decaissements',
    'commandes_clients',
    'contrats',
    'employes',
    'contrats_travail',
    'conges',
    'intentions_commande',
    'gapd_dossiers',
    'deletion_requests'
  ]
  loop
    if to_regclass('public.' || t) is null then
      continue;
    end if;
    execute format('drop policy if exists rbac_exec_update on public.%I', t);
    execute format(
      'create policy rbac_exec_update on public.%I for update to authenticated using (public.has_app_role(array[''dg'', ''dga''])) with check (public.has_app_role(array[''dg'', ''dga'']))',
      t
    );
  end loop;
end $$;

-- Push aussi pour les décaissements / intentions transmis au DG.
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
exception when others then
  return new;
end;
$$;

drop trigger if exists push_decaissements on public.decaissements;
create trigger push_decaissements after insert or update of statut on public.decaissements
for each row execute function public.enqueue_activity_push();

drop trigger if exists push_intentions on public.intentions_commande;
create trigger push_intentions after insert or update of statut on public.intentions_commande
for each row execute function public.enqueue_activity_push();
