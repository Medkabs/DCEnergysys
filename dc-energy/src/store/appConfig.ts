/*
 * Runtime app configuration — persisted in parametres_groupe (dce_app_config).
 * Defaults match lib/config constants; Administrateur can override.
 */
import { ENTREPRISE, GROS_CLIENT_SEUIL_LITRES, SEUIL_VALIDATION_FOURNISSEUR_ACHAT } from "@/lib/config";
import { DATA, commit, saveSetting } from "./data";

export type AppConfig = {
  seuilValidationFournisseur: number;
  grosClientSeuilLitres: number;
  stockAlerteGasoil: number;
  stockAlerteEssence: number;
  notifDecisions: boolean;
  notifMessagerie: boolean;
  rappelEcheanceJours: number;
  alerteDossierJours: number;
  /** Délai CI court (seuils / BC) — heures calendaires. */
  delaiCiCourtHeures: number;
  /** Délai CI standard (décaissements) — heures calendaires. */
  delaiCiStandardHeures: number;
  /** Délai CI long (RH, contrats, transporteurs, banque) — jours ouvrés. */
  delaiCiLongJours: number;
  /** Incidents transporteur à partir desquels alerte / rouge. */
  seuilIncidentsTransporteur: number;
  /** Criticité P×I minimale : Critique / Élevé / Moyen. */
  risqueCritiqueMin: number;
  risqueEleveMin: number;
  risqueMoyenMin: number;
  /** Longueur minimale de justification pour juger conforme un AP avec écart. */
  apJustificationEcartMin: number;
  /** Achats — délai max consultation fournisseurs (jours). */
  achatsConsultationJours: number;
  /** Achats — nombre minimum d'offres avant sélection. */
  achatsOffresMin: number;
  /** Achats — alerte DA sans mouvement (jours). */
  achatsDaInactiveJours: number;
  /** Commercial — remise maximale (%) sans co-visa direction. */
  commercialRemiseMaxPct: number;
  /** Commercial — plafond commande (GNF) sans co-visa directeur. */
  commercialPlafondCommande: number;
  /** Opérations — délai max prise en charge commande (heures). */
  opsPriseEnChargeHeures: number;
  /** Opérations — écart stock (L) déclenchant investigation auto. */
  opsEcartStockInvestigationLitres: number;
  /** Transitaire — SLA chargement citerne (heures). */
  transitChargementSlaHeures: number;
  /** Transitaire — alerte si bon en attente (jours). */
  transitAlerteAttenteJours: number;
  /** Transitaire — 1 = bloquer un n° BL déjà utilisé, 0 = autoriser. */
  transitBlDoublonBloque: number;
  /** Comptabilité — AP en attente comptable (jours) avant retard. */
  comptaApRetardJours: number;
  /** Comptabilité — plafond paiement exécutable par un employé (GNF). */
  comptaPlafondPaiementEmploye: number;
  /** Comptabilité — délai max entre deux rapprochements bancaires (jours). */
  comptaRapprochementJours: number;
  /** Comptabilité — facturation client attendue après chargement (jours). */
  comptaFactureRetardJours: number;
  fondsNonRecusJours: number;
  comptageCaisseJours: number;
  echeanceClientJours: number;
  congesAnnuelsJours: number;
  minutesRetardSeuil: number;
  /** RH — congé en attente (jours) avant retard. */
  rhCongeRetardJours: number;
  /** RH — alerte fin de contrat / essai (jours avant). */
  rhContratAlerteJours: number;
  conservationArchivesAnnees: number;
  copiesImpression: number;
  /** SG — SLA traitement impression (heures). */
  sgImpressionSlaHeures: number;
  /** SG — délai réponse courrier entrant (jours). */
  sgCourrierReponseJours: number;
  rappelSoumissionJours: number;
  /** Projets & Marchés — AO sans mouvement (jours). */
  pmAoInactiveJours: number;
  /** Projets & Marchés — alerte document admin avant expiration (jours). */
  pmDocExpireAlerteJours: number;
  delaiDouaneJours: number;
  entrepriseNomAffiche: string;
  entrepriseEmail: string;
  entrepriseTel: string;
};

