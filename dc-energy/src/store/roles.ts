import type { Department, PositionLevel } from "@/types/auth";

/*
 * DC Energy roles & navigation — the DC Energy variant of every direction menu of the original tool.
 * Badge keys map to the counters in app/badges.ts.
 */
export type BadgeKey = "badge" | "badge2" | "badge3" | "badge4" | "badge5" | "badge6" | "badge7" | "badge8" | "badge10";
export interface MenuItem { id: string; label: string; badge?: BadgeKey }
export interface MenuGroup { group: string; items: MenuItem[] }

export type Direction =
  | "dg" | "achats" | "comptable" | "controle" | "commercial" | "operations"
  | "projets_marches" | "secretariat_general" | "rh" | "transitaire";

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
      { id: "fournisseur_achat_a_valider", label: "Fournisseur à valider (> 10M)", badge: "badge7" },
      { id: "intentions_a_valider", label: "Intentions de commande SONAP" },
      { id: "commandes_a_valider", label: "Commandes clients à valider", badge: "badge2" },
      { id: "commandes_vue_ensemble", label: "Vue d'ensemble — Commandes clients" },
      { id: "deletion_requests", label: "Demandes de suppression" },
      { id: "appros_caisse", label: "Approvisionnements de caisse" },
      { id: "situation_caisse", label: "Situation de caisse" },
    ] },
    { group: "Achats", items: [{ id: "expression_besoin", label: "Expression de besoin" }, { id: "decaissement", label: "Décaissement" }] },
    { group: "Clients", items: [{ id: "contrats_signature", label: "Contrats à signer" }, { id: "gapd_signature", label: "Demandes GAPD à signer" }] },
    { group: "Ressources Humaines", items: [
      { id: "rh_effectifs", label: "Effectifs par direction" },
      { id: "rh_dossiers", label: "Dossiers employés" },
      { id: "employes_a_valider", label: "Dossiers employés à valider" },
      { id: "contrats_travail_a_valider", label: "Contrats de travail à valider" },
      { id: "conges_a_valider", label: "Congés à valider" },
    ] },
    { group: "Audit", items: [{ id: "audit_export", label: "Journal d'audit et exports" }, { id: "reporting_financier", label: "Rapports et analyse financière" }] },
    { group: "Procédures", items: [{ id: "procedure_achats", label: "Procédure Achats — vue complète" }, { id: "procedure_vente", label: "Procédure Vente — vue complète" }] },
    { group: "Administration", items: [{ id: "parametres", label: "Paramètres DC Energy" }] },
    { group: "Impression", items: [{ id: "demande_impression", label: "Demande d'impression" }] },
  ];
}
function dgaMenu(): MenuGroup[] {
  return [...dgMenu().filter((g) => g.group !== "Administration"), compteParametres()];
}
/** Full DG access + app configuration (see Paramètres). */
function administrateurMenu(): MenuGroup[] {
  const menus = [
    dgMenu(), achatsMenu(), comptableMenu(), controleMenu(), commercialMenu(),
    operationsMenu(), projetsMarchesMenu(), secretariatGeneralMenu(), rhMenu(), transitaireMenu(),
  ];
  const shortcutIds = new Set([
    "profils_clients", "fournisseurs", "nouvelle_commande_client", "intentions_commande",
    "achats_admin", "administration", "parametres",
  ]);
  const groups: MenuGroup[] = [];
  const seen = new Set<string>();
  for (const menu of menus) {
    for (const group of menu) {
      let destination = groups.find((candidate) => candidate.group === group.group);
      if (!destination) {
        destination = { group: group.group, items: [] };
        groups.push(destination);
      }
      for (const item of group.items) {
        if (seen.has(item.id) || shortcutIds.has(item.id)) continue;
        seen.add(item.id);
        destination.items.push(item);
      }
    }
  }
  groups.push(
    { group: "Saisie & référentiels", items: [
      { id: "profils_clients", label: "Créer un profil client" },
      { id: "fournisseurs", label: "Créer un fournisseur" },
      { id: "nouvelle_commande_client", label: "Nouvelle commande client" },
      { id: "intentions_commande", label: "Intentions de commande SONAP" },
      { id: "achats_admin", label: "Achats — sélectionner un fournisseur" },
    ] },
    { group: "Comptes & accès", items: [{ id: "administration", label: "Gérer les comptes et la hiérarchie" }, { id: "demandes_mdp", label: "Demandes de mot de passe" }] },
    { group: "Administration", items: [{ id: "parametres", label: "Paramètres et configuration" }] },
  );
  return groups;
}
function compteParametres(): MenuGroup {
  return { group: "Compte", items: [{ id: "parametres", label: "Paramètres" }] };
}
function achatsMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [{ id: "dashboard", label: "Tableau de bord" }, { id: "attente", label: "Demandes d'achat", badge: "badge" }] },
    { group: "Historique", items: [
      { id: "da_supprimees", label: "Demandes d'achat supprimées" },
      { id: "export", label: "Export Excel complet" },
    ] },
    { group: "Achats", items: [
      { id: "expression_besoin", label: "Expression de besoin" }, { id: "decaissement", label: "Décaissement" },
      { id: "locaux", label: "Achats locaux" }, { id: "internationaux", label: "Achats internationaux" }, { id: "bc", label: "Bons de commande" },
      { id: "paiements_justificatif", label: "Factures à fournir (retour Comptabilité)", badge: "badge10" },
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
    { group: "Pilotage", items: [{ id: "dashboard", label: "Tableau de bord" }, { id: "attente", label: "Autorisations de paiement", badge: "badge" }, { id: "eb_projets_marches", label: "Expressions — Projets & Marchés", badge: "badge4" }] },
    { group: "Caisse", items: [
      { id: "caisse_journal", label: "Caisse — solde & journal" },
      { id: "appros_caisse", label: "Demandes d'approvisionnement" },
    ] },
    historiqueMenu(),
    stockConsultMenu(),
    { group: "Achats", items: [
      { id: "expression_besoin", label: "Expression de besoin" }, { id: "decaissement", label: "Décaissement" },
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
      { id: "recouvrement_consult", label: "Encaissements & recouvrement (consultation)" },
      { id: "commandes_clients_seuil", label: "Commandes — seuil de créance", badge: "badge3" },
      { id: "profils_clients", label: "Profils clients" },
    ] },
    { group: "Banque et Caisse", items: [
      { id: "cheques_fournisseurs", label: "Chèques fournisseurs" }, { id: "ordres_virement", label: "Ordres de virement" },
      { id: "cheques_clients", label: "Chèques clients" }, { id: "rapprochement_bancaire", label: "Rapprochement bancaire" },
    ] },
    { group: "Gestion frais financier", items: [
      { id: "gapd", label: "Gestion GAPD" }, { id: "structure_prix", label: "Structure des prix" }, { id: "reporting_financier", label: "Rapports et analyse financière" },
    ] },
    { group: "Facture structure des prix", items: [
      { id: "factures_transport", label: "Gestion facture transport" }, { id: "facture_sonap", label: "Gestion facture structure" }, { id: "decade_douane", label: "Gestion décade douane" },
    ] },
    { group: "Fournisseurs", items: [{ id: "fournisseurs_a_enregistrer", label: "Fournisseurs à enregistrer" }] },
    { group: "Exports", items: [{ id: "export", label: "Exports Excel" }] },
    { group: "Impression", items: [{ id: "demande_impression", label: "Demande d'impression" }] },
    compteParametres(),
  ];
}
function controleMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [{ id: "dashboard", label: "Tableau de bord" }, { id: "attente", label: "Dossiers à vérifier", badge: "badge" }] },
    { group: "Ventes", items: [{ id: "ventes_mois", label: "Ventes DC Energy du mois & soldes" }] },
    { group: "Caisses", items: [
      { id: "controle_caisses", label: "Contrôle des caisses" },
      { id: "appros_caisse", label: "Approvisionnements de caisse" },
    ] },
    historiqueMenu(),
    { group: "Achats", items: [
      { id: "expression_besoin", label: "Expression de besoin" }, { id: "decaissement", label: "Décaissement" },
      { id: "decaissement_a_verifier", label: "Décaissements à vérifier" }, { id: "fournisseur_achat_a_valider", label: "Sélection fournisseur à valider (> 10M)", badge: "badge6" },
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
      { id: "seuils_a_valider", label: "Dépassements de seuil de créance", badge: "badge5" },
      { id: "bc_a_viser", label: "Bons de commande à viser (carburant)", badge: "badge8" },
      { id: "rapprochements_a_valider", label: "Rapprochements bancaires à valider" },
    ] },
    { group: "Supervision Comptabilité", items: [{ id: "controle_cheques_virements", label: "Chèques & virements — consultation" }, { id: "controle_gapd", label: "GAPD — consultation" }] },
    { group: "Anti-fraude — Carburant", items: [
      { id: "stock_temps_reel", label: "Stock en temps réel" },
      { id: "gestion_stock_consult", label: "Gestion de stock & GAPD (Opérations)" },
      { id: "audit_fraude_carburant", label: "Audit & rapprochement du stock" },
    ] },
    { group: "Audit", items: [{ id: "conformite", label: "Rapports de conformité" }, { id: "audit_export", label: "Journal d'audit et exports" }] },
    { group: "Impression", items: [{ id: "demande_impression", label: "Demande d'impression" }] },
    compteParametres(),
  ];
}
function commercialMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [{ id: "dashboard", label: "Tableau de bord" }, { id: "attente", label: "Opportunités", badge: "badge" }] },
    { group: "Achats", items: [{ id: "expression_besoin", label: "Expression de besoin" }, { id: "decaissement", label: "Décaissement" }] },
    stockConsultMenu(),
    { group: "Commercial", items: [
      { id: "prospects", label: "Prospects & Clients" }, { id: "devis", label: "Devis & Offres" }, { id: "contrats", label: "Gestion des contrats" },
      { id: "commandes_clients", label: "Commandes clients", badge: "badge3" }, { id: "nouvelle_commande_client", label: "Nouvelle commande client" },
    ] },
    { group: "Clients", items: [
      { id: "bc_charges", label: "BC chargés par le transitaire" },
      { id: "profils_clients", label: "Profils clients" },
      { id: "recouvrement", label: "Encaissements / Recouvrement" },
    ] },
    { group: "Marketing", items: [{ id: "campagnes", label: "Campagnes" }, { id: "contenus", label: "Contenus & Communication" }] },
    { group: "Exports", items: [{ id: "export", label: "Exports Excel" }] },
    { group: "Impression", items: [{ id: "demande_impression", label: "Demande d'impression" }] },
    compteParametres(),
  ];
}
function operationsMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [{ id: "dashboard", label: "Tableau de bord" }, { id: "attente", label: "Commandes à prendre en charge", badge: "badge" }] },
    { group: "Achats", items: [{ id: "expression_besoin", label: "Expression de besoin" }, { id: "decaissement", label: "Décaissement" }] },
    { group: "Traitement", items: [{ id: "encours", label: "Commandes en cours" }, { id: "bl", label: "Bons de livraison (BL)" }, { id: "suivi_bl", label: "Suivi BL" }] },
    { group: "Stock", items: [{ id: "gestion_stock", label: "Gestion de stock" }, { id: "intentions_commande", label: "Intentions de commande" }] },
    { group: "Exports", items: [{ id: "export", label: "Exports Excel" }] },
    { group: "Impression", items: [{ id: "demande_impression", label: "Demande d'impression" }] },
    compteParametres(),
  ];
}
function projetsMarchesMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [{ id: "dashboard", label: "Tableau de bord" }, { id: "indicateurs", label: "Activité" }] },
    { group: "Achats", items: [{ id: "pm_expression_besoin", label: "Expression de besoin" }, { id: "decaissement", label: "Décaissement" }] },
    { group: "Marchés", items: [
      { id: "pm_marches", label: "Registre des marchés" }, { id: "pm_nouveau_marche", label: "Nouveau marché" },
      { id: "pm_procedure_ao", label: "Gestion des appels d'offre" }, { id: "pm_dossiers_ao", label: "Préparation des appels d'offre" },
      { id: "pm_documents_admin", label: "Documents administratifs" },
    ] },
    { group: "Contrats", items: [{ id: "pm_contrats", label: "Gestion des contrats" }, { id: "pm_rentabilite", label: "Suivi de la rentabilité des AO" }] },
    { group: "Projets", items: [{ id: "pm_projets", label: "Projets d'extension" }, { id: "pm_nouveau_projet", label: "Nouveau projet" }] },
    { group: "Achats internationaux", items: [{ id: "intl_prix", label: "Recherches de prix à valider" }, { id: "intl_base_prix", label: "Base de prix" }] },
    { group: "Impression", items: [{ id: "demande_impression", label: "Demande d'impression" }] },
    compteParametres(),
  ];
}
function secretariatGeneralMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [{ id: "dashboard", label: "Tableau de bord" }, { id: "indicateurs", label: "Activité" }] },
    { group: "Achats", items: [{ id: "expression_besoin", label: "Expression de besoin" }] },
    { group: "Archivage", items: [{ id: "sg_archives", label: "Archives" }, { id: "sg_nouvelle_archive", label: "Nouvelle archive" }, { id: "sg_classeur", label: "Classeur intelligent" }] },
    { group: "Courrier", items: [{ id: "sg_courrier", label: "Courrier" }, { id: "sg_nouveau_courrier", label: "Nouveau courrier" }] },
    { group: "Réunions", items: [{ id: "sg_pv", label: "Procès-verbaux" }, { id: "sg_nouveau_pv", label: "Nouveau PV" }] },
    { group: "Impressions", items: [{ id: "sg_impressions", label: "Demandes d'impression" }, { id: "sg_historique_impressions", label: "Historique des impressions" }] },
    { group: "Communication interne", items: [{ id: "sg_notes", label: "Notes de service" }, { id: "sg_nouvelle_note", label: "Nouvelle note de service" }] },
    compteParametres(),
  ];
}
function transitaireMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [{ id: "dashboard", label: "Tableau de bord" }] },
    { group: "Chargements", items: [
      { id: "bons_a_charger", label: "Bons à charger" },
      { id: "bons_charges", label: "Bons déjà chargés" },
    ] },
    compteParametres(),
  ];
}
function rhMenu(): MenuGroup[] {
  return [
    { group: "Pilotage", items: [{ id: "dashboard", label: "Tableau de bord" }, { id: "indicateurs", label: "Activité" }] },
    { group: "Employés", items: [
      { id: "rh_effectifs", label: "Effectifs par direction" },
      { id: "rh_dossiers", label: "Dossiers employés" },
      { id: "rh_nouveau_dossier", label: "Nouveau dossier employé" },
    ] },
    { group: "Contrats", items: [{ id: "rh_contrats", label: "Contrats de travail" }] },
    { group: "Congés", items: [{ id: "rh_conges", label: "Demandes de congé" }, { id: "rh_nouveau_conge", label: "Nouvelle demande de congé" }] },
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
  projets_marches: { direction: "projets_marches", menu: projetsMarchesMenu },
  secretariat_general: { direction: "secretariat_general", menu: secretariatGeneralMenu },
  rh: { direction: "rh", menu: rhMenu },
  transitaire: { direction: "transitaire", menu: transitaireMenu },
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
  transitaire: "transitaire",
};

function normalizedRole(roleBase: string) {
  if (roleBase === "comptabilite" || roleBase === "daf") return "comptable";
  if (roleBase === "directeur_operations") return "operations";
  return roleBase;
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
    || (key === "administrateur" ? "administrator" : key === "dg" || key === "dga" ? "executive" : key === "transitaire" ? "specialist" : "employee");
  const department = assignments?.department ?? DEPARTMENT_BY_ROLE[key] ?? null;
  const menu = key === "administrateur" ? administrateurMenu() : def.menu();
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
    menu: menuForPosition(menu, positionLevel, department),
  };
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

  const homeItem: MenuItem = {
    id: "department_home",
    label: positionLevel === "director" ? "Vue de ma direction" : "Mon espace professionnel",
  };
  const pilotage = menu.find((group) => group.group === "Pilotage");
  if (pilotage) {
    return menu.map((group) => group === pilotage
      ? { ...group, items: [homeItem, ...group.items] }
      : group);
  }
  return [{ group: "Mon département", items: [homeItem] }, ...menu];
}
