/**
 * In-app tutorials — first-login tour + permanent Aide content per role.
 * Bump TUTORIAL_VERSION when the guide content changes so each account sees the new tour once.
 */
import type { PositionLevel } from "@/types/auth";

export const TUTORIAL_VERSION = 2;

export type TutorialStep = {
  id: string;
  title: string;
  body: string;
  /** Optional screen to open when the user clicks « Ouvrir l'écran ». */
  view?: string;
  /** When set, the step is shown only to that audience. */
  audience?: "director" | "employee";
};

export type RoleTutorial = {
  roleKey: string;
  title: string;
  tagline: string;
  steps: TutorialStep[];
  tips?: string[];
};

const COMMON_TIPS = [
  "La loupe (ou Ctrl/Cmd + K) cherche un dossier par référence, client ou écran.",
  "Les onglets du haut sont les files du jour. Le bouton « + » ouvre tous les modules de votre rôle.",
  "La cloche contient les notifications et les alertes. La messagerie sert uniquement aux messages écrits par une personne.",
  "L'icône téléphone lance un appel vocal, vidéo ou de groupe, y compris depuis la Messagerie.",
  "Paramètres → Préférences → Relancer le guide de mon rôle pour revoir cette visite.",
];

const OUTILS: TutorialStep = {
  id: "outils",
  title: "Notifications, messages et appels",
  body: "Les alertes de circuit (commande, paiement, ordre de la Direction Générale) arrivent dans les notifications. La messagerie ne garde que les messages écrits par un collègue. Depuis le bandeau, vous pouvez aussi chercher un dossier, changer le thème, et appeler un ou plusieurs comptes.",
};

const MON_RH: TutorialStep = {
  id: "mon_rh",
  title: "Mon RH",
  body: "Mon RH est votre espace personnel : pointage, congés et informations de votre dossier. Une demande de congé part ensuite vers les RH, le Contrôle interne et la Direction Générale selon le circuit.",
  view: "mon_rh",
};

const BESOIN: TutorialStep = {
  id: "besoin",
  title: "Expression de besoin et décaissement",
  body: "Expression de besoin lance un achat pour votre direction : décrivez le besoin, le montant et les pièces. Décaissement sert à demander une sortie d'argent. La demande suit ensuite Achats ou Comptabilité, le Contrôle interne, puis le DG/DGA avant exécution.",
  view: "expression_besoin",
};

const ORDRES: TutorialStep = {
  id: "ordres",
  title: "Ordres de la Direction Générale",
  body: "Quand le DG ou le DGA agit ou décide, votre direction reçoit une notification et une bannière « Ordre DG ». Ouvrez Ordres de la Direction Générale, puis « Voir le dossier » pour arriver sur l'écran concerné. Ces ordres ne sont pas des messages de chat.",
  view: "ordres_dg",
};

const IMPRESSION: TutorialStep = {
  id: "impression",
  title: "Demande d'impression",
  body: "Demande d'impression envoie un document au Secrétariat Général. Vous suivez la demande jusqu'à ce qu'elle soit traitée.",
  view: "demande_impression",
};

function directorScope(label: string): TutorialStep {
  return {
    id: "perimetre",
    title: "Votre périmètre de directeur",
    audience: "director",
    body: `En tant que ${label}, vous voyez les dossiers de toute votre direction, pas seulement les vôtres. Pilotage équipe montre la file de chaque collaborateur. Les actions réservées au directeur (structure, exports, paramètres de la direction) restent disponibles dans votre menu.`,
    view: "pilotage_equipe",
  };
}

function employeeScope(): TutorialStep {
  return {
    id: "perimetre",
    title: "Votre périmètre",
    audience: "employee",
    body: "Vous voyez vos dossiers, ceux qui vous sont assignés, et les dossiers encore non assignés. Le directeur de votre direction voit l'ensemble du service. Certaines actions de structure restent réservées au directeur : l'application vous le signale si vous tentez l'une d'elles.",
    view: "pilotage_equipe",
  };
}

