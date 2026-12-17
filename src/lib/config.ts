/* Company identity and runtime configuration for the DC Energy management system. */

/** Value of the `filiale` column for every DC Energy record in the database. */
export const FILIALE = "DC Energy";
/** Value of `profiles.scope` for DC Energy accounts. */
export const SCOPE_KEY = "dcenergy";

export const ENTREPRISE = {
  nom: "DC Energy",
  raisonSociale: "DC ENERGY SARL",
  activite: "Distribution de produits pétroliers",
  siege: "Sans-Fil, Kaloum, Conakry - Rép. Guinée",
  rccm: "RCCM/GN.TCC.2024.B.14469",
  nif: "607836475",
  cle: "5L",
  capital: "1 000 000 000 GNF",
  email: "dcenergysarl@gmail.com",
  tel: "+224 610 09 17 69 / +224 620 66 32 10 / +224 626 14 97 53",
  bureau: "Siège DC Energy — Kaloum, Conakry",
};

/** Real DC Energy letterhead (A4 background) used on GAPD letters. */
export function publicAssetUrl(path: string): string {
  return `${import.meta.env.BASE_URL}${path.replace(/^\/+/, "")}`;
}

export const DC_ENERGY_LETTERHEAD_URL = publicAssetUrl("dc-energy-letterhead.jpg");
export function letterheadAbsoluteUrl(): string {
  return new URL(DC_ENERGY_LETTERHEAD_URL, window.location.origin).href;
}

export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL || "";
export const SUPABASE_ANON_KEY: string =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || "";

/** Business data is read and written only through Supabase. */
export const DATA_MODE = "supabase" as const;

/**
 * Accounts that, in the original group tool, covered DC Energy plus another subsidiary.
 * Here they simply log in with their DC Energy role.
 */
export const MULTI_FILIALE_PROFILES: Record<string, { role: string }> = {
  "mahawab90@gmail.com": { role: "achats" },
  "ibrahimamaria1515@gmail.com": { role: "commercial" },
  "doumbouyasaran7030@gmail.com": { role: "comptable" },
};

/** Group-level functions that also serve DC Energy and may log in with a "groupe" scope. */
export const GROUP_ROLES_ALLOWED = ["secretariat_general", "rh"];

export const GROS_CLIENT_SEUIL_LITRES = 100000;
/** Above this amount, the supplier chosen by Achats must be approved by Contrôle Interne then the DG. */
export const SEUIL_VALIDATION_FOURNISSEUR_ACHAT = 10000000;
export const TYPES_DOCUMENT_IMPRESSION = ["Contrat", "GAPD", "Caution", "Autre"];
