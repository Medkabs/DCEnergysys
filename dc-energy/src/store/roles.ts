import type { Department, PositionLevel } from "@/types/auth";
import { getAppConfig } from "@/store/appConfig";
import { filterMenuForPosition } from "@/store/positionAccess";

/*
 * DC Energy roles & navigation — the DC Energy variant of every direction menu of the original tool.
 * Badge keys map to the counters in app/badges.ts.
 */
export type BadgeKey = "badge" | "badge2" | "badge3" | "badge4" | "badge5" | "badge6" | "badge7" | "badge10" | "badge11" | "badge12";
export interface MenuItem {
  id: string; label: string; badge?: BadgeKey;
  /** DG/DGA only — direction whose screen this item opens (id is then "<dir>:<view>"). */
  dir?: string;
}
export interface MenuGroup {
  group: string; items: MenuItem[];
  /** DG/DGA only — direction this group belongs to (navbar dropdown per direction). */
  dir?: string;
}

export function menuGroupKey(group: MenuGroup, index: number): string {
  const itemIds = group.items.map((item) => item.id).join("|");
  return `${group.dir || "general"}:${group.group}:${itemIds || index}`;
}

export type Direction =
  | "dg" | "achats" | "comptable" | "controle" | "commercial" | "operations"
  | "projets_marches" | "secretariat_general" | "rh";

export interface RoleInfo {
  key: string;              // e.g. "comptable", "dga"
  roleBase: string;         // profiles.role
  direction: Direction;     // which view set it uses (DGA uses "dg")
  label: string;
  person: string;
  initials: string;
  department: Department | null;
  positionLevel: PositionLevel;
  managerId: string | null;
  scope: string;
  menu: MenuGroup[];
}

export const POSITION_LABELS: Record<PositionLevel, string> = {
  administrator: "Administrateur",
  executive: "Direction Générale",
  director: "Directeur",
  employee: "Employé",
  specialist: "Spécialiste",
};

export const DIRECTION_LABELS: Record<string, string> = {
  dg: "Directeur Général", dga: "Directeur Général Adjoint", administrateur: "Administrateur",
  achats: "Direction des Achats", comptable: "Direction Comptable",
  controle: "Contrôle Interne", commercial: "Direction Commerciale & Marketing", operations: "Direction des Opérations",
  projets_marches: "Direction des Projets & Marchés", secretariat_general: "Secrétariat Général", rh: "Ressources Humaines",
  transitaire: "Transitaire",
};

/** Default people of DC Energy in the original tool (replaced by the logged-in profile's name). */
export const PEOPLE: Record<string, [string, string]> = {
  dg: ["Ansoumane Cissé", "AC"], dga: ["Alpha Condé Bah", "AB"], administrateur: ["Administrateur Système", "AS"],
  achats: ["Mariama Touré", "MT"], comptable: ["Kadiatou Barry", "KB"],
  controle: ["Amadou Diaby", "AD"], commercial: ["Fodé Camara", "FC"], operations: ["Bakary Sylla", "BS"], projets_marches: ["Sanoussy Bangoura", "SB"],
  secretariat_general: ["Secrétaire Général", "SG"], rh: ["Directeur RH", "RH"],
  transitaire: ["Ibrahima Camara", "IC"],
};

