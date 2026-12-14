import { sb } from "@/lib/db";

export type TableAvecVisas =
  | "autorisations_paiement"
  | "commandes_clients"
  | "conges"
  | "contrats"
  | "contrats_travail"
  | "decaissements"
  | "demandes_achat"
  | "employes"
  | "fournisseurs_transport"
  | "gapd_dossiers"
  | "intentions_commande"
  | "rapprochements_bancaires";

export interface VisaDefinition {
  key: string;
  label: string;
  columns: string[];
  signataireColumn: string;
}

export const VISAS_PAR_TABLE: Record<TableAvecVisas, VisaDefinition[]> = {
  commandes_clients: [
    {
      key: "controle",
      label: "Visa Contrôle",
      columns: ["controle_valide_par", "controle_valide_le"],
      signataireColumn: "controle_valide_par",
    },
    {
      key: "controle_seuil",
      label: "Visa Contrôle (Seuil)",
      columns: ["controle_seuil_valide_par", "controle_seuil_valide_le"],
      signataireColumn: "controle_seuil_valide_par",
    },
    {
      key: "comptable_seuil",
      label: "Visa Comptabilité (Seuil)",
      columns: ["comptable_seuil_valide_par", "comptable_seuil_valide_le"],
      signataireColumn: "comptable_seuil_valide_par",
    },
    {
      key: "bc",
      label: "Visa Bon de Commande",
      columns: ["bc_vise_par", "bc_vise_le"],
      signataireColumn: "bc_vise_par",
    },
    {
      key: "dg_dga",
      label: "Validation DG / DGA",
      columns: ["valide_par_dg_dga", "valide_par_dg_dga_le"],
      signataireColumn: "valide_par_dg_dga",
    },
  ],
  autorisations_paiement: [
    {
      key: "decision_autorisee",
      label: "Autorisation DG / DGA",
      columns: [
        "decision_autorisee",
        "decision_autorisee_par",
        "decision_autorisee_profil",
        "decision_autorisee_le",
      ],
      signataireColumn: "decision_autorisee_par",
    },
    {
      key: "decision_confirmee",
      label: "Confirmation DG / DGA",
      columns: [
        "decision_confirmee_par",
        "decision_confirmee_profil",
        "decision_confirmee_le",
      ],
      signataireColumn: "decision_confirmee_par",
    },
  ],
  conges: [
    {
      key: "controle",
      label: "Visa Contrôle",
      columns: ["controle_valide_par", "controle_valide_le"],
      signataireColumn: "controle_valide_par",
    },
    {
      key: "dg",
      label: "Validation DG",
      columns: ["valide_par_dg", "date_validation"],
      signataireColumn: "valide_par_dg",
    },
  ],
  contrats: [
    {
      key: "controle",
      label: "Visa Contrôle",
      columns: ["controle_valide_par", "controle_valide_le"],
      signataireColumn: "controle_valide_par",
    },
    {
      key: "dg",
      label: "Signature DG",
      columns: ["dg_signe_par", "dg_signe_le"],
      signataireColumn: "dg_signe_par",
    },
  ],
  contrats_travail: [
    {
      key: "controle",
      label: "Visa Contrôle",
      columns: ["controle_valide_par", "controle_valide_le"],
      signataireColumn: "controle_valide_par",
    },
    {
      key: "dg",
      label: "Validation DG",
      columns: ["valide_par_dg", "date_validation_dg"],
      signataireColumn: "valide_par_dg",
    },
  ],
  decaissements: [
    {
      key: "comptable_confirme",
      label: "Confirmation Comptable",
      columns: ["comptable_confirme_par", "comptable_confirme_le"],
      signataireColumn: "comptable_confirme_par",
    },
    {
      key: "montant_renseigne",
      label: "Visa Montant Comptabilité",
      columns: ["montant_renseigne_par", "montant_renseigne_le"],
      signataireColumn: "montant_renseigne_par",
    },
    {
      key: "controle",
      label: "Vérification Contrôle",
      columns: ["controle_verifie_par", "controle_verifie_le"],
      signataireColumn: "controle_verifie_par",
    },
    {
      key: "dg",
      label: "Validation DG",
      columns: ["dg_valide_par", "dg_valide_le"],
      signataireColumn: "dg_valide_par",
    },
    {
      key: "decaisse",
      label: "Visa Décaissement",
      columns: ["decaisse_par", "decaisse_le"],
      signataireColumn: "decaisse_par",
    },
  ],
  demandes_achat: [
    {
      key: "achats",
      label: "Validation Achats",
      columns: ["achats_valide_par", "achats_valide_le"],
      signataireColumn: "achats_valide_par",
    },
    {
      key: "fournisseur_propose",
      label: "Proposition Fournisseur",
      columns: ["fournisseur_propose_par", "fournisseur_propose_le"],
      signataireColumn: "fournisseur_propose_par",
    },
    {
      key: "controle_fournisseur",
      label: "Validation Fournisseur (Contrôle)",
      columns: ["controle_valide_fournisseur_par", "controle_valide_fournisseur_le"],
      signataireColumn: "controle_valide_fournisseur_par",
    },
    {
      key: "dg_confirme",
      label: "Confirmation DG",
      columns: ["dg_confirme_par", "dg_confirme_le"],
      signataireColumn: "dg_confirme_par",
    },
    {
      key: "decision_autorisee",
      label: "Autorisation DG / DGA",
      columns: [
        "decision_autorisee",
        "decision_autorisee_par",
        "decision_autorisee_profil",
        "decision_autorisee_le",
      ],
      signataireColumn: "decision_autorisee_par",
    },
    {
      key: "decision_confirmee",
      label: "Confirmation Décision DG / DGA",
      columns: [
        "decision_confirmee_par",
        "decision_confirmee_profil",
        "decision_confirmee_le",
      ],
      signataireColumn: "decision_confirmee_par",
    },
    {
      key: "bc_emis",
      label: "Émission BC",
      columns: ["bc_emis_par", "bc_emis_le"],
      signataireColumn: "bc_emis_par",
    },
    {
      key: "cloture",
      label: "Clôture Achats",
      columns: ["cloture_par", "cloture_le"],
      signataireColumn: "cloture_par",
    },
  ],
  employes: [
    {
      key: "controle",
      label: "Visa Contrôle",
      columns: ["controle_valide_par", "controle_valide_le"],
      signataireColumn: "controle_valide_par",
    },
    {
      key: "dg",
      label: "Validation DG",
      columns: ["valide_par_dg", "date_validation_dg"],
      signataireColumn: "valide_par_dg",
    },
  ],
  fournisseurs_transport: [
    {
      key: "controle",
      label: "Visa Contrôle",
      columns: ["controle_valide_par", "controle_valide_le"],
      signataireColumn: "controle_valide_par",
    },
    {
      key: "comptable",
      label: "Enregistrement Comptable",
      columns: ["comptable_enregistre_par", "comptable_enregistre_le"],
      signataireColumn: "comptable_enregistre_par",
    },
  ],
  gapd_dossiers: [
    {
      key: "dg",
      label: "Signature DG",
      columns: ["dg_signe_par"],
      signataireColumn: "dg_signe_par",
    },
  ],
  intentions_commande: [
    {
      key: "dg",
      label: "Validation DG",
      columns: ["dg_valide_par", "dg_valide_le"],
      signataireColumn: "dg_valide_par",
    },
  ],
  rapprochements_bancaires: [
    {
      key: "controle",
      label: "Vérification Contrôle",
      columns: ["controle_verifie_par", "controle_verifie_le"],
      signataireColumn: "controle_verifie_par",
    },
  ],
};

export interface ReouvrirVisaParams {
  tableName: TableAvecVisas;
  enregistrementId: string;
  colonnes: string[];
  motif: string;
}

export async function reouvrirVisaEnregistrement({
  tableName,
  enregistrementId,
  colonnes,
  motif,
}: ReouvrirVisaParams) {
  const motifClean = motif.trim();
  if (motifClean.length < 10) {
    throw new Error("Le motif doit contenir au moins 10 caractères.");
  }

  const { data, error } = await sb.rpc("corriger_visa_enregistrement", {
    p_table_name: tableName,
    p_enregistrement_id: enregistrementId,
    p_colonnes: colonnes,
    p_motif: motifClean,
  });

  if (error) {
    throw new Error(error.message || "Impossible de réouvrir le visa.");
  }

  return data;
}

