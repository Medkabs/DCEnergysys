/*
 * Application state.
 *
 * `DATA` keeps the exact shape of the original tool's state so business logic ports 1:1.
 * Actions mutate DATA, persist with dbInsert/dbUpdate/dbDelete, then call `commit()`
 * (the equivalent of the original `render()`); components read through `useData()`.
 */
import { useSyncExternalStore } from "react";
import { FILIALE, SCOPE_KEY } from "@/lib/config";
import { dbSelect, dbUpsert, sb } from "@/lib/db";
import { dateDuJourFR, heureActuelleFR } from "@/lib/format";
import { loadPersistentNotifications, type PersistentNotification } from "@/store/notifications";
import type { Profile } from "./session";
import * as M from "./mappers";

export function seedData(): any {
  return {
    today: dateDuJourFR(),
    heure: heureActuelleFR(),
    messages: [] as any[],
    messagerieNonLu: 0,
    messagerieCanauxNonLus: {} as Record<string, boolean>,
    messagerieConversations: [] as string[],
    archives: [], courrier: [], procesVerbaux: [], demandesImpression: [], notesService: [],
    employes: [], suiviEmploye: [] as any[], contratsTravail: [], conges: [], pointages: [], performances: [], bulletinsPaie: [],
    employeDocuments: [] as any[], candidats: [] as any[], onboardingChecklists: [] as any[],
    parametresRH: { tauxDeductionRetardPct: 0.2, documentsObligatoires: ["CNI", "Contrat signé", "RIB"] as string[] },
    anomalies: [], risques: [],
    demandes: [],
    demandesDecaissement: [],
    paiements: [],
    opportunites: [],
    creances: [],
    /** Keyed by client name, like the original. */
    clients: {} as Record<string, any>,
    commandesClients: [],
    stats: { tresorerieBase: 0, caObjectif: 0, conformesBase: 0, nonConformesBase: 0, paiementsExecutesBase: 0, montantPayeBase: 0, montantVerifieBase: 0, montantEngageBase: 0, bcEmisBase: 0 },
    /** Pending treasury/CA: DG/DGA→CI→other, or CI→both DG and DGA. */
    parametresFinanciersPending: null as null | {
      tresorerieBase: number;
      caObjectif: number;
      proposeParId: string;
      proposePar: string;
      proposeParRole: string;
      proposeLe: string;
      /** attente_controle | attente_direction (DG/DGA origin) | attente_dg_dga (CI origin). */
      statut: "attente_controle" | "attente_direction" | "attente_dg_dga";
      controleParId?: string;
      controlePar?: string;
      controleLe?: string;
      visaDg?: { id: string; person: string; le: string };
      visaDga?: { id: string; person: string; le: string };
    },
    /** Pending app_config: DG/DGA→CI→other, or CI→both DG and DGA. */
    appConfigPending: null as null | {
      config: Record<string, any>;
      proposeParId: string;
      proposePar: string;
      proposeParRole: string;
      proposeLe: string;
      /** attente_controle | attente_direction (DG/DGA origin) | attente_dg_dga (CI origin). */
      statut: "attente_controle" | "attente_direction" | "attente_dg_dga";
      controleParId?: string;
      controlePar?: string;
      controleLe?: string;
      visaDg?: { id: string; person: string; le: string };
      visaDga?: { id: string; person: string; le: string };
    },
    appConfig: {} as Record<string, any>,
    gapd: [],
    structurePrixCarburant: { moisEnCours: "", dateEffet: "", regimes: [] as any[], postesAyantsDroit: [] as any[] },
    contrats: [],
    fournisseurSonap: { nom: "SONAP", type: "Fournisseur produit — carburant", dateAjout: "01 janvier 2026", statut: "actif" },
    fournisseursTransport: [],
    chargesFinancieres: [],
    facturesTransport: [],
    tarifsTransport: [],
    forfaitsCategories: [],
    facturesSonap: [],
    decadesDouanes: [],
    proformasCarburant: [] as any[],
    cautionsBancaires: [] as any[],
    declarationsDouane: [] as any[],
    auditLog: [],
    profilesComptes: [],
    reunions: [] as any[],
    stockCarburant: { Gasoil: 0, Essence: 0 } as Record<string, number>,
    mouvementsStock: [],
    rapprochementsStock: [],
    intentionsCommande: [],
    marches: [],
    projetsExtension: [],
    proceduresAO: [],
    documentsAdministratifs: [],
    dossiersAO: [],
    fournisseurs: [],
    fournisseursAutres: [],
    domainesAchatsPersonnalises: [],
    categoriesDecaissementPerso: [],
    decaissements: [],
    decaissementsSupprimes: [],
    chequesFournisseurs: [],
    ordresVirement: [],
    chequesClients: [],
    rapprochementsBancaires: [],
    /** Manuel de procédures — caisse filiale (solde d'ouverture au 01/11/2026). */
    caisse: {
      ouverture: null as number | null,
      ouvertureLe: "2026-11-01",
      banqueOuverture: null as number | null,
      banqueOuvertureLe: "2026-11-01",
      mouvements: [] as any[],
      appros: [] as any[],
      comptages: [] as any[],
    },
    restesAPayer: [] as any[],
    demandesSupprimees: [] as any[],
    deletionRequests: [] as any[],
    historiqueValidations: [] as any[],
    ordresDG: [] as any[],
    notifications: [] as PersistentNotification[],
    notificationsProfileId: null as string | null,
    notificationsIsAdmin: false,
    notificationsReady: false,
    notificationsError: null as string | null,
    clientsParametres: {} as Record<string, any>,
    visasSorties: {} as Record<string, any>,
    workflowApprovals: [] as any[],
    /** Module Contrôle Interne production (file meta, investigations, échantillons, conformité, SoD). */
    ciControl: null as any,
  };
}

export const DATA: any = seedData();