function stockConsultMenu(): MenuGroup {
  return { group: "Stock carburant", items: [
    { id: "stock_temps_reel", label: "Stock en temps réel" },
    { id: "gestion_stock_consult", label: "Gestion de stock & GAPD (Opérations)" },
  ] };
}
function historiqueMenu(): MenuGroup {
  return { group: "Historique", items: [
    { id: "historique_validations", label: "Historique des validations" },
    { id: "da_supprimees", label: "Demandes d'achat supprimées" },
  ] };
}
function dgMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [{ id: "dashboard", label: "Tableau de bord" }, { id: "attente", label: "En attente de décision", badge: "badge" }] },
    historiqueMenu(),
    stockConsultMenu(),
    { group: "Décisions", items: [
      { id: "da_confirmer", label: "Demandes d'achat à confirmer" },
      { id: "ap_autoriser", label: "Autorisations de paiement" },
      { id: "decaissement_a_valider", label: "Décaissements à valider" },
      { id: "sorties_a_valider", label: "Sorties d'argent à valider (chèques, virements, caisse)" },
      { id: "fournisseur_achat_a_valider", label: "Fournisseur à valider (> 10M)", badge: "badge7" },
      { id: "intentions_a_valider", label: "Intentions de commande SONAP" },
      { id: "commandes_a_valider", label: "Commandes clients à valider", badge: "badge2" },
      { id: "commandes_vue_ensemble", label: "Vue d'ensemble — Commandes clients" },
      { id: "deletion_requests", label: "Demandes de suppression" },
      { id: "appros_caisse", label: "Approvisionnements de caisse" },
      { id: "situation_caisse", label: "Situation de caisse" },
    ] },
    { group: "Achats", items: [
      { id: "expression_besoin", label: "Expression de besoin" },
      { id: "mes_expressions_besoin", label: "Mes expressions de besoin" },
      { id: "suivi_expressions_besoin", label: "Suivi des expressions de besoin" },
      { id: "decaissement", label: "Décaissement" },
    ] },
    { group: "Clients", items: [{ id: "contrats_signature", label: "Contrats à signer" }, { id: "gapd_signature", label: "Demandes GAPD à signer" }] },
    { group: "Ressources Humaines", items: [
      { id: "rh_effectifs", label: "Effectifs par direction" },
      { id: "rh_dossiers", label: "Dossiers employés" },
      { id: "employes_a_valider", label: "Dossiers employés à valider" },
      { id: "contrats_travail_a_valider", label: "Contrats de travail à valider" },
      { id: "conges_a_valider", label: "Congés à valider" },
    ] },
    { group: "Audit", items: [
      { id: "audit_export", label: "Journal d'audit et exports" },
      { id: "reporting_financier", label: "Rapports et analyse financière" },
      { id: "tresorerie", label: "Position de trésorerie / objectifs" },
    ] },
    { group: "Procédures", items: [{ id: "procedure_achats", label: "Procédure Achats — vue complète" }, { id: "procedure_vente", label: "Procédure Vente — vue complète" }] },
    { group: "Administration", items: [{ id: "parametres", label: "Paramètres DC Energy" }] },
    { group: "Impression", items: [{ id: "demande_impression", label: "Demande d'impression" }] },
  ];
}
function dgaMenu(): MenuGroup[] {
  return [...dgMenu().filter((g) => g.group !== "Administration"), compteParametres()];
}
/** Menu propre Admin (pilotage DG) — les directions passent par les pills exécutives préfixées. */
function administrateurMenu(): MenuGroup[] {
  return [
    ...dgMenu().filter((g) => g.group !== "Administration"),
    { group: "Saisie & référentiels", items: [
      { id: "profils_clients", label: "Créer un profil client" },
      { id: "fournisseurs", label: "Créer un fournisseur" },
      { id: "nouvelle_commande_client", label: "Nouvelle commande client" },
      { id: "intentions_commande", label: "Intentions de commande SONAP" },
      { id: "achats_admin", label: "Achats — sélectionner un fournisseur" },
    ] },
    { group: "Comptes & accès", items: [
      { id: "administration", label: "Gérer les comptes et la hiérarchie" },
      { id: "demandes_mdp", label: "Demandes de mot de passe" },
    ] },
    { group: "Administration", items: [
      { id: "parametres", label: "Paramètres et configuration" },
      { id: "reset_donnees", label: "Réinitialiser les données (post-tests)" },
    ] },
  ];
}
function compteParametres(): MenuGroup {
  return { group: "Compte", items: [{ id: "parametres", label: "Paramètres" }] };
}
function assurerParametresCompte(menu: MenuGroup[]): MenuGroup[] {
  return menu.some((group) => group.items.some((item) => item.id === "parametres"))
    ? menu
    : [...menu, compteParametres()];
}
function achatsMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [
      { id: "dashboard", label: "Tableau de bord" },
      { id: "pilotage_equipe", label: "Pilotage équipe / mes dossiers" },
      { id: "attente", label: "Demandes d'achat", badge: "badge" },
    ] },
    { group: "Historique", items: [
      { id: "da_supprimees", label: "Demandes d'achat supprimées" },
      { id: "export", label: "Export Excel complet" },
    ] },
    { group: "Achats", items: [
      { id: "expression_besoin", label: "Expression de besoin" },
      { id: "mes_expressions_besoin", label: "Mes expressions de besoin" },
      { id: "suivi_expressions_besoin", label: "Suivi des expressions de besoin" },
      { id: "decaissement", label: "Décaissement" },
      { id: "locaux", label: "Achats locaux" }, { id: "internationaux", label: "Achats internationaux" }, { id: "bc", label: "Bons de commande" },
      { id: "paiements_justificatif", label: "Factures à fournir (retour Comptabilité)", badge: "badge10" },
      { id: "factures_transport", label: "Factures transport fournisseurs", badge: "badge11" },
      { id: "historique", label: "Historique des achats" }, { id: "fournisseurs", label: "Fournisseurs" },
      { id: "contrats_fournisseurs", label: "Gestion des contrats fournisseurs" },
    ] },
    { group: "Achats internationaux", items: [
      { id: "intl_fournisseurs", label: "Fournisseurs internationaux" }, { id: "intl_prix", label: "Recherches de prix" },
      { id: "intl_commandes", label: "Commandes & expéditions" }, { id: "intl_factures", label: "Factures reçues" },
      { id: "intl_base_prix", label: "Base de prix" },
    ] },
    { group: "Impression", items: [{ id: "demande_impression", label: "Demande d'impression" }] },
    compteParametres(),
  ];
}
function comptableMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [
      { id: "dashboard", label: "Tableau de bord" },
      { id: "pilotage_equipe", label: "Pilotage équipe / ma file" },
      { id: "attente", label: "Autorisations de paiement", badge: "badge" },
      { id: "eb_projets_marches", label: "Expressions — Projets & Marchés", badge: "badge4" },
    ] },
    { group: "Caisse", items: [
      { id: "caisse_journal", label: "Caisse — solde & journal" },
      { id: "appros_caisse", label: "Demandes d'approvisionnement" },
    ] },
    historiqueMenu(),
    stockConsultMenu(),
    { group: "Achats", items: [
      { id: "expression_besoin", label: "Expression de besoin" },
      { id: "mes_expressions_besoin", label: "Mes expressions de besoin" },
      { id: "suivi_expressions_besoin", label: "Suivi des expressions de besoin" },
      { id: "decaissement", label: "Décaissement" },
      { id: "decaissement_a_confirmer", label: "Décaissements à confirmer" }, { id: "decaissement_a_executer", label: "Décaissements à exécuter" },
      { id: "decaissements_supprimes", label: "Demandes supprimées" },
    ] },
    { group: "Trésorerie", items: [
      { id: "restes_a_payer", label: "Restes à payer (directives DG)" },
      { id: "factures_fourn", label: "Factures fournisseurs" },
      { id: "executes", label: "Paiements exécutés" },
      { id: "tresorerie", label: "Position de trésorerie" },
    ] },
    { group: "Clients", items: [
      { id: "bc_charges", label: "BC chargés par le transitaire" },
      { id: "factures_clients", label: "Factures clients" },
      { id: "recouvrement_consult", label: "Encaissements & recouvrement (consultation)", badge: "badge2" },
      { id: "commandes_clients_seuil", label: "Commandes — seuil de créance", badge: "badge3" },
      { id: "profils_clients", label: "Profils clients" },
    ] },
    { group: "Banque et Caisse", items: [
      { id: "cheques_fournisseurs", label: "Chèques fournisseurs" }, { id: "ordres_virement", label: "Ordres de virement" },
      { id: "cheques_clients", label: "Chèques clients" },
      { id: "sorties_suivi", label: "Sorties d'argent — validation" },
      { id: "rapprochement_bancaire", label: "Import Excel / Rapprochement" },
    ] },
    { group: "Gestion frais financier", items: [
      { id: "gapd", label: "Gestion GAPD" }, { id: "structure_prix", label: "Structure des prix" },
      { id: "garanties_carburant", label: "Proformas, cautions & passifs" },
      { id: "reporting_financier", label: "Rapports et analyse financière" },
    ] },
    { group: "Facture structure des prix", items: [
      { id: "factures_transport", label: "Factures transport fournisseurs" }, { id: "facture_sonap", label: "Gestion facture structure" },
      { id: "prevision_factures", label: "Prévision factures SONAP / SGP" },
      { id: "decade_douane", label: "Gestion décade douane" }, { id: "da_douane", label: "Déclarations DA douane" },
    ] },
    { group: "Fournisseurs", items: [{ id: "fournisseurs_a_enregistrer", label: "Fournisseurs à enregistrer" }] },
    { group: "Exports", items: [{ id: "export", label: "Exports Excel" }] },
    { group: "Impression", items: [{ id: "demande_impression", label: "Demande d'impression" }] },
    compteParametres(),
  ];
}
function labelSeuilFournisseur(): string {
  const n = Math.max(0, Number(getAppConfig().seuilValidationFournisseur) || 0);
  const m = n >= 1_000_000 ? `${Math.round(n / 1_000_000)}M` : `${Math.round(n / 1_000)}k`;
  return `Sélection fournisseur à valider (> ${m})`;
}

function controleMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [
      { id: "dashboard", label: "Tableau de bord" },
      { id: "attente", label: "File unique — dossiers à vérifier", badge: "badge" },
      { id: "dossier_360", label: "Dossier 360° / preuves" },
    ] },
    { group: "Ventes", items: [{ id: "ventes_mois", label: "Ventes DC Energy du mois & soldes" }] },
    { group: "Caisses", items: [
      { id: "controle_caisses", label: "Contrôle des caisses" },
      { id: "appros_caisse", label: "Approvisionnements de caisse" },
    ] },
    historiqueMenu(),
    { group: "Achats", items: [
      { id: "expression_besoin", label: "Expression de besoin" }, { id: "decaissement", label: "Décaissement" },
      { id: "decaissement_a_verifier", label: "Décaissements à vérifier" }, { id: "sorties_a_verifier", label: "Sorties d'argent à vérifier (chèques, virements, caisse)" }, { id: "fournisseur_achat_a_valider", label: labelSeuilFournisseur(), badge: "badge6" },
    ] },
    { group: "Achats internationaux", items: [
      { id: "intl_a_verifier", label: "À vérifier / à valider" }, { id: "intl_prix", label: "Recherches de prix" },
      { id: "intl_fournisseurs", label: "Fournisseurs internationaux" }, { id: "intl_commandes", label: "Commandes & expéditions" },
      { id: "intl_factures", label: "Factures reçues" }, { id: "intl_base_prix", label: "Base de prix" },
      { id: "intl_suppressions", label: "Suppressions" },
    ] },
    { group: "Contrôle", items: [
      { id: "ap_view", label: "Autorisations de paiement" }, { id: "da_view", label: "Demandes d'achat" },
      { id: "anomalies", label: "Anomalies détectées", badge: "badge2" }, { id: "nouvelle_anomalie", label: "Signaler une anomalie" },
      { id: "cartographie_risques", label: "Cartographie des risques" }, { id: "evaluation_fournisseurs", label: "Évaluation fournisseurs/transporteurs" },
      { id: "contrats_a_valider", label: "Contrats à valider" }, { id: "employes_a_valider", label: "Dossiers employés à valider" },
      { id: "contrats_travail_a_valider", label: "Contrats de travail à valider" }, { id: "fournisseurs_a_valider", label: "Fournisseurs à valider" },
      { id: "conges_a_valider", label: "Congés à viser" },
      { id: "seuils_a_valider", label: "Dépassements de seuil de créance", badge: "badge5" },
      { id: "bc_a_viser", label: "Bons de commande — consultation (carburant)" },
      { id: "commandes_vente_a_valider", label: "Commandes clients (ancien circuit) à contrôler" },
      { id: "rapprochements_a_valider", label: "Rapprochements bancaires à valider" },
      { id: "modifs_apres_coup", label: "Modifications après coup" },
      { id: "investigations_ci", label: "Investigations" },
    ] },
    { group: "Supervision Comptabilité", items: [{ id: "controle_cheques_virements", label: "Chèques & virements — consultation" }, { id: "controle_gapd", label: "GAPD" }] },
    { group: "Anti-fraude — Carburant", items: [
      { id: "antifraude_action", label: "Pilotage anti-fraude" },
      { id: "stock_temps_reel", label: "Stock en temps réel" },
      { id: "gestion_stock_consult", label: "Gestion de stock & GAPD (Opérations)" },
      { id: "audit_fraude_carburant", label: "Audit & rapprochement du stock" },
    ] },
    { group: "Audit", items: [
      { id: "conformite", label: "Rapports de conformité" },
      { id: "echantillonnage", label: "Échantillonnage mensuel" },
      { id: "segregation_fonctions", label: "Ségrégation des fonctions" },
      { id: "audit_export", label: "Journal d'audit et exports" },
    ] },
    { group: "Impression", items: [{ id: "demande_impression", label: "Demande d'impression" }] },
    compteParametres(),
  ];
}
function commercialMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [
      { id: "dashboard", label: "Tableau de bord" },
      { id: "pilotage_equipe", label: "Pilotage équipe / mon portefeuille" },
      { id: "attente", label: "Opportunités", badge: "badge" },
    ] },
    { group: "Achats", items: [{ id: "expression_besoin", label: "Expression de besoin" }, { id: "decaissement", label: "Décaissement" }] },
    stockConsultMenu(),
    { group: "Commercial", items: [
      { id: "prospects", label: "Prospects & Clients" }, { id: "devis", label: "Devis & Offres" }, { id: "contrats", label: "Gestion des contrats" },
      { id: "commandes_clients", label: "Commandes clients", badge: "badge3" }, { id: "nouvelle_commande_client", label: "Nouvelle commande client" },
      { id: "commandes_en_cours", label: "Commandes en cours" },
    ] },
    { group: "Clients", items: [
      { id: "bc_charges", label: "BC chargés par le transitaire" },
      { id: "factures_clients", label: "Factures clients", badge: "badge2" },
      { id: "profils_clients", label: "Profils clients" },
      { id: "recouvrement", label: "Encaissements / Recouvrement" },
      { id: "cheques_clients", label: "Chèques clients reçus" },
    ] },
    { group: "Marketing", items: [{ id: "campagnes", label: "Campagnes" }, { id: "contenus", label: "Contenus & Communication" }] },
    { group: "Exports", items: [{ id: "export", label: "Exports Excel" }] },
    { group: "Impression", items: [{ id: "demande_impression", label: "Demande d'impression" }] },
    compteParametres(),
  ];
}
/** Menu Transit (ex-rôle Transitaire) — chargements uniquement, sans montants de direction. */
function transitMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [
      { id: "dashboard", label: "Tableau de bord Transit" },
      { id: "transit_file", label: "File chargements / SLA" },
    ] },
    { group: "Achats", items: [{ id: "expression_besoin", label: "Expression de besoin" }] },
    { group: "Transit", items: [
      { id: "transit_dashboard", label: "Indicateurs Transit" },
      { id: "bons_a_charger", label: "Bons à charger" },
      { id: "bons_charges", label: "Bons déjà chargés" },
    ] },
    { group: "Impression", items: [{ id: "demande_impression", label: "Demande d'impression" }] },
    compteParametres(),
  ];
}

function operationsMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [
      { id: "dashboard", label: "Tableau de bord" },
      { id: "pilotage_equipe", label: "Pilotage équipe / mes prises en charge" },
      { id: "attente", label: "Commandes à prendre en charge", badge: "badge" },
    ] },
    { group: "Achats", items: [{ id: "expression_besoin", label: "Expression de besoin" }, { id: "decaissement", label: "Décaissement" }] },
    { group: "Traitement", items: [{ id: "encours", label: "Commandes en cours" }, { id: "bl", label: "Bons de livraison (BL)" }, { id: "suivi_bl", label: "Suivi BL" }, { id: "enlevements", label: "Journal des enlèvements" }] },
    { group: "Transit", items: [
      { id: "transit_dashboard", label: "Tableau de bord Transit" },
      { id: "transit_file", label: "File chargements / SLA" },
      { id: "bons_a_charger", label: "Bons à charger" },
      { id: "bons_charges", label: "Bons déjà chargés" },
    ] },
    { group: "Stock", items: [{ id: "gestion_stock", label: "Gestion de stock" }, { id: "intentions_commande", label: "Intentions de commande" }] },
    { group: "Exports", items: [{ id: "export", label: "Exports Excel" }] },
    { group: "Impression", items: [{ id: "demande_impression", label: "Demande d'impression" }] },
    compteParametres(),
  ];
}
function projetsMarchesMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [
      { id: "dashboard", label: "Tableau de bord" },
      { id: "pilotage_equipe", label: "Pilotage AO / échéances" },
      { id: "indicateurs", label: "Activité" },
    ] },
    { group: "Achats", items: [{ id: "expression_besoin", label: "Expression de besoin" }, { id: "decaissement", label: "Décaissement" }] },
    { group: "Marchés", items: [
      { id: "pm_marches", label: "Registre des marchés" }, { id: "pm_nouveau_marche", label: "Nouveau marché" },
      { id: "pm_procedure_ao", label: "Gestion des appels d'offre" }, { id: "pm_dossiers_ao", label: "Préparation des appels d'offre" },
      { id: "pm_documents_admin", label: "Documents administratifs" },
    ] },
    { group: "Contrats", items: [{ id: "pm_contrats", label: "Gestion des contrats" }, { id: "pm_rentabilite", label: "Suivi de la rentabilité des AO" }] },
    { group: "Projets", items: [
      { id: "pm_projets", label: "Suivi projets (étapes)" },
      { id: "pm_nouveau_projet", label: "Nouveau projet" },
      { id: "pm_financements", label: "Financements inter-filiales" },
    ] },
    { group: "Achats internationaux", items: [{ id: "intl_prix", label: "Recherches de prix à valider" }, { id: "intl_base_prix", label: "Base de prix" }] },
    { group: "Impression", items: [{ id: "demande_impression", label: "Demande d'impression" }] },
    compteParametres(),
  ];
}
function secretariatGeneralMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [
      { id: "dashboard", label: "Tableau de bord" },
      { id: "pilotage_equipe", label: "File impressions / courrier" },
      { id: "indicateurs", label: "Activité" },
    ] },
    { group: "Achats", items: [{ id: "expression_besoin", label: "Expression de besoin" }] },
    { group: "Archivage", items: [{ id: "sg_archives", label: "Archives" }, { id: "sg_nouvelle_archive", label: "Nouvelle archive" }, { id: "sg_classeur", label: "Classeur intelligent" }] },
    { group: "Courrier", items: [{ id: "sg_courrier", label: "Courrier" }, { id: "sg_nouveau_courrier", label: "Nouveau courrier" }] },
    { group: "Réunions", items: [{ id: "sg_pv", label: "Procès-verbaux" }, { id: "sg_nouveau_pv", label: "Nouveau PV" }] },
    { group: "Impressions", items: [{ id: "sg_impressions", label: "Demandes d'impression" }, { id: "sg_historique_impressions", label: "Historique des impressions" }] },
    { group: "Communication interne", items: [{ id: "sg_notes", label: "Notes de service" }, { id: "sg_nouvelle_note", label: "Nouvelle note de service" }] },
    compteParametres(),
  ];
}
function monRhMenuItem(): MenuItem {
  return { id: "mon_rh", label: "Mon RH" };
}

function rhMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [
      monRhMenuItem(),
      { id: "dashboard", label: "Tableau de bord" },
      { id: "pilotage_equipe", label: "Pilotage équipe / ma file" },
      { id: "indicateurs", label: "Activité" },
      { id: "rh_alertes", label: "Alertes contrats & essais" },
      { id: "rh_rapports", label: "Rapports RH" },
    ] },
    { group: "Achats", items: [{ id: "expression_besoin", label: "Expression de besoin" }] },
    { group: "Employés", items: [
      { id: "rh_effectifs", label: "Effectifs par direction" },
      { id: "rh_dossiers", label: "Dossiers employés" },
      { id: "rh_nouveau_dossier", label: "Nouveau dossier employé" },
      { id: "rh_documents", label: "Documents employés" },
    ] },
    { group: "Recrutement", items: [
      { id: "rh_recrutement", label: "Candidats & pipeline" },
      { id: "rh_onboarding", label: "Onboarding" },
    ] },
    { group: "Contrats", items: [{ id: "rh_contrats", label: "Contrats de travail" }] },
    { group: "Congés & absences", items: [
      { id: "rh_absences", label: "Congés & absences" },
      { id: "rh_conges", label: "Demandes de congé" },
      { id: "rh_nouveau_conge", label: "Nouvelle demande de congé" },
    ] },
    { group: "Pointage", items: [{ id: "rh_pointage", label: "Pointage" }] },
    { group: "Comptes", items: [{ id: "demandes_mdp", label: "Demandes de mot de passe" }] },
    { group: "Performance", items: [{ id: "rh_performance", label: "Rapports de performance" }] },
    { group: "Paie", items: [{ id: "rh_paie", label: "Paie" }, { id: "rh_parametres", label: "Paramètres RH" }] },
    { group: "Impression", items: [{ id: "demande_impression", label: "Demande d'impression" }] },
    compteParametres(),
  ];
}

