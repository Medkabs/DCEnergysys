-- Admin-only wipe of operational / test data.
-- Preserves: auth.users, profiles, employes, parametres_rh, dce_app_config.
-- Everything else entered by roles during usage can be cleared after the test phase.

create or replace function public.admin_reset_donnees_operationnelles()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := public.current_app_role();
  v_table text;
  v_count bigint;
  v_details jsonb := '{}'::jsonb;
  v_kept_keys text[] := array[
    'dce_app_config'
  ];
  v_tables text[] := array[
    -- Achats / paiements / décaissements
    'demandes_achat',
    'autorisations_paiement',
    'decaissements',
    'decaissements_supprimes',
    'deletion_requests',
    'domaines_achats_personnalises',
    'categories_decaissement_personnalisees',
    -- Commercial / clients / créances
    'opportunites',
    'creances',
    'clients',
    'commandes_clients',
    'contrats',
    -- Fournisseurs
    'fournisseurs',
    'fournisseurs_autres',
    'fournisseurs_transport',
    -- Finance / GAPD / factures
    'gapd_dossiers',
    'charges_financieres',
    'factures_transport',
    'tarifs_transport',
    'forfaits_categories',
    'factures_sonap',
    'decades_douanes',
    'cheques_fournisseurs',
    'ordres_virement',
    'cheques_clients',
    'rapprochements_bancaires',
    'sage_rapprochement_lignes',
    -- Stock / opérations / transit
    'mouvements_stock',
    'intentions_commande',
    'rapprochements_stock_physique',
    -- Projets & marchés
    'marches',
    'projets_extension',
    'procedures_ao',
    'dossiers_ao',
    'documents_administratifs',
    -- SG
    'archives',
    'courrier',
    'proces_verbaux',
    'demandes_impression',
    'notes_service',
    -- RH opérationnel (dossiers employés / comptes conservés)
    'contrats_travail',
    'conges',
    'pointages',
    'performances',
    'bulletins_paie',
    'employe_documents',
    'candidats',
    'onboarding_checklists',
    'suivi_employe',
    -- Contrôle
    'anomalies',
    'risques',
    'workflow_approvals',
    -- Journaux / demandes MDP (comptes inchangés)
    'journal_validations',
    'suppressions_demandes',
    'caisse_comptages',
    'password_reset_requests',
    'appel_logs',
    'audit_log'
  ];
begin
  if v_role is distinct from 'administrateur' then
    raise exception 'Seul l''administrateur peut réinitialiser les données opérationnelles.'
      using errcode = '42501';
  end if;

  foreach v_table in array v_tables loop
    begin
      execute format('delete from public.%I', v_table);
      get diagnostics v_count = row_count;
      v_details := v_details || jsonb_build_object(v_table, v_count);
    exception
      when undefined_table then
        v_details := v_details || jsonb_build_object(v_table, 'absente');
      when others then
        v_details := v_details || jsonb_build_object(v_table, sqlerrm);
    end;
  end loop;

  -- Stock DC Energy → zéro (ligne conservée)
  begin
    update public.stock_carburant
      set gasoil = 0, essence = 0
      where ref = 'DC Energy';
    get diagnostics v_count = row_count;
    v_details := v_details || jsonb_build_object('stock_carburant_reset', v_count);
  exception
    when undefined_table then
      v_details := v_details || jsonb_build_object('stock_carburant_reset', 'absente');
    when others then
      v_details := v_details || jsonb_build_object('stock_carburant_reset', sqlerrm);
  end;

  -- Paramètres opérationnels (caisse, restes, marketing, intl, CI, ordres…) — garder dce_app_config
  begin
    delete from public.parametres_groupe
      where cle like 'dce\_%' escape '\'
        and cle <> all (v_kept_keys);
    get diagnostics v_count = row_count;
    v_details := v_details || jsonb_build_object('parametres_groupe_dce', v_count);
  exception
    when others then
      v_details := v_details || jsonb_build_object('parametres_groupe_dce', sqlerrm);
  end;

  -- Trace minimale après purge (audit_log vient d'être vidé)
  begin
    insert into public.audit_log(table_name, row_ref, action, modifie_par_nom, modifie_le, filiale, changements)
    values (
      'admin_reset',
      'donnees_operationnelles',
      'RESET',
      coalesce(public.app_nom_courant(), 'administrateur'),
      now(),
      'DC Energy',
      jsonb_build_object('details', v_details)
    );
  exception
    when others then
      null;
  end;

  return jsonb_build_object(
    'ok', true,
    'preserve', jsonb_build_array('profiles', 'employes', 'parametres_rh', 'dce_app_config'),
    'details', v_details
  );
end;
$$;

revoke all on function public.admin_reset_donnees_operationnelles() from public;
grant execute on function public.admin_reset_donnees_operationnelles() to authenticated;

comment on function public.admin_reset_donnees_operationnelles() is
  'Purge les données métier / test DC Energy. Conserve les comptes (profiles), les dossiers employés et dce_app_config.';