/* ---------------------------------------------------------------------- */
/* Change notification                                                      */
/* ---------------------------------------------------------------------- */
let version = 0;
const listeners = new Set<() => void>();
function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

/** Snapshot id for DATA — used to memoize badges/alerts within a render cycle. */
export function getDataVersion(): number {
  return version;
}

/** Re-renders every component reading DATA (original: render()). */
export function commit() {
  version++;
  listeners.forEach((l) => l());
}
export const render = commit;

/** Keeps DATA.today / DATA.heure in Guinea time (original clock tick). */
export function dateTick() {
  const today = dateDuJourFR();
  const heure = heureActuelleFR();
  if (DATA.today === today && DATA.heure === heure) return;
  DATA.today = today;
  DATA.heure = heure;
  commit();
}

/** Subscribes the component to DATA changes and returns DATA. */
export function useData(): any {
  useSyncExternalStore(subscribe, () => version);
  return DATA;
}

export function resetData() {
  notificationsLoadSequence++;
  const fresh = seedData();
  Object.keys(DATA).forEach((k) => delete DATA[k]);
  Object.assign(DATA, fresh);
  commit();
}

export function prepareNotificationsForProfile(profileId: string | null) {
  if (DATA.notificationsProfileId === profileId) return;
  notificationsLoadSequence++;
  DATA.notificationsProfileId = profileId;
  DATA.notificationsIsAdmin = false;
  DATA.notifications = [];
  DATA.notificationsReady = false;
  DATA.notificationsError = null;
  commit();
}

/* ---------------------------------------------------------------------- */
/* Scoping — everything in this system belongs to DC Energy                */
/* ---------------------------------------------------------------------- */
export function currentFiliale(): string { return FILIALE; }
const normalizeFiliale = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
function appartientADCE(row: any): boolean {
  if (!row) return false;
  if (row.filiale == null) return true;
  if (typeof row.filiale !== "string") return false;
  const filiale = row.filiale.trim();
  if (!filiale) return true;
  return normalizeFiliale(filiale) === normalizeFiliale(FILIALE);
}
/** Queries are RLS-scoped; blank-filiale rows may still be assigned to this profile's workflow. */
export function scoped<T = any>(arr: T[]): T[] {
  return (arr || []).filter(appartientADCE);
}
function onlyDCE(rows: any[] | null | undefined): any[] {
  return (rows || []).filter(appartientADCE);
}
function strictDCE(rows: any[] | null | undefined): any[] {
  return (rows || []).filter(appartientADCE);
}

function mapClients(rows: any[] | null | undefined): Record<string, any> {
  const clients: Record<string, any> = {};
  strictDCE(rows).forEach((r) => {
    clients[r.nom] = {
      id: r.id, categorie: r.categorie || null, secteur: r.secteur, contact: r.contact, telephone: r.telephone, email: r.email, adresse: r.adresse,
      filiale: r.filiale, seuilCredit: Number(r.seuil_credit) || 0, encours: Number(r.encours) || 0, clientDepuis: r.client_depuis,
      rccm: r.rccm || null, nif: r.nif || null, echeanceJours: r.echeance_jours != null ? Number(r.echeance_jours) : 30,
    };
  });
  return clients;
}

/* ---------------------------------------------------------------------- */
/* Settings (persisted in parametres_groupe, keys prefixed for DC Energy)  */
/* ---------------------------------------------------------------------- */
const SETTING_PREFIX = "dce_";
export async function saveSetting(cle: string, valeur: any): Promise<boolean> {
  const key = SETTING_PREFIX + cle;
  const json = JSON.stringify(valeur);

  console.log("[SAVE SETTING]", {
    key,
    value: json,
  });

  const ok = await dbUpsert(
    "parametres_groupe",
    [{ cle: key, valeur: json }],
    "cle",
  );

  console.log("[SAVE SETTING RESULT]", { key, ok });

  return ok;
}

/* ---------------------------------------------------------------------- */
/* Loading                                                                  */
/* ---------------------------------------------------------------------- */
export let dbStatus: "connecting" | "ok" | "error" = "connecting";
let notificationsLoadSequence = 0;

const CORE_REQUIRED_TABLES = new Set(["demandes_achat", "autorisations_paiement", "commandes_clients"]);
const ROLES_COMPTABILITE = ["comptable", "comptabilite", "daf"];

async function load(table: string, order = "created_at", ascending = true) {
  const r = await dbSelect(table, { order, ascending });
  if (r.error) {
    const tableMissing = /does not exist|schema cache/i.test(r.error.message);
    if (tableMissing && !CORE_REQUIRED_TABLES.has(table)) console.info(`[${table}] optional table unavailable: ${r.error.message}`);
    else console.error(`[${table}] failed to load: ${r.error.message}`);
    return null;
  }
  return r.data || [];
}

export async function refreshFournisseursTransport(): Promise<boolean> {
  const { data, error } = await dbSelect("fournisseurs_transport", { order: "created_at", ascending: true });
  if (error) {
    console.error(`[fournisseurs_transport] failed to refresh: ${error.message}`);
    return false;
  }
  if (!Array.isArray(data)) {
    console.error("[fournisseurs_transport] refresh returned no rows");
    return false;
  }
  DATA.fournisseursTransport = data.map(M.fromDbFournisseurTransport);
  commit();
  return true;
}

