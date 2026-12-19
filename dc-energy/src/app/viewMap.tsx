/* Menu id -> screen, per direction (original VIEW_MAP, DC Energy only). */
import type { ComponentType } from "react";
import { currentActingAs } from "@/store/session";
import * as shared from "@/modules/shared";
import * as achats from "@/modules/achats";
import * as comptable from "@/modules/comptable";
import * as finance from "@/modules/finance";
import * as dg from "@/modules/dg";
import * as ventes from "@/modules/ventes";
import * as operations from "@/modules/operations";
import * as commercial from "@/modules/commercial";
import * as projets from "@/modules/projets";
import * as sgrh from "@/modules/sgrh";
import * as manuel from "@/modules/manuel";
import * as boards from "@/modules/roleDashboards";
import * as ciIntl from "@/modules/controle/internationaux";
import * as ciHub from "@/modules/controle/ciHub";
import { ViewOrdresDG } from "./OrdresDG";
import * as sorties from "@/modules/comptable/sorties";

type ViewTable = Record<string, ComponentType<any>>;

const RecouvrementConsult = () => <comptable.ViewComptable_recouvrement consultation />;
const ApprosDecision = () => <manuel.ViewApprosCaisse decide />;
const AchatsLocaux = () => <achats.ViewAchats_filtreType type="local" />;
const AchatsInternationaux = () => <achats.ViewAchats_filtreType type="international" />;
const PaiementsExecutes = () => <comptable.ViewComptable_filtre statut="payee" />;
const ExpressionBesoinSansSuivi = () => <shared.ViewExpressionBesoin showTracking={false} />;