const DEFS: Record<string, { direction: Direction; menu: () => MenuGroup[] }> = {
  dg: { direction: "dg", menu: dgMenu },
  dga: { direction: "dg", menu: dgaMenu },
  administrateur: { direction: "dg", menu: administrateurMenu },
  achats: { direction: "achats", menu: achatsMenu },
  comptable: { direction: "comptable", menu: comptableMenu },
  controle: { direction: "controle", menu: controleMenu },
  commercial: { direction: "commercial", menu: commercialMenu },
  operations: { direction: "operations", menu: operationsMenu },
  /** Compte Transit : direction Opérations, menu limité aux écrans de chargement. */
  transitaire: { direction: "operations", menu: transitMenu },
  projets_marches: { direction: "projets_marches", menu: projetsMarchesMenu },
  secretariat_general: { direction: "secretariat_general", menu: secretariatGeneralMenu },
  rh: { direction: "rh", menu: rhMenu },
};

export const ROLE_KEYS = Object.keys(DEFS);
/** Roles that can be assigned to a DC Energy account in the administration screen. */
export const ROLES_DISPONIBLES = ROLE_KEYS;

const DEPARTMENT_BY_ROLE: Record<string, Department> = {
  achats: "achats",
  comptable: "comptabilite",
  comptabilite: "comptabilite",
  controle: "controle",
  commercial: "commercial",
  operations: "operations",
  directeur_operations: "operations",
  projets_marches: "projets_marches",
  secretariat_general: "secretariat_general",
  rh: "rh",
  transitaire: "operations",
};