/** Loads every DC Energy table. Equivalent of the original loadFromSupabase(), scoped to DC Energy. */
export async function loadAll(): Promise<boolean> {
  const notificationsRequest = ++notificationsLoadSequence;
  const { data: authData, error: authError } = await sb.auth.getUser();

  if (authError || !authData.user) {
    dbStatus = "error";
    commit();
    return false;
  }

  const profilesLoaded = await loadProfiles();

  if (!profilesLoaded) {
    dbStatus = "error";
    commit();
    return false;
  }

  const ownProfile = DATA.profilesComptes.find(
    (profile: Profile) => profile.id === authData.user.id
  );

  if (
    !ownProfile ||
    ownProfile.scope !== SCOPE_KEY ||
    ownProfile.actif !== true
  ) {
    dbStatus = "error";
    commit();
    return false;
  }

  const role = ownProfile.role.toLowerCase();

  const [d, p, o, c, cl, cc, deletionRequests] = await Promise.all([
    load("demandes_achat"), load("autorisations_paiement"), load("opportunites"),
    load("creances"), load("clients"), load("commandes_clients"),
    load("deletion_requests"),
  ]);
  if (!d || !p || !cc) { dbStatus = "error"; commit(); return false; }
  DATA.demandes = strictDCE(d).map(M.fromDbDemande);
  DATA.paiements = strictDCE(p).map(M.fromDbPaiement);
  DATA.opportunites = strictDCE(o).map(M.fromDbOpportunite);
  DATA.creances = strictDCE(c).map(M.fromDbCreance);
  DATA.commandesClients = strictDCE(cc).map(M.fromDbCommandeClient);
  if (deletionRequests) DATA.deletionRequests = deletionRequests;
  DATA.clients = mapClients(cl);

  const canLoadTransportTariffs = [
    "administrateur",
    "dg",
    "dga",
    "achats",
    "operations",
    "directeur_operations",
    "commercial",
    ...ROLES_COMPTABILITE,
  ].includes(role);

  const [g, ch, ft, tt, fc, ct, frt] = await Promise.all([
    load("gapd_dossiers"),
    load("charges_financieres"),
    load("factures_transport", "created_at", false),
    canLoadTransportTariffs
      ? load("tarifs_transport", "depot_origine")
      : Promise.resolve(null),
    load("forfaits_categories", "categorie"),
    load("contrats"),
    load("fournisseurs_transport"),
  ]);
  DATA.gapd = (g || []).map(M.fromDbGapd);
  DATA.chargesFinancieres = onlyDCE(ch);
  DATA.facturesTransport = onlyDCE(ft).map(M.fromDbFactureTransport);
  if (tt) DATA.tarifsTransport = tt.map(M.fromDbTarif);
  else DATA.tarifsTransport = [];
  if (fc) DATA.forfaitsCategories = fc.map(M.fromDbForfait);
  DATA.contrats = strictDCE(ct).map(M.fromDbContrat);
  DATA.fournisseursTransport = (frt || []).map(M.fromDbFournisseurTransport);

  const [stockResult, mvt, ic, sonap, dec, rpp] = await Promise.all([
    dbSelect("stock_carburant", { eq: { ref: FILIALE } }), load("mouvements_stock"), load("intentions_commande"),
    load("factures_sonap"), load("decades_douanes"), load("rapprochements_stock_physique"),
  ]);
  if (stockResult.error) {
    console.error("[stock_carburant]", stockResult.error.message);
    dbStatus = "error";
    commit();
    return false;
  }
  const stockRows = stockResult.data;
  const stock = stockRows?.[0];
  if (stock) DATA.stockCarburant = { Gasoil: Number(stock.gasoil) || 0, Essence: Number(stock.essence) || 0 };
  DATA.mouvementsStock = onlyDCE(mvt).map(M.fromDbMouvementStock);
  DATA.intentionsCommande = onlyDCE(ic).map(M.fromDbIntention);
  DATA.facturesSonap = onlyDCE(sonap).map(M.fromDbFactureSonap);
  DATA.decadesDouanes = onlyDCE(dec).map(M.fromDbDecadeDouane);
  DATA.rapprochementsStock = (rpp || []).map(M.fromDbRapprochementStock);

  const [mar, pe, pao, dao, doc] = await Promise.all([
    load("marches"), load("projets_extension"), load("procedures_ao"), load("dossiers_ao"), load("documents_administratifs"),
  ]);
  DATA.marches = (mar || []).map(M.fromDbMarche).filter((m) => m.financePar === FILIALE || m.attributaire === FILIALE);
  DATA.projetsExtension = strictDCE(pe).map(M.fromDbProjetExtension);
  DATA.proceduresAO = (pao || []).map(M.fromDbProcedureAO);
  DATA.dossiersAO = (dao || []).map(M.fromDbDossierAO).filter((x) => !x.activiteConcernee || x.activiteConcernee === FILIALE);
  DATA.documentsAdministratifs = (doc || []).map(M.fromDbDocumentAdmin);

  const [frn, frnA, dom, catDc, dc, dcs, demandesDecaissement] = await Promise.all([
    load("fournisseurs"), load("fournisseurs_autres"), load("domaines_achats_personnalises"),
    load("categories_decaissement_personnalisees"), load("decaissements"), load("decaissements_supprimes"),
    load("demandes_decaissement"),
  ]);
  DATA.fournisseurs = onlyDCE(frn).map(M.fromDbFournisseur);
  DATA.fournisseursAutres = strictDCE(frnA).map(M.fromDbFournisseurAutre);
  DATA.domainesAchatsPersonnalises = (dom || []).map(M.fromDbDomaineAchat);
  DATA.categoriesDecaissementPerso = (catDc || []).map(M.fromDbCategorieDecaissement);
  DATA.decaissements = strictDCE(dc).map(M.fromDbDecaissement);
  DATA.decaissementsSupprimes = strictDCE(dcs).map(M.fromDbDecaissementSupprime);
  DATA.demandesDecaissement = strictDCE(demandesDecaissement).map(M.fromDbDemandeDecaissement);

  const [arc, cour, pv, imp, ns] = await Promise.all([
    load("archives"), load("courrier"), load("proces_verbaux"), load("demandes_impression"), load("notes_service"),
  ]);
  DATA.archives = onlyDCE(arc).map(M.fromDbArchive);
  DATA.courrier = onlyDCE(cour).map(M.fromDbCourrier);
  DATA.procesVerbaux = onlyDCE(pv).map(M.fromDbPV);
  DATA.demandesImpression = onlyDCE(imp).map(M.fromDbDemandeImpression);
  DATA.notesService = onlyDCE(ns).map(M.fromDbNoteService);

  if (["administrateur", "dg", "dga", "rh"].includes(role)) {
    const [emp, ctr, cg, pt, perf, bul, param, edocs, cands, onb] =
      await Promise.all([
        load("employes"),
        load("contrats_travail"),
        load("conges"),
        load("pointages"),
        load("performances"),
        load("bulletins_paie"),
        load("parametres_rh", "cle"),
        load("employe_documents"),
        load("candidats"),
        load("onboarding_checklists"),
      ]);

    DATA.employes = onlyDCE(emp).map(M.fromDbEmploye);

    const suivi = await load("suivi_employe", "created_at", false);

    DATA.suiviEmploye = (suivi || []).map((r: any) => ({
      id: r.id,
      employeRef: r.employe_ref,
      type: r.type,
      titre: r.titre || "",
      contenu: r.contenu || "",
      statut: r.statut || "",
      echeance: r.echeance || "",
      creePar: r.cree_par || "",
      filiale: r.filiale || "",
      createdAt: r.created_at,
    }));

    const empRefs = new Set(DATA.employes.map((e: any) => e.ref));

    const ofDCEmploye = (rows: any[] | null) =>
      (rows || []).filter((r) =>
        r.filiale
          ? r.filiale === FILIALE
          : empRefs.has(r.employe_ref)
      );

    DATA.contratsTravail = ofDCEmploye(ctr).map(M.fromDbContratTravail);
    DATA.conges = ofDCEmploye(cg).map(M.fromDbConge);
    DATA.pointages = ofDCEmploye(pt).map(M.fromDbPointage);
    DATA.performances = ofDCEmploye(perf).map(M.fromDbPerformance);
    DATA.employeDocuments = ofDCEmploye(edocs).map(M.fromDbEmployeDocument);
    DATA.candidats = onlyDCE(cands).map(M.fromDbCandidat);
    DATA.onboardingChecklists = ofDCEmploye(onb).map(M.fromDbOnboarding);
    DATA.bulletinsPaie = ofDCEmploye(bul).map(M.fromDbBulletinPaie);

    const t = (param || []).find((x) => x.cle === "taux_deduction_retard_pct");
    const docsParam = (param || []).find((x) => x.cle === "documents_obligatoires");

    let docsObligatoires =
      DATA.parametresRH?.documentsObligatoires || ["CNI", "Contrat signé", "RIB"];

    if (docsParam?.valeur) {
      try {
        const parsed =
          typeof docsParam.valeur === "string"
            ? JSON.parse(docsParam.valeur)
            : docsParam.valeur;

        if (Array.isArray(parsed)) docsObligatoires = parsed;
      } catch {
        // Keep default
      }
    }

    DATA.parametresRH = {
      tauxDeductionRetardPct: t
        ? parseFloat(t.valeur)
        : (DATA.parametresRH?.tauxDeductionRetardPct ?? 0.2),
      documentsObligatoires: docsObligatoires,
    };
  } else {
    DATA.employes = [];
    DATA.suiviEmploye = [];
    DATA.contratsTravail = [];
    DATA.conges = [];
    DATA.pointages = [];
    DATA.performances = [];
    DATA.employeDocuments = [];
    DATA.candidats = [];
    DATA.onboardingChecklists = [];
    DATA.bulletinsPaie = [];
    DATA.parametresRH = {
      tauxDeductionRetardPct: 0.2,
      documentsObligatoires: ["CNI", "Contrat signé", "RIB"],
    };
  }

  const [anom, risq] = await Promise.all([load("anomalies", "date_detection", false), load("risques", "created_at", false)]);
  DATA.anomalies = strictDCE(anom).map(M.fromDbAnomalie);
  DATA.risques = strictDCE(risq).map(M.fromDbRisque);

  const [chf, ov, chc, rb] = await Promise.all([
    load("cheques_fournisseurs"), load("ordres_virement"), load("cheques_clients"), load("rapprochements_bancaires"),
  ]);
  DATA.chequesFournisseurs = onlyDCE(chf).map(M.fromDbBanque);
  DATA.ordresVirement = onlyDCE(ov).map(M.fromDbBanque);
  DATA.chequesClients = onlyDCE(chc).map(M.fromDbBanque);
  DATA.rapprochementsBancaires = onlyDCE(rb).map(M.fromDbBanque);

  const audit = await dbSelect("audit_log", { order: "modifie_le", ascending: false, limit: 300 });
  DATA.auditLog = audit.error ? [] : (audit.data || []).filter((l: any) => !l.filiale || l.filiale === FILIALE);

  const canLoadWorkflowApprovals = [
    "administrateur",
    "dg",
    "dga",
    "achats",
    "controle",
    "operations",
    "directeur_operations",
    "commercial",
    "projets_marches",
    "rh",
    ...ROLES_COMPTABILITE,
  ].includes(role);

  if (canLoadWorkflowApprovals) {
    const approvals = await dbSelect("workflow_approvals", {
      order: "created_at",
      ascending: false,
      limit: 300,
    });

    if (!approvals.error) {
      DATA.workflowApprovals = (approvals.data || []).map((r: any) => ({
        id: r.id,
        table: r.table_name,
        recordId: r.record_id,
        dossier: r.record_ref,
        stage: r.stage,
        decision: r.decision,
        motif: r.comment || "",
        qui: r.decided_by_name,
        role: r.decided_by_role,
        quand: r.created_at,
      }));
    } else {
      DATA.workflowApprovals = [];
    }
  } else {
    DATA.workflowApprovals = [];
  }

  const profileId = authData.user.id;
  const isAdmin = role === "administrateur";
  if (notificationsRequest === notificationsLoadSequence) {
    DATA.notificationsProfileId = profileId;
    DATA.notificationsIsAdmin = Boolean(isAdmin);
  }
  if (notificationsRequest !== notificationsLoadSequence) {
    // A profile/session change superseded this load; do not overwrite its inbox.
  } else if (authError || !profileId) {
    const message = authError?.message || "Aucun profil authentifié pour charger les notifications.";
    console.error("[notifications initial load]", message);
    DATA.notifications = [];
    DATA.notificationsReady = false;
    DATA.notificationsError = message;
  } else {
    const result = await loadPersistentNotifications(profileId, Boolean(isAdmin));
    if (notificationsRequest === notificationsLoadSequence && DATA.notificationsProfileId === profileId) {
      if (result.error) {
        console.error("[notifications initial load]", result.error.message);
        DATA.notifications = [];
        DATA.notificationsReady = false;
        DATA.notificationsError = result.error.message;
      } else {
        DATA.notifications = result.data || [];
        DATA.notificationsReady = true;
        DATA.notificationsError = null;
      }
    }
  }
  await loadSettings();

  dbStatus = "ok";
  commit();
  return true;
}

