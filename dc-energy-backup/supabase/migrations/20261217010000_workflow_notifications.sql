begin;

create table if not exists public.dce_workflow_notification_counters (
  source_table text not null,
  source_key text not null,
  last_transfer bigint not null default 0,
  primary key (source_table, source_key)
);

create table if not exists public.dce_workflow_notification_events (
  dedupe_key text primary key,
  source_table text not null,
  source_key text not null,
  source_id uuid,
  from_stage text,
  to_stage text not null,
  recipient_roles text[] not null default '{}',
  recipient_profile_ids uuid[] not null default '{}',
  excluded_profile_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

alter table public.dce_workflow_notification_counters enable row level security;
alter table public.dce_workflow_notification_events enable row level security;
revoke all on public.dce_workflow_notification_counters from public, anon, authenticated;
revoke all on public.dce_workflow_notification_events from public, anon, authenticated;

create or replace function public.dce_workflow_safe_uuid(p_value text)
returns uuid
language plpgsql
immutable
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if p_value is null or p_value !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  return p_value::uuid;
end;
$$;

create or replace function public.dce_workflow_row_in_scope(p_row jsonb)
returns boolean
language sql
immutable
set search_path = pg_catalog, public, pg_temp
as $$
  select p_row is not null
    and (
      not (p_row ? 'filiale')
      or nullif(p_row->>'filiale', '') is null
      or p_row->>'filiale' = 'DC Energy'
    )
    and (
      not (p_row ? 'scope')
      or nullif(p_row->>'scope', '') is null
      or p_row->>'scope' = 'dcenergy'
    );
$$;

create or replace function public.dce_workflow_notification_route(
  p_table text,
  p_row jsonb
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_status text;
  v_stage text;
  v_roles text[] := array[]::text[];
  v_profiles uuid[] := array[]::uuid[];
  v_excluded uuid[] := array[]::uuid[];
  v_ref text := coalesce(nullif(p_row->>'ref', ''), nullif(p_row->>'id', ''), 'dossier');
  v_title text;
  v_body text;
  v_view text := 'attente';
  v_modification jsonb;
  v_visa jsonb;
  v_assignee uuid;
  v_pending text;
  v_origin text;
  v_load_count integer;
  v_load_fingerprint text;
begin
  if p_row is null then
    return null;
  end if;

  v_status := coalesce(p_row->>'statut', '');

  if p_table = 'commandes_clients' then
    if v_status = 'attente_commercial' then
      v_stage := 'commercial';
      v_roles := array['commercial'];
      v_body := 'Commande transmise au Commercial pour validation.';
      v_view := 'commandes_clients';
    elsif v_status = 'attente_comptable_seuil' then
      v_stage := 'comptabilite_seuil';
      v_roles := array['comptable', 'comptabilite', 'daf'];
      v_body := 'Commande à vérifier au regard du seuil de créance.';
      v_view := 'commandes_clients_seuil';
    elsif v_status = 'attente_controle_seuil' then
      v_stage := 'controle_seuil';
      v_roles := array['controle'];
      v_body := 'Dépassement du seuil de créance à valider.';
      v_view := 'seuils_a_valider';
    elsif v_status = 'attente_controle_interne_vente' then
      v_stage := 'controle_vente_legacy';
      v_roles := array['controle'];
      v_body := 'Ancien dossier de vente en attente du Contrôle Interne.';
      v_view := 'commandes_vente_a_valider';
    elsif v_status = 'attente_operations' or v_status = 'en_cours' then
      select count(*), coalesce(string_agg(coalesce(c->>'ref', ordinality::text), ',' order by ordinality), '')
        into v_load_count, v_load_fingerprint
      from jsonb_array_elements(coalesce(p_row->'citernes', '[]'::jsonb))
        with ordinality as x(c, ordinality)
      where nullif(c->>'quantite', '') is not null
        and coalesce(c->>'statut', 'en_attente') not in ('chargee', 'livree');
      v_load_count := coalesce(v_load_count, 0);
      v_load_fingerprint := md5(coalesce(v_load_fingerprint, ''));
      v_stage := 'operations:' || v_status || ':' || v_load_fingerprint;
      v_roles := array['operations', 'directeur_operations', 'transitaire'];
      v_body := case when v_load_count > 0
        then format('Commande à traiter par les Opérations — %s citerne(s) à charger.', v_load_count)
        else 'Commande transmise aux Opérations pour prise en charge.'
      end;
      v_view := 'attente';
    elsif v_status = 'attente_dg_final' then
      v_stage := 'direction_finale';
      v_roles := array['dg', 'dga'];
      v_body := 'Commande client en attente de validation finale.';
      v_view := 'commandes_a_valider';
    else
      return null;
    end if;
    v_title := format('Commande %s à traiter', v_ref);

  elsif p_table = 'demandes_achat' then
    if v_status = 'attente_achats' or v_status = 'consultation_fournisseurs' then
      v_stage := 'achats:' || v_status;
      v_roles := array['achats'];
      v_body := 'Demande d''achat à traiter par les Achats.';
      v_view := 'attente';
    elsif v_status = 'attente_dg' or v_status = 'attente_validation_dg_fournisseur' then
      v_stage := 'direction:' || v_status;
      v_roles := array['dg', 'dga'];
      v_body := case when v_status = 'attente_dg'
        then 'Demande d''achat en attente de confirmation.'
        else 'Fournisseur retenu en attente de validation finale.'
      end;
      v_view := case when v_status = 'attente_dg' then 'da_confirmer' else 'fournisseur_achat_a_valider' end;
    elsif v_status = 'attente_validation_fournisseur' then
      v_stage := 'controle_fournisseur';
      v_roles := array['controle'];
      v_body := 'Fournisseur proposé à valider par le Contrôle Interne.';
      v_view := 'fournisseur_achat_a_valider';
    elsif v_status = 'attente_comptable_pm' then
      v_stage := 'comptabilite_pm';
      v_roles := array['comptable', 'comptabilite', 'daf'];
      v_body := 'Expression Projets & Marchés à traiter par la Comptabilité.';
      v_view := 'eb_projets_marches';
    else
      return null;
    end if;
    v_title := format('Demande d’achat %s à traiter', v_ref);

  elsif p_table = 'autorisations_paiement' then
    if v_status = 'attente_comptable' then
      v_stage := 'comptabilite';
      v_roles := array['comptable', 'comptabilite', 'daf'];
      v_body := 'Autorisation de paiement à vérifier par la Comptabilité.';
      v_view := 'attente';
    elsif v_status = 'attente_controle_interne' then
      v_stage := 'controle';
      v_roles := array['controle'];
      v_body := 'Autorisation de paiement à vérifier par le Contrôle Interne.';
      v_view := 'ap_view';
    elsif v_status = 'attente_dg' then
      if coalesce(p_row->>'decision_autorisee', 'false') = 'true' then
        v_stage := 'direction_confirmation';
        v_excluded := array_remove(array[public.dce_workflow_safe_uuid(p_row->>'decision_autorisee_par_id')], null);
        v_body := 'Une seconde validation DG/DGA est requise pour le paiement.';
      else
        v_stage := 'direction_autorisation';
        v_body := 'Autorisation de paiement en attente de décision DG/DGA.';
      end if;
      v_roles := array['dg', 'dga'];
      v_view := 'ap_autoriser';
    elsif v_status = 'attente_achats_justificatif' then
      v_stage := 'achats_justificatif';
      v_roles := array['achats'];
      v_body := 'Justificatif de paiement à fournir par les Achats.';
      v_view := 'paiements_justificatif';
    elsif v_status = 'autorisee' then
      v_stage := 'comptabilite_paiement';
      v_roles := array['comptable', 'comptabilite', 'daf'];
      v_body := 'Paiement autorisé et prêt à être exécuté.';
      v_view := 'attente';
    else
      return null;
    end if;
    v_title := format('Paiement %s à traiter', v_ref);

  elsif p_table = 'decaissements' then
    if v_status = 'attente_comptable' then
      v_stage := 'comptabilite';
      v_roles := array['comptable', 'comptabilite', 'daf'];
      v_body := 'Décaissement à confirmer ou à corriger par la Comptabilité.';
      v_view := 'decaissement_a_confirmer';
    elsif v_status = 'attente_controle' then
      v_stage := 'controle';
      v_roles := array['controle'];
      v_body := 'Décaissement à vérifier par le Contrôle Interne.';
      v_view := 'decaissement_a_verifier';
    elsif v_status = 'attente_dg' then
      v_stage := 'direction';
      v_roles := array['dg', 'dga'];
      v_body := 'Décaissement vérifié, en attente de validation DG/DGA.';
      v_view := 'decaissement_a_valider';
    elsif v_status = 'attente_decaissement' then
      v_stage := 'comptabilite_execution';
      v_roles := array['comptable', 'comptabilite', 'daf'];
      v_body := 'Décaissement validé, prêt à être exécuté par la Comptabilité.';
      v_view := 'decaissement_a_executer';
    elsif v_status = 'attente_achats_justificatif' then
      v_stage := 'achats_justificatif';
      v_roles := array['achats'];
      v_body := 'Justificatif de décaissement à fournir par les Achats.';
      v_view := 'paiements_justificatif';
    else
      return null;
    end if;
    v_title := format('Décaissement %s à traiter', v_ref);

  elsif p_table = 'conges' then
    if v_status = 'attente_controle_interne' then
      v_stage := 'controle';
      v_roles := array['controle', 'rh'];
      v_body := 'Demande de congé à viser par le Contrôle Interne.';
      v_view := 'conges_a_valider';
    elsif v_status = 'attente_dg' then
      v_stage := 'direction';
      v_roles := array['dg', 'dga', 'rh'];
      v_body := 'Demande de congé en attente de décision DG/DGA.';
      v_view := 'conges_a_valider';
    else
      return null;
    end if;
    v_title := format('Congé %s à traiter', v_ref);

  elsif p_table = 'employes' then
    v_modification := p_row->'modification_en_attente';
    v_pending := v_modification->>'statut';
    if v_pending in ('attente_controle_interne', 'attente_dg') then
      if v_pending = 'attente_controle_interne' then
        v_stage := 'modification_controle';
        v_roles := array['controle'];
        v_body := 'Modification du dossier employé à vérifier.';
        v_view := 'employes_a_valider';
      else
        v_stage := 'modification_direction';
        v_roles := array['dg', 'dga'];
        v_body := 'Modification du dossier employé en attente de validation DG/DGA.';
        v_view := 'employes_a_valider';
      end if;
      v_title := format('Modification employé %s à traiter', v_ref);
    else
      v_status := coalesce(p_row->>'statut_validation_dg', '');
      if v_status = 'attente_controle_interne' then
        v_stage := 'controle';
        v_roles := array['controle'];
        v_body := 'Dossier employé à vérifier par le Contrôle Interne.';
        v_view := 'employes_a_valider';
      elsif v_status = 'attente_dg' then
        v_stage := 'direction';
        v_roles := array['dg', 'dga'];
        v_body := 'Dossier employé en attente de validation DG/DGA.';
        v_view := 'employes_a_valider';
      else
        return null;
      end if;
      v_title := format('Dossier employé %s à traiter', v_ref);
    end if;

  elsif p_table = 'contrats_travail' then
    if v_status = 'attente_controle_interne' then
      v_stage := 'controle';
      v_roles := array['controle'];
      v_body := 'Contrat de travail à vérifier par le Contrôle Interne.';
      v_view := 'contrats_travail_a_valider';
    elsif v_status = 'attente_dg' then
      v_stage := 'direction';
      v_roles := array['dg', 'dga'];
      v_body := 'Contrat de travail en attente de validation DG/DGA.';
      v_view := 'contrats_travail_a_valider';
    else
      return null;
    end if;
    v_title := format('Contrat de travail %s à traiter', v_ref);

  elsif p_table = 'contrats' then
    if v_status = 'attente_controle' then
      v_stage := 'controle';
      v_roles := array['controle'];
      v_body := 'Contrat à vérifier par le Contrôle Interne.';
      v_view := 'contrats_a_valider';
    elsif v_status = 'attente_signature_dg' then
      v_stage := 'direction_signature';
      v_roles := array['dg', 'dga'];
      v_body := 'Contrat validé par le Contrôle Interne, en attente de signature.';
      v_view := 'contrats_signature';
    else
      return null;
    end if;
    v_title := format('Contrat %s à traiter', v_ref);

  elsif p_table = 'gapd_dossiers' then
    if p_row->>'lettre_statut' = 'attente_signature_dg' then
      v_stage := 'direction_signature';
      v_roles := array['dg', 'dga'];
      v_body := 'Lettre GAPD en attente de signature DG/DGA.';
      v_view := 'gapd_signature';
    elsif p_row->>'lettre_statut' = 'signee' and p_row->>'controle_statut' = 'attente' then
      v_stage := 'controle';
      v_roles := array['controle'];
      v_body := 'Lettre GAPD signée, validation du Contrôle Interne requise.';
      v_view := 'controle_gapd';
    else
      return null;
    end if;
    v_title := format('Dossier GAPD %s à traiter', v_ref);

  elsif p_table = 'demandes_impression' then
    if v_status <> 'en_attente' then
      return null;
    end if;
    v_stage := 'secretariat_general';
    v_roles := array['secretariat_general'];
    v_title := format('Impression %s à traiter', v_ref);
    v_body := 'Demande d''impression en attente du Secrétariat général.';
    v_view := 'sg_impressions';

  elsif p_table = 'rapprochements_bancaires' then
    if v_status <> 'attente_controle' then
      return null;
    end if;
    v_stage := 'controle';
    v_roles := array['controle'];
    v_title := format('Rapprochement %s à traiter', v_ref);
    v_body := 'Rapprochement bancaire en attente de validation du Contrôle Interne.';
    v_view := 'rapprochements_a_valider';

  elsif p_table = 'fournisseurs_transport' then
    if v_status = 'attente_controle' then
      v_stage := 'controle';
      v_roles := array['controle'];
      v_body := 'Transporteur à vérifier par le Contrôle Interne.';
      v_view := 'fournisseurs_a_valider';
    elsif v_status = 'attente_comptable' then
      v_stage := 'comptabilite';
      v_roles := array['comptable', 'comptabilite', 'daf'];
      v_body := 'Transporteur validé par le Contrôle, à enregistrer en Comptabilité.';
      v_view := 'fournisseurs_a_valider';
    else
      return null;
    end if;
    v_title := format('Transporteur %s à traiter', v_ref);

  elsif p_table = 'intentions_commande' then
    if v_status = 'attente_dg' then
      v_stage := 'direction';
      v_roles := array['dg', 'dga'];
      v_body := 'Intention de commande en attente de validation DG/DGA.';
      v_view := 'intentions_a_valider';
    elsif v_status = 'validee' or v_status = 'validee_sonap' then
      v_stage := 'operations:' || v_status;
      v_roles := array['operations', 'directeur_operations', 'transitaire'];
      v_body := case when v_status = 'validee'
        then 'Intention validée, prête à être transmise à SONAP.'
        else 'Réponse SONAP enregistrée, réception à organiser.'
      end;
      v_view := 'intentions_a_valider';
    else
      return null;
    end if;
    v_title := format('Intention de commande %s à traiter', v_ref);

  elsif p_table = 'projets_extension' then
    v_assignee := public.dce_workflow_safe_uuid(p_row->>'assigne_a_id');
    if v_assignee is null then
      return null;
    end if;
    v_stage := 'responsable:' || v_assignee::text;
    v_profiles := array[v_assignee];
    v_title := format('Projet %s vous est affecté', v_ref);
    v_body := coalesce(nullif(p_row->>'nom', ''), 'Projet attribué à votre responsabilité.');
    v_view := 'pm_projets';

  elsif p_table in ('cheques_fournisseurs', 'ordres_virement', 'dce_caisse_appro', 'dce_caisse_sortie') then
    v_visa := coalesce(p_row->'visa', '{}'::jsonb);
    if p_table in ('cheques_fournisseurs', 'ordres_virement') and not (p_row ? 'visa') then
      select coalesce((pg.valeur::jsonb)->v_ref, '{}'::jsonb)
        into v_visa
      from public.parametres_groupe pg
      where pg.cle = 'dce_visas_sorties'
      limit 1;
      v_visa := coalesce(v_visa, '{}'::jsonb);
    end if;

    if p_table = 'dce_caisse_appro' and v_status = 'accordee' then
      v_stage := 'reception';
      v_roles := array['comptable', 'comptabilite', 'daf'];
      v_body := 'Approvisionnement accordé, réception réelle à confirmer.';
      v_view := 'appros_caisse';
    elsif p_table = 'dce_caisse_appro' and v_status = 'recue' then
      return null;
    elsif p_table = 'dce_caisse_sortie' and v_status = 'executee' then
      return null;
    elsif p_table = 'dce_caisse_appro'
      and v_status = 'attente_direction'
      and v_visa->'dg' is not null
      and v_visa->'dg' <> 'null'::jsonb then
      return null;
    elsif p_table = 'dce_caisse_appro' and v_status not in ('attente_direction', 'refusee') then
      return null;
    elsif p_table = 'dce_caisse_sortie' and v_status not in ('demandee', 'refusee') then
      return null;
    elsif p_table in ('cheques_fournisseurs', 'ordres_virement') and v_status <> 'en_cours' then
      return null;
    elsif v_visa ? 'refus' and v_visa->'refus' <> 'null'::jsonb then
      v_stage := 'retour_comptabilite';
      v_roles := array['comptable', 'comptabilite', 'daf'];
      v_body := 'Sortie refusée, correction ou resoumission requise.';
      v_view := case when p_table = 'dce_caisse_appro' then 'appros_caisse' else 'sorties_a_verifier' end;
    elsif v_visa->'controle' is null or v_visa->'controle' = 'null'::jsonb then
      v_stage := 'controle';
      v_roles := array['controle'];
      v_body := 'Sortie d''argent en attente du visa Contrôle Interne.';
      v_view := case when p_table = 'dce_caisse_appro' then 'appros_caisse' else 'sorties_a_verifier' end;
    elsif v_visa->'dg' is null or v_visa->'dg' = 'null'::jsonb then
      v_stage := 'direction';
      v_roles := array['dg', 'dga'];
      v_body := 'Sortie vérifiée, en attente de validation DG/DGA.';
      v_view := case when p_table = 'dce_caisse_appro' then 'appros_caisse' else 'sorties_a_valider' end;
    else
      v_stage := 'execution_comptabilite';
      v_roles := array['comptable', 'comptabilite', 'daf'];
      v_body := 'Sortie validée, prête à être exécutée par la Comptabilité.';
      v_view := case when p_table = 'dce_caisse_appro' then 'appros_caisse' else 'sorties_a_valider' end;
    end if;
    v_title := case
      when p_table = 'dce_caisse_appro' then format('Approvisionnement %s à traiter', v_ref)
      when p_table = 'dce_caisse_sortie' then format('Sortie de caisse %s à traiter', v_ref)
      when p_table = 'cheques_fournisseurs' then format('Chèque fournisseur %s à traiter', v_ref)
      else format('Ordre de virement %s à traiter', v_ref)
    end;

  elsif p_table = 'dce_international_vendor' or p_table = 'dce_international_price' then
    if v_status <> 'attente_controle' then
      return null;
    end if;
    v_stage := 'controle';
    v_roles := array['controle'];
    v_title := case when p_table = 'dce_international_vendor'
      then format('Fournisseur international %s à vérifier', v_ref)
      else format('Recherche de prix %s à vérifier', v_ref)
    end;
    v_body := case when p_table = 'dce_international_vendor'
      then 'Dossier fournisseur international en attente du Contrôle Interne.'
      else 'Recherche de prix en attente du Contrôle Interne.'
    end;
    v_view := case when p_table = 'dce_international_vendor' then 'intl_fournisseurs' else 'intl_prix' end;

  elsif p_table = 'dce_pending_config' or p_table = 'dce_pending_finance' then
    v_pending := p_row->>'statut';
    v_origin := p_row->>'proposeParRole';
    if v_pending = 'attente_controle' then
      v_stage := 'controle:' || coalesce(p_row->>'proposeParId', '');
      v_roles := array['controle'];
      v_body := 'Proposition de configuration en attente du Contrôle Interne.';
      v_view := case when p_table = 'dce_pending_config' then 'parametres' else 'tresorerie' end;
    elsif v_pending = 'attente_direction' and v_origin in ('dg', 'dga') then
      v_stage := 'direction:' || v_origin || ':' || coalesce(p_row->>'proposeLe', '');
      v_roles := case when v_origin = 'dg' then array['dga'] else array['dg'] end;
      v_body := 'Proposition en attente de la décision de l’autre membre de la Direction.';
      v_view := case when p_table = 'dce_pending_config' then 'parametres' else 'tresorerie' end;
    elsif v_pending = 'attente_dg_dga' then
      v_roles := array[]::text[];
      if p_row->'visaDg' is null or p_row->'visaDg' = 'null'::jsonb then
        v_roles := array_append(v_roles, 'dg');
      end if;
      if p_row->'visaDga' is null or p_row->'visaDga' = 'null'::jsonb then
        v_roles := array_append(v_roles, 'dga');
      end if;
      if cardinality(v_roles) = 0 then
        return null;
      end if;
      v_stage := 'direction_double:' || coalesce(p_row->>'proposeParId', '') || ':' ||
        coalesce(p_row->>'proposeLe', '') || ':' || array_to_string(v_roles, ',');
      v_body := case when cardinality(v_roles) = 2
        then 'Proposition en attente des validations DG et DGA.'
        else 'Une validation DG/DGA supplémentaire est requise.'
      end;
      v_view := case when p_table = 'dce_pending_config' then 'parametres' else 'tresorerie' end;
    else
      return null;
    end if;
    v_title := case when p_table = 'dce_pending_config'
      then 'Configuration en attente de validation'
      else 'Paramètres financiers en attente de validation'
    end;

  elsif p_table = 'deletion_requests' then
    if coalesce(p_row->>'status', '') <> 'pending' then
      return null;
    end if;
    v_stage := 'direction';
    v_roles := array['dg', 'dga'];
    v_title := format('Suppression %s à approuver', coalesce(nullif(p_row->>'target_ref', ''), v_ref));
    v_body := 'Demande de suppression en attente d’approbation par la Direction.';
    v_view := 'deletion_requests';

  else
    return null;
  end if;

  return jsonb_build_object(
    'stage', v_stage,
    'roles', to_jsonb(v_roles),
    'profile_ids', to_jsonb(v_profiles),
    'excluded_profile_ids', to_jsonb(v_excluded),
    'title', v_title,
    'body', v_body,
    'view', v_view
  );
end;
$$;

create or replace function public.dce_close_workflow_notifications(
  p_source_table text,
  p_source_key text,
  p_source_id uuid
)
returns void
language sql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  update public.notifications n
  set status = 'traitee',
      processed_at = now()
  where n.scope = 'dcenergy'
    and n.type = 'workflow'
    and n.status = 'active'
    and n.source_table = p_source_table
    and (
      (p_source_id is not null and n.source_id = p_source_id)
      or (
        p_source_id is null
        and left(n.dedupe_key, length('workflow:' || p_source_table || ':' || p_source_key || ':'))
          = 'workflow:' || p_source_table || ':' || p_source_key || ':'
      )
    );
$$;

create or replace function public.dce_emit_workflow_notification(
  p_source_table text,
  p_source_key text,
  p_source_id uuid,
  p_from_stage text,
  p_route jsonb
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_transfer bigint;
  v_dedupe_key text;
  v_roles text[] := array(
    select x.value
    from jsonb_array_elements_text(coalesce(p_route->'roles', '[]'::jsonb)) as x(value)
  );
  v_profile_ids uuid[] := array(
    select x.value::uuid
    from jsonb_array_elements_text(coalesce(p_route->'profile_ids', '[]'::jsonb)) as x(value)
  );
  v_excluded_ids uuid[] := array(
    select x.value::uuid
    from jsonb_array_elements_text(coalesce(p_route->'excluded_profile_ids', '[]'::jsonb)) as x(value)
  );
begin
  if p_route is null or nullif(p_route->>'stage', '') is null
     or (coalesce(cardinality(v_roles), 0) = 0 and coalesce(cardinality(v_profile_ids), 0) = 0) then
    return;
  end if;

  insert into public.dce_workflow_notification_counters (source_table, source_key, last_transfer)
  values (p_source_table, p_source_key, 1)
  on conflict (source_table, source_key)
  do update set last_transfer = public.dce_workflow_notification_counters.last_transfer + 1
  returning last_transfer into v_transfer;

  v_dedupe_key := format(
    'workflow:%s:%s:%s:%s',
    p_source_table, p_source_key, v_transfer, p_route->>'stage'
  );

  insert into public.dce_workflow_notification_events (
    dedupe_key, source_table, source_key, source_id, from_stage, to_stage,
    recipient_roles, recipient_profile_ids, excluded_profile_ids
  )
  values (
    v_dedupe_key, p_source_table, p_source_key, p_source_id, p_from_stage, p_route->>'stage',
    v_roles, v_profile_ids, v_excluded_ids
  );

  insert into public.notifications (
    profile_id, scope, type, title, body, view, source_table, source_id, dedupe_key, status
  )
  select
    p.id,
    'dcenergy',
    'workflow',
    coalesce(nullif(p_route->>'title', ''), 'Dossier à traiter'),
    coalesce(nullif(p_route->>'body', ''), 'Un dossier attend votre action.'),
    coalesce(nullif(p_route->>'view', ''), 'attente'),
    p_source_table,
    p_source_id,
    v_dedupe_key,
    'active'
  from public.profiles p
  where p.actif is true
    and p.scope = 'dcenergy'
    and (
      p.role = any(v_roles)
      or p.id = any(v_profile_ids)
    )
    and not (p.id = any(v_excluded_ids))
  on conflict (profile_id, dedupe_key) do nothing;
end;
$$;

create or replace function public.dce_process_workflow_route_change(
  p_source_table text,
  p_source_key text,
  p_source_id uuid,
  p_old_row jsonb,
  p_new_row jsonb,
  p_route_table text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_old_route jsonb;
  v_new_route jsonb;
  v_old_identity jsonb;
  v_new_identity jsonb;
begin
  if p_old_row is not null then
    v_old_route := public.dce_workflow_notification_route(coalesce(p_route_table, p_source_table), p_old_row);
  end if;
  if p_new_row is not null then
    v_new_route := public.dce_workflow_notification_route(coalesce(p_route_table, p_source_table), p_new_row);
  end if;

  v_old_identity := case when v_old_route is null then null else jsonb_build_object(
    'stage', v_old_route->'stage',
    'roles', v_old_route->'roles',
    'profile_ids', v_old_route->'profile_ids'
  ) end;
  v_new_identity := case when v_new_route is null then null else jsonb_build_object(
    'stage', v_new_route->'stage',
    'roles', v_new_route->'roles',
    'profile_ids', v_new_route->'profile_ids'
  ) end;

  if v_old_identity is not distinct from v_new_identity then
    return;
  end if;

  if v_old_route is not null then
    perform public.dce_close_workflow_notifications(p_source_table, p_source_key, p_source_id);
  end if;

  if v_new_route is not null then
    perform public.dce_emit_workflow_notification(
      p_source_table, p_source_key, p_source_id,
      v_old_route->>'stage', v_new_route
    );
  end if;
end;
$$;

create or replace function public.dce_workflow_notification_trigger()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_source_key text;
  v_old_key text;
  v_new_key text;
  v_source_id uuid;
  v_old_id uuid;
  v_new_id uuid;
begin
  if tg_op <> 'INSERT' then
    v_old := to_jsonb(old);
    v_old_key := coalesce(nullif(v_old->>'id', ''), nullif(v_old->>'ref', ''));
    v_old_id := public.dce_workflow_safe_uuid(v_old->>'id');
  end if;
  if tg_op <> 'DELETE' then
    v_new := to_jsonb(new);
    v_new_key := coalesce(nullif(v_new->>'id', ''), nullif(v_new->>'ref', ''));
    v_new_id := public.dce_workflow_safe_uuid(v_new->>'id');
  end if;

  if not public.dce_workflow_row_in_scope(v_old)
     and not public.dce_workflow_row_in_scope(v_new) then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if v_old_key is not null then
      perform public.dce_close_workflow_notifications(tg_table_name, v_old_key, v_old_id);
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    v_source_key := v_new_key;
    v_source_id := v_new_id;
    if v_source_key is not null then
      perform public.dce_process_workflow_route_change(
        tg_table_name, v_source_key, v_source_id, null, v_new, tg_table_name
      );
    end if;
    return new;
  end if;

  if public.dce_workflow_row_in_scope(v_old)
     and not public.dce_workflow_row_in_scope(v_new) then
    if v_old_key is not null then
      perform public.dce_close_workflow_notifications(tg_table_name, v_old_key, v_old_id);
    end if;
    return new;
  elsif not public.dce_workflow_row_in_scope(v_old)
     and public.dce_workflow_row_in_scope(v_new) then
    if v_new_key is not null then
      perform public.dce_process_workflow_route_change(
        tg_table_name, v_new_key, v_new_id, null, v_new, tg_table_name
      );
    end if;
    return new;
  end if;

  if v_old_key is distinct from v_new_key then
    if v_old_key is not null then
      perform public.dce_close_workflow_notifications(tg_table_name, v_old_key, v_old_id);
    end if;
    if v_new_key is not null then
      perform public.dce_process_workflow_route_change(
        tg_table_name, v_new_key, v_new_id, null, v_new, tg_table_name
      );
    end if;
  elsif v_new_key is not null then
    perform public.dce_process_workflow_route_change(
      tg_table_name, v_new_key, v_new_id, v_old, v_new, tg_table_name
    );
  end if;
  return new;
end;
$$;

create or replace function public.dce_setting_json(p_row jsonb)
returns jsonb
language sql
immutable
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(nullif(p_row->>'valeur', '')::jsonb, '{}'::jsonb);
$$;

create or replace function public.dce_process_virtual_cash_list(
  p_kind text,
  p_old_list jsonb,
  p_new_list jsonb,
  p_old_visas jsonb,
  p_new_visas jsonb
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_ref text;
  v_old_item jsonb;
  v_new_item jsonb;
  v_old_row jsonb;
  v_new_row jsonb;
  v_prefix text := case when p_kind = 'appro' then 'cash:appro:' else 'cash:sortie:' end;
  v_route_table text := case when p_kind = 'appro' then 'dce_caisse_appro' else 'dce_caisse_sortie' end;
begin
  for v_ref in
    select distinct x.value->>'ref'
    from jsonb_array_elements(coalesce(p_old_list, '[]'::jsonb) || coalesce(p_new_list, '[]'::jsonb)) as x(value)
    where nullif(x.value->>'ref', '') is not null
  loop
    select x.value into v_old_item
    from jsonb_array_elements(coalesce(p_old_list, '[]'::jsonb)) as x(value)
    where x.value->>'ref' = v_ref
    limit 1;

    select x.value into v_new_item
    from jsonb_array_elements(coalesce(p_new_list, '[]'::jsonb)) as x(value)
    where x.value->>'ref' = v_ref
    limit 1;

    v_old_row := case when v_old_item is null then null else
      v_old_item || jsonb_build_object('visa', coalesce(p_old_visas->v_ref, '{}'::jsonb))
    end;
    v_new_row := case when v_new_item is null then null else
      v_new_item || jsonb_build_object('visa', coalesce(p_new_visas->v_ref, '{}'::jsonb))
    end;

    perform public.dce_process_workflow_route_change(
      'parametres_groupe', v_prefix || v_ref, null, v_old_row, v_new_row, v_route_table
    );
    v_old_item := null;
    v_new_item := null;
  end loop;
end;
$$;

create or replace function public.dce_process_virtual_international_list(
  p_kind text,
  p_old_list jsonb,
  p_new_list jsonb
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_identity text;
  v_old_item jsonb;
  v_new_item jsonb;
  v_pseudo_table text := case when p_kind = 'fournisseurs' then 'dce_international_vendor' else 'dce_international_price' end;
begin
  for v_identity in
    select distinct coalesce(x.value->>'id', x.value->>'ref', x.value->>'nom')
    from jsonb_array_elements(coalesce(p_old_list, '[]'::jsonb) || coalesce(p_new_list, '[]'::jsonb)) as x(value)
    where nullif(coalesce(x.value->>'id', x.value->>'ref', x.value->>'nom'), '') is not null
  loop
    select x.value into v_old_item
    from jsonb_array_elements(coalesce(p_old_list, '[]'::jsonb)) as x(value)
    where coalesce(x.value->>'id', x.value->>'ref', x.value->>'nom') = v_identity
    limit 1;

    select x.value into v_new_item
    from jsonb_array_elements(coalesce(p_new_list, '[]'::jsonb)) as x(value)
    where coalesce(x.value->>'id', x.value->>'ref', x.value->>'nom') = v_identity
    limit 1;

    perform public.dce_process_workflow_route_change(
      'parametres_groupe',
      'achats_internationaux:' || p_kind || ':' || v_identity,
      null,
      v_old_item,
      v_new_item,
      v_pseudo_table
    );
    v_old_item := null;
    v_new_item := null;
  end loop;
end;
$$;

create or replace function public.dce_process_bank_visa_changes(
  p_old_visas jsonb,
  p_new_visas jsonb
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_ref text;
  v_table text;
  v_record record;
  v_old_row jsonb;
  v_new_row jsonb;
begin
  for v_ref in
    select k from jsonb_object_keys(coalesce(p_old_visas, '{}'::jsonb)) as x(k)
    union
    select k from jsonb_object_keys(coalesce(p_new_visas, '{}'::jsonb)) as x(k)
  loop
    foreach v_table in array array['cheques_fournisseurs', 'ordres_virement'] loop
      if to_regclass(format('public.%I', v_table)) is null then
        continue;
      end if;
      for v_record in execute format(
        $query$select to_jsonb(t) as row_data, t.id
          from public.%I t
          where t.ref = $1
            and t.statut = $2
            and coalesce(nullif(t.filiale, ''), 'DC Energy') = 'DC Energy'$query$,
        v_table
      ) using v_ref, 'en_cours'
      loop
        v_old_row := v_record.row_data || jsonb_build_object('visa', coalesce(p_old_visas->v_ref, '{}'::jsonb));
        v_new_row := v_record.row_data || jsonb_build_object('visa', coalesce(p_new_visas->v_ref, '{}'::jsonb));
        perform public.dce_process_workflow_route_change(
          v_table, v_record.id::text, public.dce_workflow_safe_uuid(v_record.id::text),
          v_old_row, v_new_row, v_table
        );
      end loop;
    end loop;
  end loop;
end;
$$;

create or replace function public.dce_process_pending_setting(
  p_setting_key text,
  p_old_value jsonb,
  p_new_value jsonb
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_table text := case when p_setting_key = 'dce_app_config_pending'
    then 'dce_pending_config' else 'dce_pending_finance' end;
begin
  perform public.dce_process_workflow_route_change(
    'parametres_groupe',
    'pending:' || p_setting_key,
    null,
    p_old_value,
    p_new_value,
    v_table
  );
end;
$$;

create or replace function public.dce_workflow_parameter_trigger()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_key text := coalesce(new.cle, old.cle);
  v_old_value jsonb := '{}'::jsonb;
  v_new_value jsonb := '{}'::jsonb;
  v_old_cash jsonb := '{}'::jsonb;
  v_new_cash jsonb := '{}'::jsonb;
  v_old_visas jsonb := '{}'::jsonb;
  v_new_visas jsonb := '{}'::jsonb;
  v_setting jsonb;
begin
  if v_key not in (
    'dce_caisse',
    'dce_visas_sorties',
    'dce_achats_internationaux',
    'dce_app_config_pending',
    'dce_parametres_financiers_pending'
  ) then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op <> 'INSERT' then
    v_old_value := public.dce_setting_json(to_jsonb(old));
  end if;
  if tg_op <> 'DELETE' then
    v_new_value := public.dce_setting_json(to_jsonb(new));
  end if;

  if v_key in ('dce_caisse', 'dce_visas_sorties') then
    if v_key = 'dce_caisse' then
      v_old_cash := v_old_value;
      v_new_cash := v_new_value;
      select coalesce(valeur::jsonb, '{}'::jsonb) into v_setting
      from public.parametres_groupe where cle = 'dce_visas_sorties' limit 1;
      v_old_visas := coalesce(v_setting, '{}'::jsonb);
      v_new_visas := v_old_visas;
    else
      select coalesce(valeur::jsonb, '{}'::jsonb) into v_setting
      from public.parametres_groupe where cle = 'dce_caisse' limit 1;
      v_old_cash := coalesce(v_setting, '{}'::jsonb);
      v_new_cash := v_old_cash;
      v_old_visas := v_old_value;
      v_new_visas := v_new_value;
    end if;

    perform public.dce_process_virtual_cash_list(
      'appro',
      coalesce(v_old_cash->'appros', '[]'::jsonb),
      coalesce(v_new_cash->'appros', '[]'::jsonb),
      v_old_visas,
      v_new_visas
    );
    perform public.dce_process_virtual_cash_list(
      'sortie',
      coalesce(v_old_cash->'sorties', '[]'::jsonb),
      coalesce(v_new_cash->'sorties', '[]'::jsonb),
      v_old_visas,
      v_new_visas
    );

    if v_key = 'dce_visas_sorties' then
      perform public.dce_process_bank_visa_changes(v_old_visas, v_new_visas);
    end if;
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  elsif v_key = 'dce_achats_internationaux' then
    perform public.dce_process_virtual_international_list(
      'fournisseurs',
      coalesce(v_old_value->'fournisseurs', '[]'::jsonb),
      coalesce(v_new_value->'fournisseurs', '[]'::jsonb)
    );
    perform public.dce_process_virtual_international_list(
      'recherches',
      coalesce(v_old_value->'recherches', '[]'::jsonb),
      coalesce(v_new_value->'recherches', '[]'::jsonb)
    );
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  else
    perform public.dce_process_pending_setting(v_key, v_old_value, v_new_value);
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
end;
$$;

create or replace function public.traiter_notification_persistante(p_notification_id text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_role text;
  v_notification public.notifications%rowtype;
  v_event public.dce_workflow_notification_events%rowtype;
  v_processed_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Session requise pour traiter une notification.'
      using errcode = '42501';
  end if;

  select p.role into v_role
  from public.profiles p
  where p.id = auth.uid()
    and p.actif is true
    and p.scope = 'dcenergy';

  if v_role is null then
    raise exception 'Profil DC Energy actif introuvable.'
      using errcode = '42501';
  end if;

  select n.* into v_notification
  from public.notifications n
  where n.id::text = p_notification_id
  for update;

  if not found
     or v_notification.scope is distinct from 'dcenergy'
     or v_notification.type is distinct from 'workflow'
     or coalesce(v_notification.dedupe_key, '') not like 'workflow:%' then
    raise exception 'Notification de workflow introuvable.'
      using errcode = '42501';
  end if;

  if v_role <> 'administrateur' then
    if v_notification.profile_id is distinct from auth.uid() then
      raise exception 'Seul le profil destinataire peut traiter cette notification.'
        using errcode = '42501';
    end if;

    select e.* into v_event
    from public.dce_workflow_notification_events e
    where e.dedupe_key = v_notification.dedupe_key;

    if not found then
      raise exception 'Événement de transfert associé introuvable.'
        using errcode = '42501';
    end if;

    if not (
      v_role = any(v_event.recipient_roles)
      or auth.uid() = any(v_event.recipient_profile_ids)
    ) then
      raise exception 'Cette notification ne relève pas de votre service.'
        using errcode = '42501';
    end if;
  end if;

  if v_notification.status = 'traitee' then
    return jsonb_build_object(
      'success', true,
      'status', v_notification.status,
      'processed_at', v_notification.processed_at
    );
  end if;

  if v_notification.status <> 'active' then
    raise exception 'Cette notification n''est pas active.'
      using errcode = '42501';
  end if;

  update public.notifications
  set status = 'traitee',
      processed_at = now()
  where id::text = p_notification_id
  returning processed_at into v_processed_at;

  return jsonb_build_object(
    'success', true,
    'status', 'traitee',
    'processed_at', v_processed_at
  );
end;
$$;

revoke all on function public.dce_workflow_safe_uuid(text) from public, anon, authenticated;
revoke all on function public.dce_workflow_row_in_scope(jsonb) from public, anon, authenticated;
revoke all on function public.dce_workflow_notification_route(text, jsonb) from public, anon, authenticated;
revoke all on function public.dce_close_workflow_notifications(text, text, uuid) from public, anon, authenticated;
revoke all on function public.dce_emit_workflow_notification(text, text, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.dce_process_workflow_route_change(text, text, uuid, jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function public.dce_workflow_notification_trigger() from public, anon, authenticated;
revoke all on function public.dce_setting_json(jsonb) from public, anon, authenticated;
revoke all on function public.dce_process_virtual_cash_list(text, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.dce_process_virtual_international_list(text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.dce_process_bank_visa_changes(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.dce_process_pending_setting(text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.dce_workflow_parameter_trigger() from public, anon, authenticated;
revoke all on function public.traiter_notification_persistante(text) from public, anon;
grant execute on function public.traiter_notification_persistante(text) to authenticated;

alter table public.notifications enable row level security;

drop policy if exists notifications_dcenergy_select_guard on public.notifications;
create policy notifications_dcenergy_select_guard
  on public.notifications as restrictive for select to authenticated
  using (
    scope <> 'dcenergy'
    or exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and p.scope = 'dcenergy'
        and (notifications.profile_id = auth.uid() or p.role = 'administrateur')
    )
  );

drop policy if exists notifications_dcenergy_select on public.notifications;
create policy notifications_dcenergy_select
  on public.notifications for select to authenticated
  using (
    scope = 'dcenergy'
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and p.scope = 'dcenergy'
        and (notifications.profile_id = auth.uid() or p.role = 'administrateur')
    )
  );

drop policy if exists notifications_dcenergy_update_guard on public.notifications;
create policy notifications_dcenergy_update_guard
  on public.notifications as restrictive for update to authenticated
  using (
    scope <> 'dcenergy'
    or exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and p.scope = 'dcenergy'
        and (notifications.profile_id = auth.uid() or p.role = 'administrateur')
    )
  )
  with check (
    scope <> 'dcenergy'
    or exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and p.scope = 'dcenergy'
        and (notifications.profile_id = auth.uid() or p.role = 'administrateur')
    )
  );

drop policy if exists notifications_dcenergy_read_update on public.notifications;
create policy notifications_dcenergy_read_update
  on public.notifications for update to authenticated
  using (
    scope = 'dcenergy'
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and p.scope = 'dcenergy'
        and (notifications.profile_id = auth.uid() or p.role = 'administrateur')
    )
  )
  with check (
    scope = 'dcenergy'
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and p.scope = 'dcenergy'
        and (notifications.profile_id = auth.uid() or p.role = 'administrateur')
    )
  );

drop policy if exists notifications_workflow_insert_guard on public.notifications;
create policy notifications_workflow_insert_guard
  on public.notifications as restrictive for insert to authenticated
  with check (coalesce(type, '') <> 'workflow');

drop policy if exists notifications_workflow_delete_guard on public.notifications;
create policy notifications_workflow_delete_guard
  on public.notifications as restrictive for delete to authenticated
  using (coalesce(type, '') <> 'workflow');

revoke update on public.notifications from public, anon, authenticated;
grant update (read_at) on public.notifications to authenticated;

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'commandes_clients',
    'demandes_achat',
    'autorisations_paiement',
    'decaissements',
    'conges',
    'employes',
    'contrats_travail',
    'contrats',
    'gapd_dossiers',
    'demandes_impression',
    'rapprochements_bancaires',
    'fournisseurs_transport',
    'intentions_commande',
    'cheques_fournisseurs',
    'ordres_virement',
    'projets_extension',
    'deletion_requests'
  ] loop
    if to_regclass(format('public.%I', v_table)) is not null then
      execute format('drop trigger if exists dce_workflow_notification on public.%I', v_table);
      execute format(
        'create trigger dce_workflow_notification after insert or update or delete on public.%I for each row execute function public.dce_workflow_notification_trigger()',
        v_table
      );
    end if;
  end loop;
end;
$$;

drop trigger if exists dce_workflow_parameter_notification on public.parametres_groupe;
create trigger dce_workflow_parameter_notification
after insert or update or delete on public.parametres_groupe
for each row execute function public.dce_workflow_parameter_trigger();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'notifications'
     ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;

commit;