export const APP_CONFIG_DEFAULTS: AppConfig = {
  seuilValidationFournisseur: SEUIL_VALIDATION_FOURNISSEUR_ACHAT,
  grosClientSeuilLitres: GROS_CLIENT_SEUIL_LITRES,
  stockAlerteGasoil: 100_000,
  stockAlerteEssence: 50_000,
  notifDecisions: true,
  notifMessagerie: true,
  rappelEcheanceJours: 7,
  alerteDossierJours: 2,
  delaiCiCourtHeures: 24,
  delaiCiStandardHeures: 48,
  delaiCiLongJours: 5,
  seuilIncidentsTransporteur: 3,
  risqueCritiqueMin: 15,
  risqueEleveMin: 8,
  risqueMoyenMin: 4,
  apJustificationEcartMin: 12,
  achatsConsultationJours: 7,
  achatsOffresMin: 2,
  achatsDaInactiveJours: 5,
  commercialRemiseMaxPct: 5,
  commercialPlafondCommande: 50_000_000,
  opsPriseEnChargeHeures: 24,
  opsEcartStockInvestigationLitres: 500,
  transitChargementSlaHeures: 12,
  transitAlerteAttenteJours: 2,
  transitBlDoublonBloque: 1,
  comptaApRetardJours: 3,
  comptaPlafondPaiementEmploye: 20_000_000,
  comptaRapprochementJours: 7,
  comptaFactureRetardJours: 5,
  fondsNonRecusJours: 7,
  comptageCaisseJours: 30,
  echeanceClientJours: 30,
  congesAnnuelsJours: 26,
  minutesRetardSeuil: 15,
  rhCongeRetardJours: 3,
  rhContratAlerteJours: 30,
  conservationArchivesAnnees: 10,
  copiesImpression: 2,
  sgImpressionSlaHeures: 24,
  sgCourrierReponseJours: 5,
  rappelSoumissionJours: 7,
  pmAoInactiveJours: 10,
  pmDocExpireAlerteJours: 30,
  delaiDouaneJours: 15,
  entrepriseNomAffiche: ENTREPRISE.nom,
  entrepriseEmail: ENTREPRISE.email,
  entrepriseTel: ENTREPRISE.tel,
};

export function getAppConfig(): AppConfig {
  const raw = (DATA.appConfig || {}) as Partial<AppConfig>;
  return {
    ...APP_CONFIG_DEFAULTS,
    ...raw,
  };
}

export function applyAppConfig(partial: Partial<AppConfig>) {
  const next = { ...getAppConfig(), ...partial };
  DATA.appConfig = next;
  commit();
  return next;
}

/** A waiting dossier is late once it has sat for the number of days set by Contrôle Interne. */
export function dossierEnRetard(jours: number) {
  const seuil = Math.max(1, Number(getAppConfig().alerteDossierJours) || 2);
  return (Number(jours) || 0) >= seuil;
}

export async function persistAppConfig(partial: Partial<AppConfig>) {
  const next = applyAppConfig(partial);
  const ok = await saveSetting("app_config", next);
  return ok;
}

/** Per-user UI prefs (local only — not shared). */
export type UserPrefs = {
  notifDecisions: boolean;
  notifMessagerie: boolean;
  densiteTableau: "confortable" | "compact";
  /** roleKey → tour already shown/skipped */
  tutorialTourDone?: Record<string, boolean>;
  /** roleKey → completed checklist step ids */
  tutorialChecklist?: Record<string, string[]>;
  /** Last guide version the account has seen. A newer version reopens the tour once. */
  tutorialTourVersion?: number;
};

const prefsKey = (profileId: string) => `dce_user_prefs__${profileId || "anon"}`;

export function loadUserPrefs(profileId: string): UserPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(prefsKey(profileId)) || "{}");
    return {
      notifDecisions: raw.notifDecisions !== false,
      notifMessagerie: raw.notifMessagerie !== false,
      densiteTableau: raw.densiteTableau === "compact" ? "compact" : "confortable",
      tutorialTourDone: raw.tutorialTourDone && typeof raw.tutorialTourDone === "object" ? raw.tutorialTourDone : {},
      tutorialChecklist: raw.tutorialChecklist && typeof raw.tutorialChecklist === "object" ? raw.tutorialChecklist : {},
      tutorialTourVersion: typeof raw.tutorialTourVersion === "number" ? raw.tutorialTourVersion : 0,
    };
  } catch {
    return { notifDecisions: true, notifMessagerie: true, densiteTableau: "confortable", tutorialTourDone: {}, tutorialChecklist: {}, tutorialTourVersion: 0 };
  }
}

export function saveUserPrefs(profileId: string, prefs: UserPrefs) {
  localStorage.setItem(prefsKey(profileId), JSON.stringify(prefs));
}