/** DC Energy accounts only (plus group functions that serve DC Energy: SG, RH). */
export async function loadProfiles(): Promise<boolean> {
  // Prefer the security-definer directory so every role (incl. DG) sees all
  // active accounts for Messagerie — RLS on profiles alone is often partial.
  const annuaire = await sb.rpc("annuaire_comptes");
  let data: any[] | null = (!annuaire.error && Array.isArray(annuaire.data)) ? annuaire.data : null;
  let error: { message?: string } | null = annuaire.error || null;
  if (!data) {
    const res = await dbSelect("profiles", { order: "created_at" });
    data = res.data || null;
    error = res.error;
  }
  if (error || !data) {
    if (error) console.error("[profiles]", error.message);
    return false;
  }
  DATA.profilesComptes = data.filter((c: any) => {
    const s = String(c.scope || "").toLowerCase().replace(/\s+/g, "");
    return s === "dcenergy" || ["secretariat_general", "rh"].includes(c.role);
  });
  return true;
}

async function loadSettings() {
  const { data, error } = await dbSelect("parametres_groupe");
  if (error) {
    console.error("[parametres_groupe]", error.message);
    return;
  }
  (data || []).forEach((p: any) => {
    const key = String(p.cle || "");
    if (!key.startsWith(SETTING_PREFIX)) return;
    const k = key.slice(SETTING_PREFIX.length);
    let v: any;
    try { v = JSON.parse(p.valeur); } catch (parseError) {
      if (k === "structure_prix_carburant") console.error(`[${key}] invalid JSON setting`, parseError);
      return;
    }
    if (k === "structure_prix_carburant" && v && typeof v === "object" && !Array.isArray(v)) {
      DATA.structurePrixCarburant = {
        ...DATA.structurePrixCarburant,
        ...v,
        regimes: Array.isArray(v.regimes) ? v.regimes : [],
        postesAyantsDroit: Array.isArray(v.postesAyantsDroit) ? v.postesAyantsDroit : [],
      };
    }
    else if (k === "proformas_carburant" && Array.isArray(v)) DATA.proformasCarburant = v;
    else if (k === "cautions_bancaires" && Array.isArray(v)) DATA.cautionsBancaires = v;
    else if (k === "declarations_douane" && Array.isArray(v)) DATA.declarationsDouane = v;
    else if (k === "tresorerie_base") DATA.stats.tresorerieBase = Number(v) || 0;
    else if (k === "ca_objectif_mensuel") DATA.stats.caObjectif = Number(v) || 0;
    else if (k === "parametres_financiers_pending") {
      if (v && typeof v === "object" && v.proposeParId) {
        const s = v.statut === "attente_direction" || v.statut === "attente_dg_dga" ? v.statut : "attente_controle";
        DATA.parametresFinanciersPending = { ...v, statut: s };
      } else {
        DATA.parametresFinanciersPending = null;
      }
    }
    else if (k === "app_config_pending") {
      if (v && typeof v === "object" && v.proposeParId && v.config) {
        const s = v.statut === "attente_direction" || v.statut === "attente_dg_dga" ? v.statut : "attente_controle";
        DATA.appConfigPending = { ...v, statut: s };
      } else {
        DATA.appConfigPending = null;
      }
    }
    else if (k === "app_config" && v && typeof v === "object") {
      DATA.appConfig = v;
    }
    else if (k === "caisse" && v && typeof v === "object") {
      DATA.caisse = {
        ouverture: v.ouverture ?? null,
        ouvertureLe: v.ouvertureLe || "2026-11-01",
        banqueOuverture: v.banqueOuverture == null ? null : Number(v.banqueOuverture),
        banqueOuvertureLe: v.banqueOuvertureLe || "2026-11-01",
        mouvements: Array.isArray(v.mouvements) ? v.mouvements : [],
        appros: Array.isArray(v.appros) ? v.appros : [],
        comptages: Array.isArray(v.comptages) ? v.comptages : [],
        sorties: Array.isArray(v.sorties) ? v.sorties : [],
      };
    }
    else if (k === "restes_a_payer" && Array.isArray(v)) DATA.restesAPayer = v;
    else if (k === "historique_validations" && Array.isArray(v)) DATA.historiqueValidations = v;
    else if (k === "ordres_dg" && Array.isArray(v)) (DATA as any).ordresDG = v;
    else if (k === "visas_sorties" && v && typeof v === "object" && !Array.isArray(v)) (DATA as any).visasSorties = v;
    else if (k === "clients_parametres" && v && typeof v === "object" && !Array.isArray(v)) (DATA as any).clientsParametres = v;
    else if (k === "marketing" && v && typeof v === "object") (DATA as any).marketing = {
      campagnes: Array.isArray(v.campagnes) ? v.campagnes : [],
      contenus: Array.isArray(v.contenus) ? v.contenus : [],
    };
    else if (k === "demandes_supprimees" && Array.isArray(v)) DATA.demandesSupprimees = v;
    else if (k === "achats_internationaux" && v && typeof v === "object") (DATA as any).achatsIntl = v;
    else if (k === "reunions" && Array.isArray(v)) (DATA as any).reunions = v;
    else if (k === "ci_control" && v && typeof v === "object") {
      DATA.ciControl = {
        version: Number(v.version) || 1,
        meta: v.meta && typeof v.meta === "object" ? v.meta : {},
        investigations: Array.isArray(v.investigations) ? v.investigations : [],
        echantillons: Array.isArray(v.echantillons) ? v.echantillons : [],
        conformiteSnapshots: Array.isArray(v.conformiteSnapshots) ? v.conformiteSnapshots : [],
        sod: v.sod && typeof v.sod === "object" ? v.sod : {},
      };
    }
  });
  await loadJournaux();
}