function normalizedRole(roleBase: string) {
  if (roleBase === "comptabilite" || roleBase === "daf") return "comptable";
  if (roleBase === "directeur_operations") return "operations";
  // « transitaire » reste une clé de rôle (menu Transit) avec direction Opérations.
  return roleBase;
}

function withDemandeDecaissement(menu: MenuGroup[], role: string): MenuGroup[] {
  const canFollowOthers = new Set(["comptable", "controle", "dg", "dga", "administrateur"]).has(role);
  const items: MenuItem[] = [{ id: "demande_decaissement", label: "Demande de décaissement" }];
  if (canFollowOthers) {
    items.push({ id: "suivi_demandes_decaissement", label: "Suivi des demandes des autres", badge: "badge12" });
  }
  return [
    ...menu,
    { group: "Urgences", items },
  ];
}

export function buildRole(
  roleBase: string,
  person?: string | null,
  initials?: string | null,
  assignments?: {
    department?: Department | null;
    positionLevel?: PositionLevel | null;
    managerId?: string | null;
    scope?: string | null;
  },
): RoleInfo | null {
  const key = normalizedRole(roleBase);
  const def = DEFS[key];
  if (!def) return null;
  const [defaultPerson, defaultInitials] = PEOPLE[key] || ["Utilisateur", "U"];
  const positionLevel = assignments?.positionLevel
    || (key === "administrateur" ? "administrator" : key === "dg" || key === "dga" ? "executive" : roleBase === "transitaire" ? "specialist" : "employee");
  const rawDepartment = assignments?.department ?? DEPARTMENT_BY_ROLE[key] ?? null;
  const department = (rawDepartment === "transitaire" ? "operations" : rawDepartment) as Department | null;
  const menu = key === "administrateur" ? administrateurMenu() : def.menu();
  const executive = key === "dg" || key === "dga" || key === "administrateur";
  const finalMenu = assurerParametresCompte(
    withDemandeDecaissement(withOrdresDG(withMonRh(menuForPosition(menu, positionLevel, department)), key), key),
  );
  return {
    key,
    roleBase: key,
    direction: def.direction,
    label: `${DIRECTION_LABELS[key] || key} — ${POSITION_LABELS[positionLevel]} — DC Energy`,
    person: person || defaultPerson,
    initials: initials || defaultInitials,
    department,
    positionLevel,
    managerId: assignments?.managerId || null,
    scope: assignments?.scope || "DC Energy",
    menu: executive ? [...finalMenu, ...executiveDirectionGroups()] : finalMenu,
  };
}

/**
 * DG / DGA — accès à toutes les directions depuis la barre de navigation.
 * Chaque entrée porte un id « <direction>:<écran> » résolu dans la table de vues de cette direction.
 */
