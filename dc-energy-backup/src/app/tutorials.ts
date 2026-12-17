/**
 * In-app tutorials — first-login tour + permanent Aide content per role.
 */
import type { PositionLevel } from "@/types/auth";

export type TutorialStep = {
  id: string;
  title: string;
  body: string;
  /** Optional screen to open when the user clicks « Voir ». */
  view?: string;
};

export type RoleTutorial = {
  roleKey: string;
  title: string;
  tagline: string;
  steps: TutorialStep[];
  tips?: string[];
};

const COMMON_TIPS = [
  "Utilisez la loupe pour chercher un dossier par référence ou client.",
  "Le menu « + » regroupe tous les modules de votre rôle.",
  "Paramètres → Préférences pour relancer ce guide à tout moment.",
  "L'icône téléphone lance un appel vocal / vidéo, ou un appel de groupe (aussi depuis la Messagerie).",
];

const TUTORIALS: Record<string, RoleTutorial> = {
  dg: {
    roleKey: "dg",
    title: "Guide Direction Générale",
    tagline: "Décider, agir dans toutes les directions et faire apparaître vos ordres.",
    steps: [
      { id: "decisions", title: "Décisions en attente", body: "Ouvrez Décisions pour traiter DA, AP, décaissements (après Contrôle interne), commandes et suppressions.", view: "attente" },
      { id: "directions", title: "Barre de navigation par direction", body: "Achats, Compta, Contrôle, Commercial, Opérations, Projets, SG, RH : chaque onglet ouvre le menu complet de la direction. Vous pouvez faire tout ce qu'elle peut faire." },
      { id: "ordre", title: "Ordre du DG", body: "Quand vous lancez un processus ou prenez une décision, la direction concernée reçoit un message et une bannière « Ordre DG » : si elle est occupée, l'action est déjà faite ou ordonnée." },
      { id: "commandes", title: "Vue commandes", body: "Suivez toutes les commandes clients, quel que soit leur statut.", view: "commandes_vue_ensemble" },
      { id: "appel", title: "Appels", body: "L'icône téléphone du bandeau lance un appel ou un appel de groupe avec les autres rôles." },
    ],
    tips: ["Votre action est toujours signée « Ordre DG » pour les autres rôles.", ...COMMON_TIPS],
  },
  dga: {
    roleKey: "dga",
    title: "Guide Directeur Général Adjoint",
    tagline: "Même périmètre que le DG : décisions, accès à toutes les directions, ordres signés.",
    steps: [
      { id: "decisions", title: "Décisions", body: "Traitez les dossiers en attente de visa direction.", view: "attente" },
      { id: "directions", title: "Barre par direction", body: "Chaque onglet de direction ouvre son menu complet et permet d'agir comme ce rôle." },
      { id: "ordre", title: "Ordre DGA", body: "Vos actions sont affichées aux autres rôles comme émanant de la Direction Générale." },
      { id: "commandes", title: "Commandes", body: "Vue d'ensemble des commandes clients.", view: "commandes_vue_ensemble" },
    ],
    tips: COMMON_TIPS,
  },
  administrateur: {
    roleKey: "administrateur",
    title: "Guide Administrateur",
    tagline: "Comptes, hiérarchie et configuration de l'application.",
    steps: [
      { id: "comptes", title: "Comptes & accès", body: "Créez et rattachez les comptes aux directions et niveaux (directeur / employé).", view: "administration" },
      { id: "parametres", title: "Paramètres", body: "Configurez les seuils et délais métier (soumis au circuit de validation).", view: "parametres" },
      { id: "decisions", title: "Décisions", body: "Vous conservez aussi l'accès aux files de validation.", view: "attente" },
    ],
    tips: COMMON_TIPS,
  },
  achats: {
    roleKey: "achats",
    title: "Guide Achats",
    tagline: "Demandes d'achat, consultations et fournisseurs.",
    steps: [
      { id: "pilotage", title: "Pilotage équipe", body: "File des dossiers selon votre poste (directeur = tout le service).", view: "pilotage_equipe" },
      { id: "attente", title: "Demandes d'achat", body: "Suivez et faites avancer les DA locales et internationales.", view: "attente" },
      { id: "fournisseurs", title: "Fournisseurs", body: "Référentiel et contrats fournisseurs.", view: "fournisseurs" },
      { id: "eb", title: "Expression de besoin", body: "Saisissez un besoin pour lancer le circuit achat.", view: "expression_besoin" },
    ],
    tips: ["Le directeur Achats valide la structure ; l'employé traite ses dossiers.", ...COMMON_TIPS],
  },
  comptable: {
    roleKey: "comptable",
    title: "Guide Comptabilité",
    tagline: "Paiements, caisse, banque et rapprochement Excel.",
    steps: [
      { id: "ap", title: "Autorisations de paiement", body: "Traitez les AP en attente comptable.", view: "attente" },
      { id: "sorties", title: "Sorties d'argent", body: "Toute sortie (paiement, décaissement, caisse) passe par le Contrôle puis le DG/DGA avant exécution. Suivez l'état ici et resoumettez en cas de refus.", view: "sorties_suivi" },
      { id: "caisse", title: "Caisse", body: "Solde, journal et demandes d'approvisionnement.", view: "caisse_journal" },
      { id: "import", title: "Import Excel / Rapprochement", body: "Importez un Excel/CSV (Sage, banque…) et croisez avec les mouvements de l'app.", view: "rapprochement_bancaire" },
      { id: "tresorerie", title: "Trésorerie", body: "Position de trésorerie et reporting (Chef Comptable).", view: "tresorerie" },
    ],
    tips: [
      "Chef Comptable : reporting, structure des prix, restes à payer.",
      "Comptable : opérationnel AP, chèques, encaissements, import Excel.",
      ...COMMON_TIPS,
    ],
  },
  controle: {
    roleKey: "controle",
    title: "Guide Contrôle Interne",
    tagline: "Visa, conformité, anomalies et rapprochements.",
    steps: [
      { id: "attente", title: "À vérifier", body: "File des dossiers à viser (DA, AP, décaissements…).", view: "attente" },
      { id: "sorties", title: "Sorties d'argent à vérifier", body: "Visez ou refusez (motif obligatoire) chaque sortie d'argent préparée par la Comptabilité : le DG/DGA ne peut valider qu'après votre visa.", view: "sorties_a_verifier" },
      { id: "anomalies", title: "Anomalies", body: "Signalez et suivez les écarts de conformité.", view: "anomalies" },
      { id: "rapp", title: "Rapprochements", body: "Validez les imports Excel transmis par la Comptabilité.", view: "rapprochements_a_valider" },
      { id: "audit", title: "Audit", body: "Journal d'audit et exports.", view: "audit_export" },
    ],
    tips: ["Séparation des tâches : ne validez pas un dossier que vous avez créé.", ...COMMON_TIPS],
  },
  commercial: {
    roleKey: "commercial",
    title: "Guide Commercial",
    tagline: "Pipeline, clients, devis et commandes.",
    steps: [
      { id: "pilotage", title: "Portefeuille", body: "Vos opportunités et dossiers selon le poste.", view: "pilotage_equipe" },
      { id: "clients", title: "Clients & prospects", body: "Profils clients et pipeline commercial.", view: "profils_clients" },
      { id: "commandes", title: "Commandes", body: "Création et suivi des commandes clients.", view: "commandes_clients" },
      { id: "attente", title: "Pipeline", body: "Devis, campagnes et dossiers en cours.", view: "attente" },
    ],
    tips: COMMON_TIPS,
  },
  operations: {
    roleKey: "operations",
    title: "Guide Opérations",
    tagline: "Prise en charge, BL, stock et livraisons.",
    steps: [
      { id: "attente", title: "À prendre", body: "Commandes en attente de prise en charge.", view: "attente" },
      { id: "encours", title: "En cours", body: "Dossiers opérationnels et bons de livraison.", view: "encours" },
      { id: "transit", title: "Menu Transit", body: "Bons à charger : saisissez BL, plaque, chauffeur, téléphone puis « Chargé ». Suivez la file et les retards SLA.", view: "bons_a_charger" },
      { id: "charges", title: "Bons déjà chargés", body: "Citernes en route ou livrées.", view: "bons_charges" },
      { id: "stock", title: "Stock", body: "Gestion de stock carburant et GAPD.", view: "gestion_stock" },
    ],
    tips: ["Le Transit fait partie des Opérations : chargement (Chargé) puis livraison (BL).", ...COMMON_TIPS],
  },
  projets_marches: {
    roleKey: "projets_marches",
    title: "Guide Projets & Marchés",
    tagline: "Marchés, AO et suivi de projets par étapes.",
    steps: [
      { id: "pilotage", title: "Pilotage AO", body: "Échéances AO, docs et projets en retard.", view: "pilotage_equipe" },
      { id: "marches", title: "Registre des marchés", body: "Tous les marchés et leur statut.", view: "pm_marches" },
      { id: "projets", title: "Suivi projets (étapes)", body: "Cochez les étapes terminées ; le directeur structure et assigne.", view: "pm_projets" },
      { id: "ao", title: "Appels d'offre", body: "Procédures AO de bout en bout.", view: "pm_procedure_ao" },
    ],
    tips: [
      "Directeur : créer projet/marché, template de phases, assignation, rentabilité.",
      "Employé : cocher les étapes et avancer l'avancement.",
      ...COMMON_TIPS,
    ],
  },
  secretariat_general: {
    roleKey: "secretariat_general",
    title: "Guide Secrétariat Général",
    tagline: "Courrier, archives, impressions et notes.",
    steps: [
      { id: "file", title: "File impressions / courrier", body: "Priorités du jour.", view: "pilotage_equipe" },
      { id: "courrier", title: "Courrier", body: "Enregistrement et suivi du courrier.", view: "sg_courrier" },
      { id: "archives", title: "Archives", body: "Classement et consultation des archives.", view: "sg_archives" },
      { id: "impressions", title: "Impressions", body: "Demandes d'impression à traiter.", view: "sg_impressions" },
    ],
    tips: COMMON_TIPS,
  },
  rh: {
    roleKey: "rh",
    title: "Guide Ressources Humaines",
    tagline: "Dossiers employés, congés, contrats et paie.",
    steps: [
      { id: "pilotage", title: "Pilotage RH", body: "Congés en attente, alertes contrats, dossiers.", view: "pilotage_equipe" },
      { id: "dossiers", title: "Dossiers employés", body: "Création et suivi des dossiers.", view: "rh_dossiers" },
      { id: "conges", title: "Congés", body: "Demandes de congé et absences.", view: "rh_conges" },
      { id: "alertes", title: "Alertes contrats", body: "Fins de contrat / essai à surveiller.", view: "rh_alertes" },
    ],
    tips: ["Directeur RH : paie, paramètres et rapports. Employé : dossiers et pointage opérationnels.", ...COMMON_TIPS],
  },
};