const TUTORIALS: Record<string, RoleTutorial> = {
  dg: {
    roleKey: "dg",
    title: "Guide Direction Générale",
    tagline: "Décider, signer, et agir dans chaque direction. Vos actions sont tracées comme ordre DG.",
    steps: [
      { id: "dashboard", title: "Tableau de bord", body: "Le tableau de bord résume les décisions en attente, la caisse, les commandes et les points d'attention. Les chiffres ouvrent la file correspondante.", view: "dashboard" },
      { id: "decisions", title: "File des décisions", body: "Décisions regroupe tout ce qui attend votre visa : demandes d'achat, autorisations de paiement, décaissements, sorties d'argent déjà visées par le Contrôle interne, fournisseurs au-dessus du seuil, intentions SONAP, commandes clients, suppressions, approvisionnements de caisse, dossiers employés, contrats de travail et congés.", view: "attente" },
      { id: "achats_decision", title: "Achats et paiements", body: "Confirmez une demande d'achat, autorisez un paiement, validez un décaissement. Une sortie d'argent (chèque, virement, caisse) ne vous arrive qu'après le visa du Contrôle interne. Un refus doit porter un motif : le dossier revient à celui qui l'a préparé.", view: "sorties_a_valider" },
      { id: "commandes", title: "Commandes clients", body: "Une commande validée par le Commercial passe par la Comptabilité pour le seuil de créance. Si le seuil est dépassé, la Comptabilité justifie, puis vous validez. Votre validation envoie la commande aux Opérations pour prise en charge. La vue d'ensemble montre toutes les commandes, quel que soit leur statut.", view: "commandes_a_valider" },
      { id: "signatures", title: "Contrats, GAPD et caisse", body: "Signez les contrats clients et les demandes GAPD. Situation de caisse montre le solde. Approvisionnements de caisse : vous décidez d'alimenter la caisse après la demande de la Comptabilité.", view: "situation_caisse" },
      { id: "directions", title: "Agir dans une direction", body: "Les onglets Achats, Compta, Contrôle, Commercial, Opérations, Projets, SG et RH ouvrent le menu complet de cette direction. Vous pouvez y faire ce que le directeur peut faire. L'action est enregistrée comme ordre DG, et la direction concernée est notifiée.", view: "achats:attente" },
      { id: "rh", title: "Ressources humaines", body: "Consultez les effectifs et les dossiers. Validez les dossiers employés, les contrats de travail et les congés qui vous sont soumis.", view: "employes_a_valider" },
      { id: "stock", title: "Stock et audit", body: "Stock en temps réel et Gestion de stock & GAPD sont en consultation : les saisies restent aux Opérations. Journal d'audit, rapports financiers, trésorerie, procédure Achats et procédure Vente servent au contrôle de l'ensemble.", view: "stock_temps_reel" },
      { id: "ordres", title: "Ordres donnés", body: "Ordres donnés garde la trace de ce que vous avez lancé ou décidé pour une direction. La direction voit la même trace de son côté, avec un lien vers le dossier.", view: "ordres_dg" },
      { id: "parametres", title: "Paramètres", body: "Paramètres DC Energy fixe les seuils et délais. Une modification de configuration suit le circuit de visa entre DG, DGA et Contrôle interne avant d'être appliquée.", view: "parametres" },
      IMPRESSION,
      OUTILS,
    ],
    tips: ["Une décision refusée doit indiquer le motif, pour que le dossier puisse être corrigé et resoumis.", ...COMMON_TIPS],
  },
  dga: {
    roleKey: "dga",
    title: "Guide Directeur Général Adjoint",
    tagline: "Même périmètre de décision que le DG, avec les actions tracées comme ordre de la Direction Générale.",
    steps: [
      { id: "dashboard", title: "Tableau de bord", body: "Le tableau de bord montre les dossiers qui attendent un visa de direction, la caisse et les commandes.", view: "dashboard" },
      { id: "decisions", title: "File des décisions", body: "Décisions regroupe les demandes d'achat, autorisations de paiement, décaissements, sorties d'argent visées par le Contrôle interne, fournisseurs au-dessus du seuil, intentions SONAP, commandes clients, suppressions, caisse, dossiers employés, contrats de travail et congés.", view: "attente" },
      { id: "commandes", title: "Commandes clients", body: "Après le contrôle du seuil de créance par la Comptabilité, vous validez la commande. Si le seuil est dépassé, la justification comptable est déjà au dossier. Votre validation envoie la commande aux Opérations. La vue d'ensemble suit toutes les commandes.", view: "commandes_a_valider" },
      { id: "sorties", title: "Sorties d'argent et caisse", body: "Vous validez une sortie d'argent seulement après le visa du Contrôle interne. Vous signez aussi les contrats et les demandes GAPD, et vous décidez des approvisionnements de caisse.", view: "sorties_a_valider" },
      { id: "directions", title: "Agir dans une direction", body: "Chaque onglet de direction ouvre son menu complet. Vous agissez avec les droits du directeur de cette direction. L'action est tracée et la direction reçoit une notification.", view: "commercial:commandes_clients" },
      { id: "rh", title: "Validations RH", body: "Validez les dossiers employés, les contrats de travail et les congés soumis à la Direction Générale.", view: "conges_a_valider" },
      { id: "suivi", title: "Stock, audit et paramètres", body: "Le stock est en consultation. Journal d'audit, rapports financiers et trésorerie donnent la vue d'ensemble. Paramètres permet de proposer une configuration, soumise au circuit de visa.", view: "parametres" },
      { id: "ordres", title: "Ordres donnés", body: "La liste des ordres garde la trace de vos décisions pour chaque direction.", view: "ordres_dg" },
      IMPRESSION,
      OUTILS,
    ],
    tips: COMMON_TIPS,
  },
  administrateur: {
    roleKey: "administrateur",
    title: "Guide Administrateur",
    tagline: "Comptes, hiérarchie, configuration, et le même accès de décision que la Direction Générale.",
    steps: [
      { id: "comptes", title: "Comptes et hiérarchie", body: "Gérer les comptes et la hiérarchie crée un compte, le rattache à une direction, et fixe le niveau : directeur, employé ou spécialiste. Le niveau décide du périmètre des dossiers et des menus réservés au directeur.", view: "administration" },
      { id: "mdp", title: "Demandes de mot de passe", body: "Les demandes de réinitialisation arrivent dans Demandes de mot de passe. Traitez-les depuis cet écran. Le changement de votre propre mot de passe reste dans Paramètres.", view: "demandes_mdp" },
      { id: "decisions", title: "Décisions et directions", body: "Vous avez la file de décisions de la Direction Générale, la vue des commandes et la caisse. Les onglets de direction ouvrent le menu complet de chaque service, pour vérifier un circuit ou agir à sa place.", view: "attente" },
      { id: "saisie", title: "Saisie et référentiels", body: "Vous pouvez créer un profil client, un fournisseur, une commande client, une intention SONAP, et ouvrir la sélection de fournisseur des Achats.", view: "profils_clients" },
      { id: "parametres", title: "Paramètres et configuration", body: "Paramètres règle les seuils et délais métier. Une configuration proposée suit le circuit de visa avant application.", view: "parametres" },
      { id: "reset", title: "Réinitialisation des données", body: "Réinitialiser les données est réservé à la fin des tests. L'écran demande une confirmation explicite avant d'effacer.", view: "reset_donnees" },
      OUTILS,
    ],
    tips: ["Le niveau du compte (directeur ou employé) change ce que la personne voit. Vérifiez-le après chaque création.", ...COMMON_TIPS],
  },
  achats: {
    roleKey: "achats",
    title: "Guide Achats",
    tagline: "Besoins, demandes d'achat, fournisseurs, commandes et factures à payer.",
    steps: [
      { id: "dashboard", title: "Tableau de bord", body: "Le tableau de bord montre les demandes en cours, les justificatifs attendus et les factures transport à traiter.", view: "dashboard" },
      directorScope("directeur Achats"),
      employeeScope(),
      { id: "da", title: "Demandes d'achat", body: "Demandes d'achat est votre file. Une demande vient d'une expression de besoin. Vous la complétez, choisissez le circuit local ou international, et la faites avancer jusqu'au visa du Contrôle interne puis de la Direction Générale.", view: "attente" },
      { id: "circuits", title: "Achats locaux et internationaux", body: "Achats locaux et Achats internationaux séparent les deux circuits. Bons de commande suit les BC émis. Historique des achats retrouve les dossiers clos.", view: "locaux" },
      { id: "fournisseurs", title: "Fournisseurs et contrats", body: "Fournisseurs tient le référentiel. Un fournisseur au-dessus du seuil de validation part au Contrôle interne puis au DG/DGA. Gestion des contrats fournisseurs suit les engagements en cours.", view: "fournisseurs" },
      { id: "intl", title: "Circuit international", body: "Fournisseurs internationaux, recherches de prix, commandes et expéditions, factures reçues et base de prix couvrent l'achat à l'étranger. Le Contrôle interne vérifie ces dossiers avant la suite du circuit.", view: "intl_commandes" },
      { id: "justificatifs", title: "Factures à fournir", body: "Quand la Comptabilité a payé et demande la pièce, la facture apparaît dans Factures à fournir. Joignez le justificatif pour clore le retour.", view: "paiements_justificatif" },
      { id: "transport", title: "Factures transport", body: "Après livraison d'une commande client, la facture transport du fournisseur arrive ici. Le transport n'est pas facturé au client. Imprimez la facture, puis traitez le paiement lorsqu'elle est due.", view: "factures_transport" },
      BESOIN,
      { id: "decaissement", title: "Décaissement", body: "Une demande de décaissement part à la Comptabilité, puis au Contrôle interne et au DG/DGA. Suivez son statut depuis Décaissement.", view: "decaissement" },
      { id: "historique", title: "Suppressions et export", audience: "director", body: "Demandes d'achat supprimées garde la trace des dossiers retirés. Export Excel complet sort le fichier de la direction.", view: "da_supprimees" },
      ORDRES,
      MON_RH,
      IMPRESSION,
      OUTILS,
    ],
    tips: ["Ne validez pas vous-même un dossier que le circuit réserve au Contrôle interne ou à la Direction Générale.", ...COMMON_TIPS],
  },
  comptable: {
    roleKey: "comptable",
    title: "Guide Comptabilité",
    tagline: "Paiements, caisse, banque, factures clients et contrôle du seuil de créance.",
    steps: [
      { id: "dashboard", title: "Tableau de bord", body: "Le tableau de bord montre les paiements à préparer, les décaissements, la caisse et les commandes en attente de contrôle du seuil.", view: "dashboard" },
      directorScope("Chef Comptable"),
      employeeScope(),
      { id: "seuil", title: "Seuil de créance", body: "Après validation du bon de commande par le Commercial, la commande arrive dans Commandes — seuil de créance. Sous le seuil, vous validez et elle part au DG/DGA. Au-dessus du seuil, une justification d'au moins 10 caractères est obligatoire, puis le DG/DGA décide. Le Contrôle interne ne valide plus ce dépassement.", view: "commandes_clients_seuil" },
      { id: "ap", title: "Autorisations de paiement", body: "Autorisations de paiement est la file des AP. Vous préparez le paiement. Il passe ensuite au Contrôle interne et au DG/DGA. Factures fournisseurs, paiements exécutés et restes à payer suivent ce qui est dû et ce qui est déjà réglé.", view: "attente" },
      { id: "decaissement", title: "Décaissements", body: "Confirmez le décaissement demandé par une direction, puis exécutez-le seulement après les visas. Les demandes supprimées restent consultables pour le Chef Comptable.", view: "decaissement_a_confirmer" },
      { id: "sorties", title: "Sorties d'argent", body: "Chèques fournisseurs, ordres de virement et sorties de caisse sont préparés ici. Chaque sortie part au Contrôle interne, puis au DG/DGA. Sorties d'argent — validation montre où en est chaque dossier. En cas de refus, corrigez et resoumettez.", view: "sorties_suivi" },
      { id: "caisse", title: "Caisse", body: "Caisse — solde et journal enregistre les mouvements. Une demande d'approvisionnement part à la Direction Générale. Le solde doit rester rapprochable avec le journal.", view: "caisse_journal" },
      { id: "banque", title: "Banque et rapprochement", body: "Chèques clients enregistre les chèques reçus. Import Excel / Rapprochement charge un relevé Sage, banque ou CSV et le croise avec les mouvements de l'application. Le Contrôle interne valide ensuite le rapprochement.", view: "rapprochement_bancaire" },
      { id: "clients", title: "Factures clients et encaissement", body: "Après livraison, la facture client est visible ici. Vous pouvez l'imprimer. Le transport n'est pas sur cette facture. L'encaissement reste verrouillé tant que le responsable commercial n'a pas enregistré le ou les chèques avec leur preuve. Le paiement peut être partiel. Ensuite vous validez l'encaissement après rapprochement bancaire, avec le reçu de la banque.", view: "factures_clients" },
      { id: "transport", title: "Factures transport", body: "La facture transport fournisseur est visible et imprimable. Son paiement se traite chez Achats. Elle n'est pas refacturée au client.", view: "factures_transport" },
      { id: "frais", title: "GAPD, prix et douane", body: "Gestion GAPD suit les garanties. Proformas, cautions et passifs, facture structure, prévision SONAP / SGP, décade douane et déclarations DA douane tiennent les frais et les échéances. Structure des prix et rapports financiers sont réservés au Chef Comptable.", view: "gapd" },
      { id: "fourn", title: "Fournisseurs à enregistrer", body: "Un fournisseur retenu par les Achats et validé arrive ici pour être enregistré dans la comptabilité avant paiement.", view: "fournisseurs_a_enregistrer" },
      { id: "eb_pm", title: "Expressions Projets et Marchés", body: "Les expressions de besoin de Projets et Marchés ont leur propre file, pour ne pas les mélanger avec les paiements courants.", view: "eb_projets_marches" },
      { id: "chef", title: "Pilotage du Chef Comptable", audience: "director", body: "Restes à payer, structure des prix, rapports financiers, garanties et export Excel sont dans votre menu de Chef Comptable. Vous voyez aussi la file de toute l'équipe.", view: "tresorerie" },
      BESOIN,
      ORDRES,
      MON_RH,
      IMPRESSION,
      OUTILS,
    ],
    tips: [
      "Chef Comptable : reporting, structure des prix, restes à payer, exports.",
      "Comptable : AP, chèques, caisse, seuil de créance, import Excel, factures.",
      ...COMMON_TIPS,
    ],
  },
  controle: {
    roleKey: "controle",
    title: "Guide Contrôle Interne",
    tagline: "Viser, refuser avec motif, et contrôler la conformité sans exécuter le paiement.",
    steps: [
      { id: "dashboard", title: "Tableau de bord", body: "Le tableau de bord montre le volume à vérifier, les anomalies et les retards.", view: "dashboard" },
      { id: "file", title: "File unique", body: "À vérifier ouvre une seule file : demandes d'achat, autorisations de paiement, décaissements, sorties d'argent, fournisseurs, contrats, dossiers employés, contrats de travail, congés, rapprochements, approvisionnements de caisse et dossiers internationaux. Dossier 360° rassemble les preuves d'un dossier.", view: "attente" },
      { id: "sorties", title: "Sorties d'argent", body: "Visez ou refusez chaque sortie préparée par la Comptabilité : chèque, virement ou caisse. Le motif est obligatoire en cas de refus. Le DG/DGA ne peut valider qu'après votre visa.", view: "sorties_a_verifier" },
      { id: "achats", title: "Achats et fournisseurs", body: "Vous visez les demandes d'achat, les autorisations de paiement, les décaissements et les fournisseurs. Un fournisseur au-dessus du seuil a sa propre file. Les fournisseurs et transporteurs s'évaluent aussi dans Évaluation fournisseurs.", view: "da_view" },
      { id: "intl", title: "Achats internationaux", body: "À vérifier / à valider, recherches de prix, fournisseurs, commandes, factures, base de prix et suppressions couvrent le circuit international avant qu'il continue.", view: "intl_a_verifier" },
      { id: "ventes", title: "Ventes et seuil", body: "Ventes du mois et soldes donne la position commerciale. Les dépassements de seuil de créance restent consultables, mais la décision actuelle appartient à la Comptabilité, qui justifie, puis au DG/DGA. Vous contrôlez aussi les contrats commerciaux avant signature.", view: "ventes_mois" },
      { id: "rh", title: "Visas RH", body: "Vous visez les dossiers employés, les contrats de travail et les congés avant la Direction Générale.", view: "employes_a_valider" },
      { id: "caisse", title: "Caisses et banque", body: "Contrôle des caisses et approvisionnements vérifient les mouvements d'espèces. Rapprochements bancaires à valider : vous validez l'import transmis par la Comptabilité. Chèques, virements et GAPD sont en consultation. Les GAPD validées ou rejetées par le DG, le DGA ou l'administrateur s'y lisent, sans bouton de décision.", view: "controle_caisses" },
      { id: "fraude", title: "Anti-fraude carburant", body: "Pilotage anti-fraude, stock en temps réel, gestion de stock en consultation, et audit de rapprochement du stock servent à comparer les chargements, les livraisons et le stock déclaré.", view: "antifraude_action" },
      { id: "anomalies", title: "Anomalies et risques", body: "Signalez une anomalie, suivez celles qui sont ouvertes, tenez la cartographie des risques, et ouvrez une investigation. Modifications après coup liste les dossiers changés après validation.", view: "anomalies" },
      { id: "audit", title: "Conformité et audit", body: "Rapports de conformité, échantillonnage mensuel, ségrégation des fonctions, et journal d'audit avec exports. Historique des validations et demandes supprimées gardent la trace.", view: "audit_export" },
      BESOIN,
      ORDRES,
      MON_RH,
      IMPRESSION,
      OUTILS,
    ],
    tips: ["Séparation des tâches : ne visez pas un dossier que vous avez créé. Un refus sans motif ne peut pas être renvoyé.", ...COMMON_TIPS],
  },
  commercial: {
    roleKey: "commercial",
    title: "Guide Commercial",
    tagline: "Clients, devis, commandes, factures et déclaration de paiement.",
    steps: [
      { id: "dashboard", title: "Tableau de bord", body: "Le tableau de bord montre le pipeline, les commandes en cours et les factures en attente de paiement.", view: "dashboard" },
      directorScope("directeur Commercial"),
      employeeScope(),
      { id: "clients", title: "Prospects et profils clients", body: "Prospects et Clients suit le portefeuille. Profils clients crée le client, son seuil de créance et ses conditions. Un client sans profil ne peut pas entrer correctement dans le circuit de commande.", view: "profils_clients" },
      { id: "pipeline", title: "Devis, contrats et opportunités", body: "Opportunités est la file commerciale. Devis et offres préparent la proposition. Gestion des contrats suit le contrat jusqu'à la signature de la Direction Générale.", view: "devis" },
      { id: "commande", title: "Nouvelle commande", body: "Nouvelle commande client crée le bon de commande. Après votre validation, la Comptabilité vérifie le seuil de créance. Si le seuil est dépassé, elle justifie et le DG/DGA décide. La commande n'arrive aux Opérations qu'après cette validation.", view: "nouvelle_commande_client" },
      { id: "suivi", title: "Suivi des commandes", body: "Commandes clients et Commandes en cours montrent où en est chaque dossier : seuil, validation DG, prise en charge, chargement, livraison. BC chargés indique les bons déjà chargés.", view: "commandes_en_cours" },
      { id: "facture", title: "Facture client", body: "Après livraison déclarée par les Opérations, la commande apparaît dans Commandes en cours. La facture porte le produit livré. Le transport n'est pas facturé au client. Le responsable commercial enregistre le ou les chèques reçus et joint la preuve physique. Le paiement peut être partiel.", view: "commandes_en_cours" },
      { id: "recouvrement", title: "Recouvrement et chèques", body: "Encaissements / Recouvrement suit les chèques enregistrés. La Comptabilité valide l'encaissement après rapprochement bancaire, avec le reçu de la banque. Un solde reste dû tant que la facture n'est pas entièrement réglée.", view: "recouvrement" },
      { id: "marketing", title: "Campagnes et contenus", audience: "director", body: "Campagnes et Contenus et communication sont réservés au directeur Commercial.", view: "campagnes" },
      { id: "stock", title: "Stock en consultation", body: "Stock en temps réel et Gestion de stock sont en lecture. Les saisies de chargement et de stock restent aux Opérations.", view: "stock_temps_reel" },
      BESOIN,
      ORDRES,
      MON_RH,
      IMPRESSION,
      OUTILS,
    ],
    tips: ["Enregistrez chaque chèque avec sa preuve physique. Sans ces pièces, la Comptabilité ne peut pas encaisser.", ...COMMON_TIPS],
  },
  operations: {
    roleKey: "operations",
    title: "Guide Opérations",
    tagline: "Prise en charge, chargement, livraison, stock et intentions SONAP.",
    steps: [
      { id: "dashboard", title: "Tableau de bord", body: "Le tableau de bord sépare les commandes à prendre en charge, celles encore en validation, et celles déjà en cours.", view: "dashboard" },
      directorScope("directeur des Opérations"),
      employeeScope(),
      { id: "attente", title: "Prendre en charge", body: "À prendre ne liste que les commandes déjà validées par le DG/DGA. Prendre en charge assigne le dossier et le passe en cours. Une commande encore au seuil ou chez le DG n'apparaît pas dans cette file.", view: "attente" },
      { id: "encours", title: "Commandes en cours", body: "En cours suit le dossier après prise en charge : citernes, préparation et avancement jusqu'au chargement.", view: "encours" },
      { id: "charger", title: "Bons à charger", body: "Pour chaque citerne, saisissez le numéro de BL, la plaque, le chauffeur et le téléphone, puis marquez Chargé. La file et les retards SLA sont dans File chargements. Tant que la citerne n'est pas chargée, elle reste à charger.", view: "bons_a_charger" },
      { id: "charges", title: "Bons chargés et livraison", body: "Bons déjà chargés montre les citernes en route ou livrées. Suivi BL et Bons de livraison suivent la livraison. Le journal des enlèvements garde la trace des sorties.", view: "bons_charges" },
      { id: "factures", title: "Après la livraison", body: "La livraison déclenche la facture client et la facture transport fournisseur. Le Commercial déclare ensuite le paiement du client. Achats traite la facture transport. Le transport n'est pas facturé au client.", view: "suivi_bl" },
      { id: "stock", title: "Stock", body: "Gestion de stock enregistre les mouvements de carburant et les GAPD liés. Un chargement sort du stock au passage Chargé. Les autres directions consultent ce stock sans le modifier.", view: "gestion_stock" },
      { id: "intentions", title: "Intentions de commande SONAP", body: "Intentions de commande prépare l'approvisionnement. L'intention part à la Direction Générale pour validation avant d'être engagée.", view: "intentions_commande" },
      BESOIN,
      ORDRES,
      MON_RH,
      IMPRESSION,
      OUTILS,
    ],
    tips: ["Le chargement fait partie des Opérations : Chargé, puis livraison et suivi du BL.", ...COMMON_TIPS],
  },
  transitaire: {
    roleKey: "transitaire",
    title: "Guide Transit",
    tagline: "Charger les citernes, suivre les délais, et marquer les bons chargés.",
    steps: [
      { id: "dashboard", title: "Tableau de bord Transit", body: "Le tableau de bord Transit montre les chargements du jour, les retards et la file SLA.", view: "transit_dashboard" },
      { id: "file", title: "File chargements", body: "File chargements / SLA liste les citernes à charger et celles qui dépassent le délai.", view: "transit_file" },
      { id: "charger", title: "Bons à charger", body: "Saisissez le BL, la plaque, le chauffeur et le téléphone, puis marquez Chargé. Sans ces informations, le bon ne passe pas en chargé.", view: "bons_a_charger" },
      { id: "charges", title: "Bons déjà chargés", body: "Bons déjà chargés suit les citernes en route et celles déjà livrées.", view: "bons_charges" },
      { id: "besoin", title: "Expression de besoin", body: "Expression de besoin sert à demander un achat pour le transit. La suite du circuit est faite par les Achats.", view: "expression_besoin" },
      ORDRES,
      MON_RH,
      IMPRESSION,
      OUTILS,
    ],
    tips: COMMON_TIPS,
  },
  projets_marches: {
    roleKey: "projets_marches",
    title: "Guide Projets et Marchés",
    tagline: "Marchés, appels d'offre, projets par étapes, contrats et financements.",
    steps: [
      { id: "dashboard", title: "Tableau de bord", body: "Le tableau de bord et Pilotage AO montrent les échéances, les dossiers incomplets et les projets en retard. Activité liste le mouvement récent.", view: "pilotage_equipe" },
      directorScope("directeur Projets et Marchés"),
      employeeScope(),
      { id: "marches", title: "Registre des marchés", body: "Le registre liste tous les marchés et leur statut. Nouveau marché, réservé au directeur, ouvre un marché et sa structure.", view: "pm_marches" },
      { id: "ao", title: "Appels d'offre", body: "Gestion des appels d'offre suit la procédure. Préparation des appels d'offre assemble le dossier. Documents administratifs garde les pièces exigées.", view: "pm_procedure_ao" },
      { id: "projets", title: "Suivi des projets", body: "Suivi projets montre les étapes. Cochez une étape lorsqu'elle est terminée : l'avancement se met à jour. Nouveau projet, réservé au directeur, crée le projet, ses phases et l'assignation.", view: "pm_projets" },
      { id: "contrats", title: "Contrats et rentabilité", body: "Gestion des contrats suit les engagements liés aux marchés. Suivi de la rentabilité des AO, réservé au directeur, compare le prévu et le réalisé.", view: "pm_contrats" },
      { id: "financements", title: "Financements", body: "Financements inter-filiales enregistre les mises à disposition entre entités et leur suivi.", view: "pm_financements" },
      { id: "prix", title: "Prix internationaux", body: "Recherches de prix à valider et Base de prix servent aux achats internationaux liés aux marchés.", view: "intl_prix" },
      BESOIN,
      ORDRES,
      MON_RH,
      IMPRESSION,
      OUTILS,
    ],
    tips: [
      "Directeur : créer un projet ou un marché, fixer les phases, assigner, suivre la rentabilité.",
      "Employé : préparer les dossiers et cocher les étapes terminées.",
      ...COMMON_TIPS,
    ],
  },
  secretariat_general: {
    roleKey: "secretariat_general",
    title: "Guide Secrétariat Général",
    tagline: "Courrier, archives, réunions, impressions et notes de service.",
    steps: [
      { id: "dashboard", title: "File du jour", body: "Le tableau de bord et File impressions / courrier montrent ce qui doit être traité aujourd'hui. Activité garde le mouvement récent.", view: "pilotage_equipe" },
      directorScope("Secrétaire Général"),
      employeeScope(),
      { id: "courrier", title: "Courrier", body: "Courrier enregistre les arrivées et les départs. Nouveau courrier crée la fiche : expéditeur, objet, date et suite donnée.", view: "sg_courrier" },
      { id: "archives", title: "Archives", body: "Archives classe les documents. Nouvelle archive crée la fiche. Classeur intelligent aide à retrouver une pièce déjà classée.", view: "sg_archives" },
      { id: "pv", title: "Réunions", body: "Procès-verbaux liste les réunions. Nouveau PV enregistre les présents, les décisions et les suites.", view: "sg_pv" },
      { id: "impressions", title: "Impressions", body: "Les autres directions envoient leurs demandes d'impression ici. Traitez la demande, puis retrouvez-la dans l'historique des impressions.", view: "sg_impressions" },
      { id: "notes", title: "Notes de service", audience: "director", body: "Notes de service et Nouvelle note sont réservées au Secrétaire Général. La note est diffusée en interne une fois rédigée.", view: "sg_notes" },
      { id: "besoin", title: "Expression de besoin", body: "Expression de besoin lance un achat pour le secrétariat. La suite est traitée par les Achats.", view: "expression_besoin" },
      ORDRES,
      MON_RH,
      OUTILS,
    ],
    tips: COMMON_TIPS,
  },
  rh: {
    roleKey: "rh",
    title: "Guide Ressources Humaines",
    tagline: "Dossiers, recrutement, contrats, congés, pointage et paie.",
    steps: [
      { id: "dashboard", title: "Tableau de bord", body: "Le tableau de bord montre les congés en attente, les alertes de contrat et les dossiers à compléter. Activité liste le mouvement récent.", view: "dashboard" },
      directorScope("Directeur RH"),
      employeeScope(),
      { id: "dossiers", title: "Dossiers employés", body: "Effectifs par direction, Dossiers employés et Nouveau dossier employé tiennent le registre. La fiche employé montre les documents, les dossiers encore entre ses mains, les tâches, la note et l'activité. Documents employés range les pièces.", view: "rh_dossiers" },
      { id: "recrutement", title: "Recrutement et onboarding", body: "Candidats et pipeline suit le recrutement. Onboarding suit l'arrivée jusqu'à ce que le dossier soit complet.", view: "rh_recrutement" },
      { id: "contrats", title: "Contrats et alertes", body: "Contrats de travail prépare le contrat. Il part ensuite au Contrôle interne puis à la Direction Générale. Alertes contrats et essais signale les fins de contrat et de période d'essai.", view: "rh_contrats" },
      { id: "conges", title: "Congés et absences", body: "Demandes de congé est la file à instruire. Nouvelle demande saisit un congé. Congés et absences donne la vue d'ensemble. Le visa suit le circuit Contrôle interne puis Direction Générale.", view: "rh_conges" },
      { id: "pointage", title: "Pointage et performance", body: "Pointage enregistre les présences. Rapports de performance consigne les évaluations.", view: "rh_pointage" },
      { id: "paie", title: "Paie et paramètres RH", audience: "director", body: "Paie, Paramètres RH et Rapports RH sont réservés au Directeur RH.", view: "rh_paie" },
      { id: "mdp", title: "Demandes de mot de passe", body: "Les demandes de mot de passe des comptes sont visibles ici pour suivi. Le traitement du compte lui-même reste dans le circuit prévu pour ces demandes.", view: "demandes_mdp" },
      { id: "besoin", title: "Expression de besoin", body: "Expression de besoin lance un achat pour les RH.", view: "expression_besoin" },
      ORDRES,
      MON_RH,
      IMPRESSION,
      OUTILS,
    ],
    tips: [
      "Directeur RH : paie, paramètres et rapports.",
      "Employé RH : dossiers, congés, pointage et documents.",
      ...COMMON_TIPS,
    ],
  },
};