export const EXECUTIVE_DIRECTIONS: { dir: string; label: string; menu: () => MenuGroup[]; extra?: MenuItem[] }[] = [
  { dir: "achats", label: "Achats", menu: achatsMenu },
  { dir: "comptable", label: "Compta", menu: comptableMenu },
  { dir: "controle", label: "Contrôle", menu: controleMenu },
  { dir: "commercial", label: "Commercial", menu: commercialMenu },
  { dir: "operations", label: "Opérations", menu: operationsMenu, extra: [{ id: "transit_vue_dg", label: "Vue d'ensemble — Transit (DG)" }] },
  { dir: "projets_marches", label: "Projets", menu: projetsMarchesMenu, extra: [{ id: "pm_vue_dg", label: "Vue d'ensemble — Projets & Marchés (DG)" }, { id: "pm_financements", label: "Financements inter-filiales" }] },
  { dir: "secretariat_general", label: "SG", menu: secretariatGeneralMenu },
  { dir: "rh", label: "RH", menu: rhMenu },
];

const EXECUTIVE_SKIP_IDS = new Set(["parametres", "mon_rh", "demande_impression", "administration", "demandes_mdp"]);

export function executiveDirectionLabel(dir: string): string {
  return EXECUTIVE_DIRECTIONS.find((d) => d.dir === dir)?.label || dir;
}

function executiveDirectionGroups(): MenuGroup[] {
  const out: MenuGroup[] = [];
  for (const d of EXECUTIVE_DIRECTIONS) {
    const groups: MenuGroup[] = [];
    if (d.extra?.length) {
      groups.push({
        group: "Vue Direction Générale",
        dir: d.dir,
        // Préfixe comme les autres entrées pour que go() / resolveView restent cohérents en « agissant comme ».
        items: d.extra.map((i) => ({ ...i, id: `${d.dir}:${i.id}`, dir: d.dir })),
      });
    }
    for (const g of d.menu()) {
      const items = g.items
        .filter((i) => !EXECUTIVE_SKIP_IDS.has(i.id))
        .map((i) => ({ ...i, id: `${d.dir}:${i.id}`, dir: d.dir }));
      if (items.length) groups.push({ group: g.group, dir: d.dir, items });
    }
    out.push(...groups);
  }
  return out;
}

/** Chaque rôle voit les ordres / décisions de la Direction Générale qui le concernent. */
function withOrdresDG(menu: MenuGroup[], key: string): MenuGroup[] {
  if (key === "administrateur") return menu;
  const item: MenuItem = { id: "ordres_dg", label: key === "dg" || key === "dga" ? "Ordres donnés (traçabilité)" : "Ordres de la Direction Générale" };
  const pilotage = menu.find((g) => g.group === "Pilotage");
  if (pilotage) {
    return menu.map((g) => g === pilotage ? { ...g, items: [...g.items.filter((i) => i.id !== "ordres_dg"), item] } : g);
  }
  return [{ group: "Mon espace", items: [item] }, ...menu];
}

/** Ensure every role has Mon RH self-service in the sidebar. */
function withMonRh(menu: MenuGroup[]): MenuGroup[] {
  const has = menu.some((g) => g.items.some((i) => i.id === "mon_rh"));
  if (has) return menu;
  const pilotage = menu.find((g) => g.group === "Pilotage");
  if (pilotage) {
    return menu.map((g) => g === pilotage
      ? { ...g, items: [monRhMenuItem(), ...g.items.filter((i) => i.id !== "mon_rh")] }
      : g);
  }
  return [{ group: "Mon espace", items: [monRhMenuItem()] }, ...menu];
}

export function roleShortLabel(roleBase: string): string {
  return DIRECTION_LABELS[roleBase] || roleBase;
}

function menuForPosition(
  menu: MenuGroup[],
  positionLevel: PositionLevel,
  department: Department | null,
): MenuGroup[] {
  if (!department || !["director", "employee", "specialist"].includes(positionLevel)) return menu;

  const direction = department === "comptabilite" ? "comptable" : department;
  const gated = filterMenuForPosition(menu, positionLevel, direction);

  const homeItem: MenuItem = {
    id: "department_home",
    label: positionLevel === "director" ? "Vue de ma direction" : "Mon espace professionnel",
  };
  const pilotage = gated.find((group) => group.group === "Pilotage");
  if (pilotage) {
    return gated.map((group) => group === pilotage
      ? { ...group, items: [homeItem, ...group.items.filter((i) => i.id !== "department_home")] }
      : group);
  }
  return [{ group: "Mon département", items: [homeItem] }, ...gated];
}