export const VIEW_MAP: Record<string, ViewTable> = {
  dg: {
    demande_decaissement: shared.ViewNouvelleDemandeDecaissement,
    suivi_demandes_decaissement: shared.ViewSuiviDemandesDecaissement,
    dashboard: dg.ViewDG_dashboard,
    attente: dg.ViewDG_dashboardActivite,
    da_confirmer: dg.ViewDG_daConfirmer,
    ap_autoriser: dg.ViewDG_apAutoriser,
    decaissement_a_valider: shared.ViewDG_decaissementsAValider,
    sorties_a_valider: sorties.ViewDG_sortiesAValider,
    fournisseur_achat_a_valider: achats.ViewDG_fournisseurAchatAValider,
    intentions_a_valider: operations.ViewDG_intentionsAValider,
    commandes_a_valider: ventes.ViewDG_commandesAValider,
    commandes_vue_ensemble: ventes.ViewDG_commandesVueEnsemble,
    profils_clients: commercial.ViewClientsProfils,
    fournisseurs: achats.ViewAchats_fournisseurs,
    nouvelle_commande_client: ventes.ViewCommercial_nouvelleCommande,
    intentions_commande: operations.ViewOperations_intentionsCommande,
    achats_admin: achats.ViewAchats_dashboard,
    expression_besoin: ExpressionBesoinSansSuivi,
    mes_expressions_besoin: shared.ViewMesExpressionsBesoin,
    suivi_expressions_besoin: shared.ViewAutresExpressionsBesoin,
    mon_rh: sgrh.ViewMonRH,
    decaissement: shared.ViewDecaissement,
    contrats_signature: commercial.ViewDG_contratsSignature,
    gapd_signature: finance.ViewDG_gapdSignature,
    rh_effectifs: sgrh.ViewEffectifs,
    rh_dossiers: sgrh.ViewRH_dossiers,
    rh_nouveau_dossier: sgrh.ViewRH_nouveauDossier,
    rh_fiche: sgrh.ViewFicheEmploye,
    rh_documents: sgrh.ViewRH_documents,
    rh_absences: sgrh.ViewRH_absences,
    rh_conges: sgrh.ViewRH_conges,
    employes_a_valider: sgrh.ViewDG_employesAValider,
    contrats_travail_a_valider: sgrh.ViewDG_contratsTravailAValider,
    conges_a_valider: sgrh.ViewDG_congesAValider,
    pm_vue_dg: dg.ViewDG_projetsMarches,
    pm_marches: projets.ViewProjetsMarches_marches,
    pm_projets: projets.ViewProjetsMarches_projets,
    pm_procedure_ao: projets.ViewProjetsMarches_procedureAO,
    pm_dossiers_ao: projets.ViewProjetsMarches_dossiersAO,
    pm_documents_admin: projets.ViewProjetsMarches_documentsAdmin,
    pm_contrats: projets.ViewProjetsMarches_contrats,
    pm_rentabilite: projets.ViewProjetsMarches_rentabilite,
    pm_financements: projets.ViewProjetsMarches_financements,
    transit_vue_dg: dg.ViewDG_transitaire,
    bons_a_charger: manuel.ViewBonsACharger,
    bons_charges: manuel.ViewBonsCharges,
    audit_export: shared.ViewAudit_export,
    reporting_financier: finance.ViewComptable_reportingFinancier,
    tresorerie: comptable.ViewComptable_tresorerie,
    procedure_achats: dg.ViewDG_procedureAchats,
    procedure_vente: dg.ViewDG_procedureVente,
    administration: dg.ViewAdministration_comptes,
    demandes_mdp: dg.ViewDemandesMotDePasse,
    reset_donnees: dg.ViewAdmin_resetDonnees,
    deletion_requests: dg.ViewDeletionRequests,
    parametres: dg.ViewSettings,
    demande_impression: sgrh.ViewDirection_demandeImpression,
    stock_temps_reel: manuel.ViewStockTempsReel,
    gestion_stock_consult: manuel.ViewGestionStockConsult,
    historique_validations: manuel.ViewHistoriqueValidations,
    da_supprimees: manuel.ViewDemandesSupprimees,
    appros_caisse: ApprosDecision,
    situation_caisse: manuel.ViewSituationCaisse,
  },
  achats: {
    demande_decaissement: shared.ViewNouvelleDemandeDecaissement,
    dashboard: boards.ViewAchatsBoard,
    attente: achats.ViewAchats_dashboard,
    indicateurs: achats.ViewAchats_dashboard,
    pilotage_equipe: shared.ViewAchats_equipe,
    locaux: AchatsLocaux,
    internationaux: AchatsInternationaux,
    intl_fournisseurs: ciIntl.ViewIntlFournisseurs,
    intl_prix: ciIntl.ViewIntlPrix,
    intl_commandes: ciIntl.ViewIntlCommandes,
    intl_factures: ciIntl.ViewIntlFactures,
    intl_base_prix: ciIntl.ViewIntlBasePrix,
    bc: achats.ViewAchats_bc,
    paiements_justificatif: achats.ViewAchats_paiementsJustificatif,
    factures_transport: achats.ViewAchats_facturesTransport,
    historique: achats.ViewAchats_historique,
    fournisseurs: achats.ViewAchats_fournisseurs,
    expression_besoin: ExpressionBesoinSansSuivi,
    mes_expressions_besoin: shared.ViewMesExpressionsBesoin,
    suivi_expressions_besoin: shared.ViewAutresExpressionsBesoin,
    decaissement: shared.ViewDecaissement,
    contrats_fournisseurs: commercial.ViewAchats_contratsFournisseurs,
    demande_impression: sgrh.ViewDirection_demandeImpression,
    parametres: dg.ViewSettings,
    da_supprimees: manuel.ViewDemandesSupprimees,
    export: shared.ViewExport_generic,
  },
  comptable: {
    demande_decaissement: shared.ViewNouvelleDemandeDecaissement,
    suivi_demandes_decaissement: shared.ViewSuiviDemandesDecaissement,
    dashboard: boards.ViewComptableBoard,
    pilotage_equipe: shared.ViewComptable_equipe,
    attente: comptable.ViewComptable_dashboard,
    indicateurs: comptable.ViewComptable_dashboard,
    factures_fourn: comptable.ViewComptable_facturesFournisseurs,
    executes: PaiementsExecutes,
    tresorerie: comptable.ViewComptable_tresorerie,
    factures_clients: comptable.ViewComptable_facturesClients,
    recouvrement: comptable.ViewComptable_recouvrement,
    commandes_clients_seuil: ventes.ViewComptable_commandesClientsSeuil,
    expression_besoin: ExpressionBesoinSansSuivi,
    mes_expressions_besoin: shared.ViewMesExpressionsBesoin,
    suivi_expressions_besoin: shared.ViewAutresExpressionsBesoin,
    decaissement: shared.ViewDecaissement,
    decaissement_a_confirmer: shared.ViewComptable_decaissementsAConfirmer,
    decaissement_a_executer: shared.ViewComptable_decaissementsAExecuter,
    decaissements_supprimes: shared.ViewComptable_decaissementsSupprimes,
    eb_projets_marches: shared.ViewComptable_ebProjetsMarches,
    profils_clients: commercial.ViewClientsProfils,
    gapd: finance.ViewComptable_gapd,
    factures_transport: finance.ViewComptable_facturesTransport,
    structure_prix: finance.ViewComptable_structurePrix,
    reporting_financier: finance.ViewComptable_reportingFinancier,
    fournisseurs_a_enregistrer: achats.ViewComptable_fournisseursAEnregistrer,
    facture_sonap: finance.ViewComptable_factureSonap,
    decade_douane: finance.ViewComptable_decadeDouane,
    prevision_factures: finance.ViewComptable_previsionFactures,
    garanties_carburant: finance.ViewComptable_garantiesCarburant,
    da_douane: finance.ViewComptable_daDouane,
    enlevements: finance.ViewOperations_enlevements,
    export: shared.ViewExport_generic,
    cheques_fournisseurs: comptable.ViewComptable_chequesFournisseurs,
    sorties_suivi: sorties.ViewComptable_sortiesSuivi,
    ordres_virement: comptable.ViewComptable_ordresVirement,
    cheques_clients: comptable.ViewComptable_chequesClients,
    rapprochement_bancaire: comptable.ViewComptable_rapprochementBancaire,
    demande_impression: sgrh.ViewDirection_demandeImpression,
    parametres: dg.ViewSettings,
    caisse_journal: manuel.ViewCaisseJournal,
    appros_caisse: manuel.ViewApprosCaisse,
    historique_validations: manuel.ViewHistoriqueValidations,
    da_supprimees: manuel.ViewDemandesSupprimees,
    stock_temps_reel: manuel.ViewStockTempsReel,
    gestion_stock_consult: manuel.ViewGestionStockConsult,
    restes_a_payer: manuel.ViewRestesAPayer,
    bc_charges: manuel.ViewBCCharges,
    recouvrement_consult: RecouvrementConsult,
  },
  controle: {
    demande_decaissement: shared.ViewNouvelleDemandeDecaissement,
    suivi_demandes_decaissement: shared.ViewSuiviDemandesDecaissement,
    dashboard: boards.ViewControleBoard,
    attente: ciHub.ViewControle_fileUnique,
    indicateurs: boards.ViewControleBoard,
    dossier_360: ciHub.ViewControle_dossier360,
    modifs_apres_coup: ciHub.ViewControle_modifsApresCoup,
    investigations_ci: ciHub.ViewControle_investigations,
    antifraude_action: ciHub.ViewControle_antifraudeAction,
    echantillonnage: ciHub.ViewControle_echantillonnage,
    segregation_fonctions: ciHub.ViewControle_sod,
    ap_view: dg.ViewControle_apView,
    da_view: dg.ViewControle_daView,
    anomalies: dg.ViewControle_anomalies,
    nouvelle_anomalie: dg.ViewControle_nouvelleAnomalie,
    cartographie_risques: dg.ViewControle_cartographieRisques,
    evaluation_fournisseurs: dg.ViewControle_evaluationFournisseurs,
    conformite: dg.ViewConformite,
    expression_besoin: shared.ViewExpressionBesoin,
    decaissement: shared.ViewDecaissement,
    decaissement_a_verifier: shared.ViewControle_decaissementsAVerifier,
    sorties_a_verifier: sorties.ViewControle_sortiesAVerifier,
    contrats_a_valider: commercial.ViewControle_contratsAValider,
    fournisseurs_a_valider: achats.ViewControle_fournisseursAValider,
    employes_a_valider: sgrh.ViewControle_employesAValider,
    contrats_travail_a_valider: sgrh.ViewControle_contratsTravailAValider,
    conges_a_valider: sgrh.ViewControle_congesAValider,
    audit_export: shared.ViewAudit_export,
    demande_impression: sgrh.ViewDirection_demandeImpression,
    seuils_a_valider: ventes.ViewControle_seuilsAValider,
    bc_a_viser: ventes.ViewControle_bcAValider,
    commandes_vente_a_valider: ventes.ViewControle_commandesClientsAValider,
    rapprochements_a_valider: comptable.ViewControle_rapprochementsAValider,
    controle_cheques_virements: comptable.ViewControle_chequesVirements,
    controle_gapd: finance.ViewControle_gapd,
    fournisseur_achat_a_valider: achats.ViewControle_fournisseurAchatAValider,
    audit_fraude_carburant: operations.ViewControle_auditFraudeCarburant,
    parametres: dg.ViewSettings,
    ventes_mois: manuel.ViewVentesMois,
    controle_caisses: manuel.ViewControleCaisses,
    appros_caisse: manuel.ViewApprosCaisse,
    historique_validations: manuel.ViewHistoriqueValidations,
    da_supprimees: manuel.ViewDemandesSupprimees,
    stock_temps_reel: manuel.ViewStockTempsReel,
    gestion_stock_consult: manuel.ViewGestionStockConsult,
    intl_a_verifier: ciIntl.ViewIntlAVerifier,
    intl_prix: ciIntl.ViewIntlPrix,
    intl_fournisseurs: ciIntl.ViewIntlFournisseurs,
    intl_commandes: ciIntl.ViewIntlCommandes,
    intl_factures: ciIntl.ViewIntlFactures,
    intl_base_prix: ciIntl.ViewIntlBasePrix,
    intl_suppressions: ciIntl.ViewIntlSuppressions,
  },
  commercial: {
    demande_decaissement: shared.ViewNouvelleDemandeDecaissement,
    dashboard: boards.ViewCommercialBoard,
    attente: commercial.ViewCommercial_dashboard,
    indicateurs: commercial.ViewCommercial_dashboard,
    pilotage_equipe: shared.ViewCommercial_equipe,
    prospects: commercial.ViewCommercial_prospects,
    devis: commercial.ViewCommercial_devis,
    contrats: commercial.ViewCommercial_contrats,
    campagnes: commercial.ViewCommercial_campagnes,
    contenus: commercial.ViewCommercial_contenus,
    commandes_clients: ventes.ViewCommercial_commandesClients,
    commandes_en_cours: ventes.ViewCommercial_commandesEnCours,
    expression_besoin: shared.ViewExpressionBesoin,
    decaissement: shared.ViewDecaissement,
    profils_clients: commercial.ViewClientsProfils,
    recouvrement: comptable.ViewComptable_recouvrement,
    factures_clients: comptable.ViewCommercial_facturesClients,
    cheques_clients: () => <comptable.ViewComptable_chequesClients modeCommercial />,
    nouvelle_commande_client: ventes.ViewCommercial_nouvelleCommande,
    export: shared.ViewExport_generic,
    demande_impression: sgrh.ViewDirection_demandeImpression,
    parametres: dg.ViewSettings,
    stock_temps_reel: manuel.ViewStockTempsReel,
    gestion_stock_consult: manuel.ViewGestionStockConsult,
    bc_charges: manuel.ViewBCCharges,
  },
  operations: {
    demande_decaissement: shared.ViewNouvelleDemandeDecaissement,
    dashboard: boards.ViewOperationsBoard,
    attente: operations.ViewOperations_dashboard,
    indicateurs: operations.ViewOperations_dashboard,
    pilotage_equipe: shared.ViewOperations_equipe,
    encours: operations.ViewOperations_encours,
    bl: operations.ViewOperations_bl,
    suivi_bl: operations.ViewOperations_suiviBL,
    enlevements: finance.ViewOperations_enlevements,
    transit_dashboard: boards.ViewTransitaireBoard,
    transit_file: shared.ViewTransitaire_file,
    bons_a_charger: manuel.ViewBonsACharger,
    bons_charges: manuel.ViewBonsCharges,
    expression_besoin: shared.ViewExpressionBesoin,
    decaissement: shared.ViewDecaissement,
    gestion_stock: operations.ViewOperations_gestionStock,
    intentions_commande: operations.ViewOperations_intentionsCommande,
    export: shared.ViewExport_generic,
    demande_impression: sgrh.ViewDirection_demandeImpression,
    parametres: dg.ViewSettings,
  },
  projets_marches: {
    demande_decaissement: shared.ViewNouvelleDemandeDecaissement,
    dashboard: boards.ViewProjetsBoard,
    pilotage_equipe: shared.ViewProjets_equipe,
    indicateurs: projets.ViewProjetsMarches_dashboard,
    expression_besoin: shared.ViewExpressionBesoin,
    pm_expression_besoin: shared.ViewExpressionBesoin,
    decaissement: shared.ViewDecaissement,
    pm_marches: projets.ViewProjetsMarches_marches,
    pm_nouveau_marche: projets.ViewProjetsMarches_nouveauMarche,
    pm_financements: projets.ViewProjetsMarches_financements,
    pm_projets: projets.ViewProjetsMarches_projets,
    pm_nouveau_projet: projets.ViewProjetsMarches_nouveauProjet,
    pm_procedure_ao: projets.ViewProjetsMarches_procedureAO,
    pm_nouvelle_procedure_ao: projets.ViewProjetsMarches_nouvelleProcedureAO,
    pm_dossiers_ao: projets.ViewProjetsMarches_dossiersAO,
    pm_documents_admin: projets.ViewProjetsMarches_documentsAdmin,
    pm_contrats: projets.ViewProjetsMarches_contrats,
    pm_rentabilite: projets.ViewProjetsMarches_rentabilite,
    intl_prix: ciIntl.ViewIntlPrix,
    intl_base_prix: ciIntl.ViewIntlBasePrix,
    demande_impression: sgrh.ViewDirection_demandeImpression,
    parametres: dg.ViewSettings,
  },
  secretariat_general: {
    demande_decaissement: shared.ViewNouvelleDemandeDecaissement,
    dashboard: boards.ViewSGBoard,
    pilotage_equipe: shared.ViewSG_equipe,
    indicateurs: sgrh.ViewSG_dashboard,
    expression_besoin: shared.ViewExpressionBesoin,
    sg_archives: sgrh.ViewSG_archives,
    sg_nouvelle_archive: sgrh.ViewSG_nouvelleArchive,
    sg_classeur: sgrh.ViewSG_classeurIntelligent,
    sg_courrier: sgrh.ViewSG_courrier,
    sg_nouveau_courrier: sgrh.ViewSG_nouveauCourrier,
    sg_pv: sgrh.ViewSG_pv,
    sg_nouveau_pv: sgrh.ViewSG_nouveauPV,
    sg_impressions: sgrh.ViewSG_impressions,
    sg_historique_impressions: sgrh.ViewSG_historiqueImpressions,
    sg_notes: sgrh.ViewSG_notes,
    sg_nouvelle_note: sgrh.ViewSG_nouvelleNote,
    parametres: dg.ViewSettings,
  },
  rh: {
    demande_decaissement: shared.ViewNouvelleDemandeDecaissement,
    dashboard: boards.ViewRHBoard,
    indicateurs: sgrh.ViewRH_dashboard,
    mon_rh: sgrh.ViewMonRH,
    pilotage_equipe: shared.ViewRH_equipe,
    expression_besoin: shared.ViewExpressionBesoin,
    rh_effectifs: sgrh.ViewEffectifs,
    rh_fiche: sgrh.ViewFicheEmploye,
    rh_dossiers: sgrh.ViewRH_dossiers,
    rh_nouveau_dossier: sgrh.ViewRH_nouveauDossier,
    rh_contrats: sgrh.ViewRH_contrats,
    rh_alertes: sgrh.ViewRH_alertes,
    rh_absences: sgrh.ViewRH_absences,
    rh_documents: sgrh.ViewRH_documents,
    rh_recrutement: sgrh.ViewRH_recrutement,
    rh_onboarding: sgrh.ViewRH_onboarding,
    rh_rapports: sgrh.ViewRH_rapports,
    rh_conges: sgrh.ViewRH_conges,
    conges_a_valider: sgrh.ViewRH_conges,
    rh_nouveau_conge: sgrh.ViewRH_nouveauConge,
    rh_pointage: sgrh.ViewRH_pointage,
    rh_performance: sgrh.ViewRH_performance,
    rh_paie: sgrh.ViewRH_paie,
    rh_parametres: sgrh.ViewRH_parametres,
    administration: dg.ViewAdministration_comptes,
    demandes_mdp: dg.ViewDemandesMotDePasse,
    demande_impression: sgrh.ViewDirection_demandeImpression,
    parametres: dg.ViewSettings,
  },
};