const FALLBACK: RoleTutorial = {
  roleKey: "default",
  title: "Guide DC Energy",
  tagline: "Prise en main de votre espace.",
  steps: [
    { id: "dash", title: "Tableau de bord", body: "Votre point d'entrée : indicateurs et raccourcis.", view: "dashboard" },
    { id: "menu", title: "Navigation", body: "Les onglets du haut et le menu « + » donnent accès à vos modules." },
    OUTILS,
  ],
  tips: COMMON_TIPS,
};

function isDirectorLevel(level?: PositionLevel | null): boolean {
  return level === "director" || level === "executive" || level === "administrator";
}

export function tutorialForRole(roleKey?: string | null, positionLevel?: PositionLevel | null): RoleTutorial {
  const key = roleKey || "default";
  const base = TUTORIALS[key] || FALLBACK;
  const director = isDirectorLevel(positionLevel);
  const employee = positionLevel === "employee" || positionLevel === "specialist";
  const steps = base.steps.filter((step) => {
    if (step.audience === "director") return director || !employee;
    if (step.audience === "employee") return employee;
    return true;
  });
  if (employee) {
    return {
      ...base,
      steps,
      tagline: `${base.tagline} Poste collaborateur : vous agissez sur votre périmètre.`,
    };
  }
  return { ...base, steps };
}

export function allTutorialRoleKeys(): string[] {
  return Object.keys(TUTORIALS);
}