const FALLBACK: RoleTutorial = {
  roleKey: "default",
  title: "Guide DC Energy",
  tagline: "Prise en main de votre espace.",
  steps: [
    { id: "dash", title: "Tableau de bord", body: "Votre point d'entrée : indicateurs et raccourcis.", view: "dashboard" },
    { id: "menu", title: "Navigation", body: "Les onglets du haut et le menu « + » donnent accès à vos modules." },
    { id: "aide", title: "Aide", body: "Rouvrez ce guide à tout moment via l'icône Aide ou Paramètres." },
  ],
  tips: COMMON_TIPS,
};

export function tutorialForRole(roleKey?: string | null, positionLevel?: PositionLevel | null): RoleTutorial {
  const key = roleKey || "default";
  const base = TUTORIALS[key] || FALLBACK;
  // Light personalization for director vs employee labels in tips already covered;
  // keep same steps, optionally tweak tagline.
  if (positionLevel === "director" || positionLevel === "executive" || positionLevel === "administrator") {
    return base;
  }
  if (positionLevel === "employee" || positionLevel === "specialist") {
    return {
      ...base,
      tagline: `${base.tagline} (poste collaborateur — actions selon votre périmètre).`,
    };
  }
  return base;
}

export function allTutorialRoleKeys(): string[] {
  return Object.keys(TUTORIALS);
}
