/*
 * Runtime app configuration — persisted in parametres_groupe (dce_app_config).
 * Defaults match lib/config constants; Administrateur can override.
 */
import { ENTREPRISE, GROS_CLIENT_SEUIL_LITRES, SEUIL_VALIDATION_FOURNISSEUR_ACHAT } from "@/lib/config";
import { DATA, commit, saveSetting } from "./data";

export type AppConfig = {
  seuilEngagement: number;
  seuilValidationFournisseur: number;
  grosClientSeuilLitres: number;
  stockAlerteGasoil: number;
  stockAlerteEssence: number;
  notifDecisions: boolean;
  notifMessagerie: boolean;
  rappelEcheanceJours: number;
  alerteDossierJours: number;
  fondsNonRecusJours: number;
  comptageCaisseJours: number;
  echeanceClientJours: number;
  congesAnnuelsJours: number;
  minutesRetardSeuil: number;
  conservationArchivesAnnees: number;
  copiesImpression: number;
  rappelSoumissionJours: number;
  delaiDouaneJours: number;
  entrepriseNomAffiche: string;
  entrepriseEmail: string;
  entrepriseTel: string;
};

export const APP_CONFIG_DEFAULTS: AppConfig = {
  seuilEngagement: 80_000_000,
  seuilValidationFournisseur: SEUIL_VALIDATION_FOURNISSEUR_ACHAT,
  grosClientSeuilLitres: GROS_CLIENT_SEUIL_LITRES,
  stockAlerteGasoil: 100_000,
  stockAlerteEssence: 50_000,
  notifDecisions: true,
  notifMessagerie: true,
  rappelEcheanceJours: 7,
  alerteDossierJours: 2,
  fondsNonRecusJours: 7,
  comptageCaisseJours: 30,
  echeanceClientJours: 30,
  congesAnnuelsJours: 26,
  minutesRetardSeuil: 15,
  conservationArchivesAnnees: 10,
  copiesImpression: 2,
  rappelSoumissionJours: 7,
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
    seuilEngagement: Number(DATA.seuilEngagement) || Number(raw.seuilEngagement) || APP_CONFIG_DEFAULTS.seuilEngagement,
  };
}

export function applyAppConfig(partial: Partial<AppConfig>) {
  const next = { ...getAppConfig(), ...partial };
  DATA.appConfig = next;
  DATA.seuilEngagement = next.seuilEngagement;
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
};

const prefsKey = (profileId: string) => `dce_user_prefs__${profileId || "anon"}`;

export function loadUserPrefs(profileId: string): UserPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(prefsKey(profileId)) || "{}");
    return {
      notifDecisions: raw.notifDecisions !== false,
      notifMessagerie: raw.notifMessagerie !== false,
      densiteTableau: raw.densiteTableau === "compact" ? "compact" : "confortable",
    };
  } catch {
    return { notifDecisions: true, notifMessagerie: true, densiteTableau: "confortable" };
  }
}

export function saveUserPrefs(profileId: string, prefs: UserPrefs) {
  localStorage.setItem(prefsKey(profileId), JSON.stringify(prefs));
}