function quandFR(iso: string): string {
  const d = new Date(iso);
  const jour = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Conakry", weekday: "long", day: "numeric", month: "long", year: "numeric" })
    .format(d).replace(/^\w/, (c) => c.toUpperCase());
  const heure = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Conakry", hour: "2-digit", minute: "2-digit" }).format(d);
  return `${jour} ${heure}`;
}

/** Append-only journals: the server stamps author and time; nobody can edit or delete a line. */
async function loadJournaux() {
  const [jv, sd, cc] = await Promise.all([
    sb.from("journal_validations").select("*").order("created_at", { ascending: false }).limit(1000),
    sb.from("suppressions_demandes").select("*").order("created_at", { ascending: false }),
    sb.from("caisse_comptages").select("*").order("created_at", { ascending: true }),
  ]);
  const anciens = (liste: any[]) => (liste || []).filter((x: any) => !x.journalId);
  if (!jv.error) {
    DATA.historiqueValidations = [
      ...(jv.data || []).map((r: any) => ({
        journalId: r.id, dossier: r.dossier, action: r.action, montant: r.montant == null ? undefined : Number(r.montant),
        motif: r.motif || undefined, qui: r.auteur || "", quand: quandFR(r.created_at), iso: String(r.created_at).slice(0, 10), direction: r.direction || "",
      })),
      ...anciens(DATA.historiqueValidations),
    ];
  }
  if (!sd.error) {
    DATA.demandesSupprimees = [
      ...(sd.data || []).map((r: any) => ({
        journalId: r.id, ref: r.ref, titre: r.titre || undefined, motif: r.motif || undefined, ap: Array.isArray(r.ap) ? r.ap : [],
        typeAchat: r.type_achat || undefined, fournisseur: r.fournisseur || undefined, montant: r.montant == null ? undefined : Number(r.montant),
        etape: r.etape || undefined, supprimePar: r.auteur || "", supprimeLe: quandFR(r.created_at),
      })),
      ...anciens(DATA.demandesSupprimees),
    ];
  }
  if (!cc.error && DATA.caisse) {
    DATA.caisse.comptages = [
      ...anciens(DATA.caisse.comptages),
      ...(cc.data || []).map((r: any) => ({
        journalId: r.id, date: r.date || quandFR(r.created_at), iso: String(r.created_at).slice(0, 10), compte: Number(r.compte),
        solde: r.solde == null ? null : Number(r.solde), ecart: Number(r.ecart) || 0, surprise: !!r.surprise, explication: r.explication || "",
        temoin: r.temoin || "", observations: r.observations || "", par: r.auteur || "",
      })),
    ];
  }
}