const ADMIN_VIEW_TABLE: ViewTable = Object.assign({}, ...Object.values(VIEW_MAP), VIEW_MAP.dg);

export function resolveView(
  direction: string,
  view: string,
  roleKey?: string,
  positionLevel?: string,
): ComponentType<any> | null {
  if (view === "mon_rh") return sgrh.ViewMonRH;
  if (view === "rh_fiche") return sgrh.ViewFicheEmploye;
  if (view === "rh_documents") return sgrh.ViewRH_documents;
  if (view === "ordres_dg") return ViewOrdresDG;
  if (view === "department_home") {
    return roleKey !== "administrateur"
      && !!positionLevel
      && ["director", "employee", "specialist"].includes(positionLevel)
      ? shared.ViewDepartmentHome
      : null;
  }
  if (roleKey === "administrateur" && view === "dashboard") return dg.ViewAdmin_dashboard;
  // Compte Transit : board chargements (sans montants), même direction Opérations.
  if (roleKey === "transitaire" && (view === "dashboard" || view === "indicateurs")) {
    return boards.ViewTransitaireBoard;
  }
  // DG / DGA / Admin : « <direction>:<écran> » ouvre l'écran de la direction.
  if ((roleKey === "dg" || roleKey === "dga" || roleKey === "administrateur") && view.includes(":")) {
    const [dir, id] = view.split(":");
    const t = VIEW_MAP[dir];
    // Extras DG (transit_vue_dg, pm_vue_dg…) vivent sur VIEW_MAP.dg — fallback si absents de la direction.
    return (t && t[id]) || VIEW_MAP.dg?.[id] || null;
  }
  // Fallback : deep link sans préfixe pendant un « agissant pour »
  if ((roleKey === "dg" || roleKey === "dga" || roleKey === "administrateur") && !view.includes(":")) {
    const acting = currentActingAs()?.direction;
    if (acting && VIEW_MAP[acting]?.[view]) return VIEW_MAP[acting][view];
    if (VIEW_MAP.dg?.[view]) return VIEW_MAP.dg[view];
  }
  const table = roleKey === "administrateur" ? ADMIN_VIEW_TABLE : VIEW_MAP[direction];
  if (!table) return null;
  return table[view] || table.dashboard || null;
}
