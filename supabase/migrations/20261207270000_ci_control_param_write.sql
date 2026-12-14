-- Contrôle Interne (et DG/DGA agissant pour ce rôle) doit pouvoir persister
-- la file CI : assignations, meta, investigations, échantillons, etc.
-- (clé dce_ci_control tombait dans le catch-all dg/dga — OK pour DG,
--  mais le rôle controle était bloqué ; on explicite aussi les pending).

create or replace function public.peut_ecrire_parametre(p_cle text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_cle in ('dce_historique_validations', 'dce_demandes_supprimees') then false
    when public.current_app_role() = 'administrateur' then true
    when p_cle = 'dce_app_config' then public.current_app_role() in ('dg', 'dga', 'rh')
    when p_cle in ('dce_app_config_pending', 'dce_parametres_financiers_pending')
      then public.current_app_role() in ('controle', 'dg', 'dga')
    when p_cle = 'dce_ci_control'
      then public.current_app_role() in ('controle', 'dg', 'dga')
    when p_cle in ('dce_caisse', 'dce_restes_a_payer', 'dce_tresorerie_base', 'dce_ca_objectif_mensuel', 'dce_structure_prix_carburant')
      then public.current_app_role() in ('comptabilite', 'dg', 'dga')
    when p_cle = 'dce_achats_internationaux' then public.current_app_role() in ('achats', 'controle', 'projets_marches', 'dg', 'dga')
    when p_cle = 'dce_visas_sorties' then public.current_app_role() in ('controle', 'comptabilite', 'dg', 'dga')
    when p_cle = 'dce_clients_parametres' then public.current_app_role() in ('commercial', 'dg', 'dga')
    when p_cle = 'dce_ordres_dg' then public.current_app_role() <> ''
    when p_cle like 'dce\_%' then public.current_app_role() in ('dg', 'dga')
    else public.current_app_role() in ('comptabilite', 'dg', 'dga')
  end;
$$;