export async function persistAchatsIntl(): Promise<boolean> {
  return saveSetting("achats_internationaux", (DATA as any).achatsIntl);
}

export function persistCaisse(): Promise<boolean> {
  const { comptages, ...caisse } = DATA.caisse || {};
  return saveSetting("caisse", { ...caisse, comptages: (comptages || []).filter((x: any) => !x.journalId) });
}

export function persistRestes() {
  return saveSetting("restes_a_payer", DATA.restesAPayer || []);
}

/** Caisse et restes à payer — partagés entre les postes (Comptabilité, DG/DGA). */
export async function persistProcedureState(): Promise<boolean> {
  const results = await Promise.all([persistCaisse(), persistRestes()]);
  return results.every(Boolean);
}

/** Light periodic refresh of the tables other people change most (original: every 25s). */
export async function reloadEmployes() {
  const emp = await load("employes");
  if (emp) DATA.employes = onlyDCE(emp).map(M.fromDbEmploye);
  commit();
}

/** Fingerprint to skip no-op reloads (avoids full-app re-render). */
function listFingerprint(rows: any[] | null | undefined): string {
  const list = rows || [];
  if (!list.length) return "0";
  const last = list[list.length - 1];
  return `${list.length}:${last?.id ?? ""}:${last?.statut ?? last?.updated_at ?? last?.modifie_le ?? ""}`;
}

/**
 * Light safety-net refresh for tables poorly covered by realtime (impressions, etc.).
 * Hot workflow tables are already synced via startRealtime — do not re-fetch them here.
 * Settings come from the parametres_groupe realtime channel.
 */
export async function refreshHotTables() {
  const [imp, cg] = await Promise.all([
    load("demandes_impression"),
    load("conges"),
  ]);
  let dirty = false;
  if (imp) {
    const next = onlyDCE(imp).map(M.fromDbDemandeImpression);
    if (listFingerprint(DATA.demandesImpression) !== listFingerprint(next)) {
      DATA.demandesImpression = next;
      dirty = true;
    }
  }
  if (cg) {
    const empRefs = new Set((DATA.employes || []).map((e: any) => e.ref));
    const next = cg
      .filter((r: any) => (r.filiale ? r.filiale === FILIALE : !r.employe_ref || empRefs.has(r.employe_ref)))
      .map(M.fromDbConge);
    if (listFingerprint(DATA.conges) !== listFingerprint(next)) {
      DATA.conges = next;
      dirty = true;
    }
  }
  if (dirty) commit();
}

/* ---------------------------------------------------------------------- */
/* Realtime (Supabase) — keeps every open session in sync                  */
/* ---------------------------------------------------------------------- */
const REALTIME_SYNC_TABLES = [
  { table: "notifications", dataKey: "notifications", mapper: (row: any) => row },
  { table: "demandes_achat", dataKey: "demandes", mapper: M.fromDbDemande },
  { table: "autorisations_paiement", dataKey: "paiements", mapper: M.fromDbPaiement },
  { table: "decaissements", dataKey: "decaissements", mapper: M.fromDbDecaissement },
  { table: "demandes_decaissement", dataKey: "demandesDecaissement", mapper: M.fromDbDemandeDecaissement },
  { table: "commandes_clients", dataKey: "commandesClients", mapper: M.fromDbCommandeClient },
  { table: "employes", dataKey: "employes", mapper: M.fromDbEmploye },
  { table: "contrats_travail", dataKey: "contratsTravail", mapper: M.fromDbContratTravail },
  { table: "conges", dataKey: "conges", mapper: M.fromDbConge },
  { table: "intentions_commande", dataKey: "intentionsCommande", mapper: M.fromDbIntention },
  { table: "opportunites", dataKey: "opportunites", mapper: M.fromDbOpportunite },
  { table: "creances", dataKey: "creances", mapper: M.fromDbCreance },
  { table: "gapd_dossiers", dataKey: "gapd", mapper: M.fromDbGapd },
  { table: "fournisseurs_autres", dataKey: "fournisseursAutres", mapper: M.fromDbFournisseurAutre },
  { table: "fournisseurs_transport", dataKey: "fournisseursTransport", mapper: M.fromDbFournisseurTransport },
  { table: "contrats", dataKey: "contrats", mapper: M.fromDbContrat },
  { table: "mouvements_stock", dataKey: "mouvementsStock", mapper: M.fromDbMouvementStock },
  { table: "rapprochements_stock_physique", dataKey: "rapprochementsStock", mapper: M.fromDbRapprochementStock },
  { table: "cheques_fournisseurs", dataKey: "chequesFournisseurs", mapper: M.fromDbBanque },
  { table: "ordres_virement", dataKey: "ordresVirement", mapper: M.fromDbBanque },
  { table: "cheques_clients", dataKey: "chequesClients", mapper: M.fromDbBanque },
  { table: "rapprochements_bancaires", dataKey: "rapprochementsBancaires", mapper: M.fromDbBanque },
  { table: "employe_documents", dataKey: "employeDocuments", mapper: M.fromDbEmployeDocument },
  { table: "pointages", dataKey: "pointages", mapper: M.fromDbPointage },
  { table: "performances", dataKey: "performances", mapper: M.fromDbPerformance },
  { table: "bulletins_paie", dataKey: "bulletinsPaie", mapper: M.fromDbBulletinPaie },
  { table: "candidats", dataKey: "candidats", mapper: M.fromDbCandidat },
  { table: "onboarding_checklists", dataKey: "onboardingChecklists", mapper: M.fromDbOnboarding },
  { table: "suivi_employe", dataKey: "suiviEmploye", mapper: (r: any) => ({
    id: r.id,
    employeRef: r.employe_ref,
    type: r.type,
    titre: r.titre || "",
    contenu: r.contenu || "",
    statut: r.statut || "",
    echeance: r.echeance || "",
    creePar: r.cree_par || "",
    filiale: r.filiale || "",
    createdAt: r.created_at,
  }) },
  { table: "tarifs_transport", dataKey: "tarifsTransport", mapper: M.fromDbTarif },
  { table: "factures_transport", dataKey: "facturesTransport", mapper: M.fromDbFactureTransport },
  { table: "factures_sonap", dataKey: "facturesSonap", mapper: M.fromDbFactureSonap },
  { table: "deletion_requests", dataKey: "deletionRequests", mapper: (row: any) => row },
  { table: "demandes_impression", dataKey: "demandesImpression", mapper: M.fromDbDemandeImpression },
  { table: "anomalies", dataKey: "anomalies", mapper: M.fromDbAnomalie },
];
const EMPLOYEE_SCOPED_REALTIME_TABLES = new Set([
  "contrats_travail", "conges", "pointages", "performances",
  "employe_documents", "onboarding_checklists", "bulletins_paie",
]);
let realtimeChannels: any[] = [];
let realtimeTimer: any = null;
let realtimeOnChange: (() => void) | null = null;
let realtimeBuffering = false;
let realtimeEventBuffer: { table: string; payload: any }[] = [];
let stockRefreshRequest = 0;
let clientsRefreshRequest = 0;

function scheduleRealtimeChange() {
  if (!realtimeOnChange) return;
  clearTimeout(realtimeTimer);
  realtimeTimer = setTimeout(realtimeOnChange, 250);
}

async function refreshStockCarburant() {
  const request = ++stockRefreshRequest;
  const { data, error } = await dbSelect("stock_carburant", { eq: { ref: FILIALE } });
  if (error) {
    console.error("[stock_carburant realtime]", error.message);
    return;
  }
  if (request !== stockRefreshRequest) return;
  const stock = data?.[0];
  if (!stock) return;
  DATA.stockCarburant = {
    Gasoil: Number(stock.gasoil) || 0,
    Essence: Number(stock.essence) || 0,
  };
  commit();
}

async function refreshClients() {
  const request = ++clientsRefreshRequest;
  const { data, error } = await dbSelect("clients");
  if (error) {
    console.error("[clients realtime]", error.message);
    return;
  }
  if (request !== clientsRefreshRequest) return;
  DATA.clients = mapClients(data);
  commit();
}

function handleRealtimeListEvent(cfg: (typeof REALTIME_SYNC_TABLES)[number], payload: any) {
  const row = payload.new || payload.old;
  if (row?.filiale && row.filiale !== FILIALE) return;
  if (cfg.table === "notifications") {
    if (row?.scope !== SCOPE_KEY) return;
    if (!DATA.notificationsIsAdmin && row?.profile_id !== DATA.notificationsProfileId) return;
  }
  if (
    row && !row.filiale && EMPLOYEE_SCOPED_REALTIME_TABLES.has(cfg.table) &&
    !(payload.eventType === "DELETE" && row.employe_ref == null) &&
    !(DATA.employes || []).some((employee: any) => employee.ref === row.employe_ref)
  ) return;
  const list: any[] = (DATA[cfg.dataKey] = DATA[cfg.dataKey] || []);
  if (payload.eventType === "INSERT") {
    const item = cfg.mapper(payload.new);
    if (!list.some((x) => x.id === item.id)) list.push(item);
  } else if (payload.eventType === "UPDATE") {
    const item = cfg.mapper(payload.new);
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx > -1) list[idx] = item; else list.push(item);
  } else if (payload.eventType === "DELETE") {
    const oldId = payload.old?.id;
    if (oldId != null) {
      DATA[cfg.dataKey] = list.filter((x) => x.id !== oldId);
    } else {
      console.warn(`[${cfg.table} realtime] DELETE did not include old.id; refreshing current IDs`);
      void dbSelect(cfg.table).then(({ data, error }) => {
        if (error) {
          console.error(`[${cfg.table} realtime DELETE refresh]`, error.message);
          return;
        }
        if (!Array.isArray(data)) {
          console.error(`[${cfg.table} realtime DELETE refresh] query returned no rows`);
          return;
        }
        const currentIds = new Set((data || []).map((r: any) => r.id));
        const currentList: any[] = DATA[cfg.dataKey] || [];
        DATA[cfg.dataKey] = currentList.filter((item) => currentIds.has(item.id));
        commit();
      }).catch((error) => {
        console.error(`[${cfg.table} realtime DELETE refresh]`, error);
      });
      return;
    }
  }
  scheduleRealtimeChange();
}

function handleRealtimeEvent(table: string, payload: any) {
  if (table === "stock_carburant") {
    const row = payload.new || payload.old;
    if (row?.ref && row.ref !== FILIALE) return;
    void refreshStockCarburant();
    return;
  }
  if (table === "clients") {
    const row = payload.new || payload.old;
    if (row?.filiale && row.filiale !== FILIALE) return;
    void refreshClients();
    return;
  }
  if (table === "parametres_groupe") {
    clearTimeout(realtimeTimer);
    realtimeTimer = setTimeout(() => {
      void loadSettings().then(() => realtimeOnChange?.()).catch((error) => {
        console.error("[parametres_groupe realtime]", error);
      });
    }, 250);
    return;
  }
  const cfg = REALTIME_SYNC_TABLES.find((item) => item.table === table);
  if (cfg) handleRealtimeListEvent(cfg, payload);
}

function receiveRealtimeEvent(table: string, payload: any) {
  if (realtimeBuffering) {
    realtimeEventBuffer.push({ table, payload });
    return;
  }
  handleRealtimeEvent(table, payload);
}

export function finishRealtimeBootstrap() {
  realtimeBuffering = false;
  const events = realtimeEventBuffer;
  realtimeEventBuffer = [];
  const refreshTables = new Set<string>();
  for (const event of events) {
    if (event.table === "stock_carburant" || event.table === "clients") {
      refreshTables.add(event.table);
    } else {
      handleRealtimeEvent(event.table, event.payload);
    }
  }
  refreshTables.forEach((table) => handleRealtimeEvent(table, {}));
}

export function startRealtime(onChange: () => void): Promise<boolean> {
  if (!sb) return Promise.resolve(false);
  stopRealtime();
  realtimeOnChange = onChange;
  realtimeBuffering = true;
  let subscriptionPromises: Promise<boolean>[] = [];

  const subscribe = (channel: any, label: string) => {
    realtimeChannels.push(channel);
    subscriptionPromises.push(new Promise<boolean>((resolve) => {
      let settled = false;
      channel.subscribe((status: string, error: any) => {
        if (status === "SUBSCRIBED") {
          if (!settled) {
            settled = true;
            resolve(true);
          }
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          console.error(`[${label} realtime subscription]`, error?.message || status);
          if (!settled) {
            settled = true;
            resolve(false);
          }
        }
      });
    }));
  };

  const registerTable = (table: string, label = table) => {
    const channel = sb!.channel("dce-sync-" + table)
      .on("postgres_changes", { event: "*", schema: "public", table }, (payload: any) => {
        receiveRealtimeEvent(table, payload);
      });
    subscribe(channel, label);
  };

  REALTIME_SYNC_TABLES.forEach((cfg) => registerTable(cfg.table));
  registerTable("stock_carburant");
  registerTable("clients");
  registerTable("parametres_groupe", "parametres_groupe");

  let timeout: ReturnType<typeof setTimeout>;
  const allSubscriptions = Promise.all(subscriptionPromises).then((statuses) => statuses.every(Boolean));
  const readinessTimeout = new Promise<boolean>((resolve) => {
    timeout = setTimeout(() => {
      console.error("[realtime] subscription readiness timed out");
      resolve(false);
    }, 10000);
  });
  return Promise.race([allSubscriptions, readinessTimeout]).finally(() => clearTimeout(timeout));
}

export function stopRealtime() {
  clearTimeout(realtimeTimer);
  realtimeTimer = null;
  realtimeBuffering = false;
  realtimeEventBuffer = [];
  realtimeOnChange = null;
  stockRefreshRequest++;
  clientsRefreshRequest++;
  if (!sb) return;
  realtimeChannels.forEach((ch) => sb!.removeChannel(ch));
  realtimeChannels = [];
}
