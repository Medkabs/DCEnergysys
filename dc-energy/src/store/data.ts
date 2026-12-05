/*
 * Application state.
 *
 * `DATA` keeps the exact shape of the original tool's state so business logic ports 1:1.
 * Actions mutate DATA, persist with dbInsert/dbUpdate/dbDelete, then call `commit()`
 * (the equivalent of the original `render()`); components read through `useData()`.
 */
import { useSyncExternalStore } from "react";
import { FILIALE } from "@/lib/config";
import { dbSelect, dbUpsert, sb } from "@/lib/db";
import { dateDuJourFR, heureActuelleFR } from "@/lib/format";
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
    parametresRH: { tauxDeductionRetardPct: 0.2 },
    anomalies: [], risques: [],
    demandes: [],
    paiements: [],
    opportunites: [],
    creances: [],
    /** Keyed by client name, like the original. */
    clients: {} as Record<string, any>,
    commandesClients: [],
    stats: { tresorerieBase: 0, caObjectif: 0, conformesBase: 0, nonConformesBase: 0, paiementsExecutesBase: 0, montantPayeBase: 0, montantVerifieBase: 0, montantEngageBase: 0, bcEmisBase: 0 },
    seuilEngagement: 80000000,
    appConfig: {} as Record<string, any>,
    gapd: [],
    structurePrixCarburant: { moisEnCours: "", dateEffet: "", regimes: [] as any[] },
    contrats: [],
    fournisseurSonap: { nom: "SONAP", type: "Fournisseur produit — carburant", dateAjout: "01 janvier 2026", statut: "actif" },
    fournisseursTransport: [],
    chargesFinancieres: [],
    facturesTransport: [],
    tarifsTransport: [],
    forfaitsCategories: [],
    facturesSonap: [],
    decadesDouanes: [],
    auditLog: [],
    profilesComptes: [],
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
    caisse: { ouverture: null as number | null, mouvements: [] as any[], appros: [] as any[], comptages: [] as any[] },
    restesAPayer: [] as any[],
    demandesSupprimees: [] as any[],
    historiqueValidations: [] as any[],
    workflowApprovals: [] as any[],
  };
}

export const DATA: any = seedData();

/* ---------------------------------------------------------------------- */
/* Change notification                                                      */
/* ---------------------------------------------------------------------- */
let version = 0;
const listeners = new Set<() => void>();
function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

/** Re-renders every component reading DATA (original: render()). */
export function commit() {
  version++;
  listeners.forEach((l) => l());
}
export const render = commit;

/** Keeps DATA.today / DATA.heure in Guinea time (original clock tick). */
export function dateTick() {
  DATA.today = dateDuJourFR();
  DATA.heure = heureActuelleFR();
  commit();
}

/** Subscribes the component to DATA changes and returns DATA. */
export function useData(): any {
  useSyncExternalStore(subscribe, () => version);
  return DATA;
}

export function resetData() {
  const fresh = seedData();
  Object.keys(DATA).forEach((k) => delete DATA[k]);
  Object.assign(DATA, fresh);
  commit();
}

/* ---------------------------------------------------------------------- */
/* Scoping — everything in this system belongs to DC Energy                */
/* ---------------------------------------------------------------------- */
export function currentFiliale(): string { return FILIALE; }
/** Rows of another subsidiary are never shown. Rows without `filiale` (group-level) are kept. */
export function scoped<T = any>(arr: T[]): T[] {
  return (arr || []).filter((x: any) => x && (x.filiale == null || x.filiale === "" || x.filiale === FILIALE));
}
function onlyDCE(rows: any[] | null | undefined): any[] {
  return (rows || []).filter((r) => r && (r.filiale == null || r.filiale === "" || r.filiale === FILIALE));
}
/** Strict variant for core business tables where every row must carry filiale = DC Energy. */
function strictDCE(rows: any[] | null | undefined): any[] {
  return (rows || []).filter((r) => r && r.filiale === FILIALE);
}

/* ---------------------------------------------------------------------- */
/* Settings (persisted in parametres_groupe, keys prefixed for DC Energy)  */
/* ---------------------------------------------------------------------- */
const SETTING_PREFIX = "dce_";
export async function saveSetting(cle: string, valeur: any): Promise<boolean> {
  return dbUpsert("parametres_groupe", [{ cle: SETTING_PREFIX + cle, valeur: JSON.stringify(valeur) }], "cle");
}

/* ---------------------------------------------------------------------- */
/* Loading                                                                  */
/* ---------------------------------------------------------------------- */
export let dbStatus: "connecting" | "ok" | "error" = "connecting";

async function load(table: string, order = "created_at", ascending = true) {
  const r = await dbSelect(table, { order, ascending });
  if (r.error) {
    // A missing optional table must never block the app.
    if (!/does not exist|schema cache/i.test(r.error.message)) console.warn(`[${table}]`, r.error.message);
    return null;
  }
  return r.data || [];
}

/** Loads every DC Energy table. Equivalent of the original loadFromSupabase(), scoped to DC Energy. */
export async function loadAll(): Promise<boolean> {
  const [d, p, o, c, cl, cc] = await Promise.all([
    load("demandes_achat"), load("autorisations_paiement"), load("opportunites"),
    load("creances"), load("clients"), load("commandes_clients"),
  ]);
  if (!d || !p || !cc) { dbStatus = "error"; commit(); return false; }
  DATA.demandes = strictDCE(d).map(M.fromDbDemande);
  DATA.paiements = strictDCE(p).map(M.fromDbPaiement);
  DATA.opportunites = strictDCE(o).map(M.fromDbOpportunite);
  DATA.creances = strictDCE(c).map(M.fromDbCreance);
  DATA.commandesClients = strictDCE(cc).map(M.fromDbCommandeClient);
  DATA.clients = {};
  strictDCE(cl).forEach((r) => {
    DATA.clients[r.nom] = {
      id: r.id, categorie: r.categorie || null, secteur: r.secteur, contact: r.contact, telephone: r.telephone, email: r.email, adresse: r.adresse,
      filiale: r.filiale, seuilCredit: Number(r.seuil_credit) || 0, encours: Number(r.encours) || 0, clientDepuis: r.client_depuis,
      rccm: r.rccm || null, nif: r.nif || null, echeanceJours: r.echeance_jours != null ? Number(r.echeance_jours) : 30,
    };
  });

  const [g, ch, ft, tt, fc, ct, frt] = await Promise.all([
    load("gapd_dossiers"), load("charges_financieres"), load("factures_transport"),
    load("tarifs_transport", "depot_origine"), load("forfaits_categories", "categorie"),
    load("contrats"), load("fournisseurs_transport"),
  ]);
  DATA.gapd = (g || []).map(M.fromDbGapd);
  DATA.chargesFinancieres = onlyDCE(ch);
  DATA.facturesTransport = onlyDCE(ft).map(M.fromDbFactureTransport);
  if (tt) DATA.tarifsTransport = tt.map(M.fromDbTarif);
  if (fc) DATA.forfaitsCategories = fc.map(M.fromDbForfait);
  DATA.contrats = strictDCE(ct).map(M.fromDbContrat);
  DATA.fournisseursTransport = (frt || []).map(M.fromDbFournisseurTransport);

  const [stk, mvt, ic, sonap, dec, rpp] = await Promise.all([
    dbSelect("stock_carburant", { eq: { ref: FILIALE } }), load("mouvements_stock"), load("intentions_commande"),
    load("factures_sonap"), load("decades_douanes"), load("rapprochements_stock_physique"),
  ]);
  const stock = stk.data && stk.data[0];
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

  const [frn, frnA, dom, catDc, dc, dcs] = await Promise.all([
    load("fournisseurs"), load("fournisseurs_autres"), load("domaines_achats_personnalises"),
    load("categories_decaissement_personnalisees"), load("decaissements"), load("decaissements_supprimes"),
  ]);
  DATA.fournisseurs = onlyDCE(frn).map(M.fromDbFournisseur);
  DATA.fournisseursAutres = strictDCE(frnA).map(M.fromDbFournisseurAutre);
  DATA.domainesAchatsPersonnalises = (dom || []).map(M.fromDbDomaineAchat);
  DATA.categoriesDecaissementPerso = (catDc || []).map(M.fromDbCategorieDecaissement);
  DATA.decaissements = strictDCE(dc).map(M.fromDbDecaissement);
  DATA.decaissementsSupprimes = strictDCE(dcs).map(M.fromDbDecaissementSupprime);

  const [arc, cour, pv, imp, ns] = await Promise.all([
    load("archives"), load("courrier"), load("proces_verbaux"), load("demandes_impression"), load("notes_service"),
  ]);
  DATA.archives = onlyDCE(arc).map(M.fromDbArchive);
  DATA.courrier = onlyDCE(cour).map(M.fromDbCourrier);
  DATA.procesVerbaux = onlyDCE(pv).map(M.fromDbPV);
  DATA.demandesImpression = onlyDCE(imp).map(M.fromDbDemandeImpression);
  DATA.notesService = onlyDCE(ns).map(M.fromDbNoteService);

  const [emp, ctr, cg, pt, perf, bul, param] = await Promise.all([
    load("employes"), load("contrats_travail"), load("conges"), load("pointages"),
    load("performances"), load("bulletins_paie"), load("parametres_rh", "cle"),
  ]);
  DATA.employes = strictDCE(emp).map(M.fromDbEmploye);
  const suivi = await load("suivi_employe", "created_at", false);
  DATA.suiviEmploye = (suivi || []).map((r: any) => ({
    id: r.id, employeRef: r.employe_ref, type: r.type, titre: r.titre || "", contenu: r.contenu || "",
    statut: r.statut || "", echeance: r.echeance || "", creePar: r.cree_par || "", filiale: r.filiale || "", createdAt: r.created_at,
  }));
  const empRefs = new Set(DATA.employes.map((e: any) => e.ref));
  const ofDCEmploye = (rows: any[] | null) => (rows || []).filter((r) => (r.filiale ? r.filiale === FILIALE : empRefs.has(r.employe_ref)));
  DATA.contratsTravail = ofDCEmploye(ctr).map(M.fromDbContratTravail);
  DATA.conges = ofDCEmploye(cg).map(M.fromDbConge);
  DATA.pointages = ofDCEmploye(pt).map(M.fromDbPointage);
  DATA.performances = ofDCEmploye(perf).map(M.fromDbPerformance);
  DATA.bulletinsPaie = ofDCEmploye(bul).map(M.fromDbBulletinPaie);
  const t = (param || []).find((x) => x.cle === "taux_deduction_retard_pct");
  if (t) DATA.parametresRH = { tauxDeductionRetardPct: parseFloat(t.valeur) };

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

  const approvals = await dbSelect("workflow_approvals", { order: "created_at", ascending: false, limit: 300 });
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
  }

  const profilesLoaded = await loadProfiles();
  if (!profilesLoaded) {
    dbStatus = "error";
    commit();
    return false;
  }
  await loadSettings();

  dbStatus = "ok";
  commit();
  return true;
}

/** DC Energy accounts only (plus group functions that serve DC Energy: SG, RH). */
export async function loadProfiles(): Promise<boolean> {
  let { data, error } = await dbSelect("profiles", { order: "created_at" });
  if (!error && (data || []).length <= 1) {
    const annuaire = await sb.rpc("annuaire_comptes");
    if (!annuaire.error && Array.isArray(annuaire.data)) data = annuaire.data;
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
  const { data } = await dbSelect("parametres_groupe");
  (data || []).forEach((p: any) => {
    const key = String(p.cle || "");
    if (!key.startsWith(SETTING_PREFIX)) return;
    let v: any;
    try { v = JSON.parse(p.valeur); } catch { return; }
    const k = key.slice(SETTING_PREFIX.length);
    if (k === "structure_prix_carburant" && v && v.regimes) DATA.structurePrixCarburant = v;
    else if (k === "tresorerie_base") DATA.stats.tresorerieBase = Number(v) || 0;
    else if (k === "ca_objectif_mensuel") DATA.stats.caObjectif = Number(v) || 0;
    else if (k === "app_config" && v && typeof v === "object") {
      DATA.appConfig = v;
      if (v.seuilEngagement != null) DATA.seuilEngagement = Number(v.seuilEngagement) || DATA.seuilEngagement;
    }
    else if (k === "caisse" && v && typeof v === "object") {
      DATA.caisse = {
        ouverture: v.ouverture ?? null,
        mouvements: Array.isArray(v.mouvements) ? v.mouvements : [],
        appros: Array.isArray(v.appros) ? v.appros : [],
        comptages: Array.isArray(v.comptages) ? v.comptages : [],
      };
    }
    else if (k === "restes_a_payer" && Array.isArray(v)) DATA.restesAPayer = v;
    else if (k === "historique_validations" && Array.isArray(v)) DATA.historiqueValidations = v;
    else if (k === "demandes_supprimees" && Array.isArray(v)) DATA.demandesSupprimees = v;
    else if (k === "achats_internationaux" && v && typeof v === "object") (DATA as any).achatsIntl = v;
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

export function persistAchatsIntl() {
  void saveSetting("achats_internationaux", (DATA as any).achatsIntl);
}

export function persistCaisse() {
  const { comptages, ...caisse } = DATA.caisse || {};
  void saveSetting("caisse", { ...caisse, comptages: (comptages || []).filter((x: any) => !x.journalId) });
}

export function persistRestes() {
  void saveSetting("restes_a_payer", DATA.restesAPayer || []);
}

/** Caisse et restes à payer — partagés entre les postes (Comptabilité, DG/DGA). */
export function persistProcedureState() {
  persistCaisse();
  persistRestes();
}

/** Light periodic refresh of the tables other people change most (original: every 25s). */
export async function refreshHotTables() {
  const [cc, da, gp, fra, ct, dc, p, cg, imp] = await Promise.all([
    load("commandes_clients"), load("demandes_achat"), load("gapd_dossiers"),
    load("fournisseurs_autres"), load("contrats"), load("decaissements"), load("autorisations_paiement"),
    load("conges"), load("demandes_impression"),
  ]);
  if (cc) DATA.commandesClients = strictDCE(cc).map(M.fromDbCommandeClient);
  if (da) DATA.demandes = strictDCE(da).map(M.fromDbDemande);
  if (gp) DATA.gapd = gp.map(M.fromDbGapd);
  if (fra) DATA.fournisseursAutres = strictDCE(fra).map(M.fromDbFournisseurAutre);
  if (ct) DATA.contrats = strictDCE(ct).map(M.fromDbContrat);
  if (dc) DATA.decaissements = strictDCE(dc).map(M.fromDbDecaissement);
  if (p) DATA.paiements = strictDCE(p).map(M.fromDbPaiement);
  if (cg) DATA.conges = cg.map(M.fromDbConge);
  if (imp) DATA.demandesImpression = imp.map(M.fromDbDemandeImpression);
  await loadSettings();
  commit();
}

/* ---------------------------------------------------------------------- */
/* Realtime (Supabase) — keeps every open session in sync                  */
/* ---------------------------------------------------------------------- */
const REALTIME_SYNC_TABLES = [
  { table: "demandes_achat", dataKey: "demandes", mapper: M.fromDbDemande },
  { table: "autorisations_paiement", dataKey: "paiements", mapper: M.fromDbPaiement },
  { table: "decaissements", dataKey: "decaissements", mapper: M.fromDbDecaissement },
  { table: "commandes_clients", dataKey: "commandesClients", mapper: M.fromDbCommandeClient },
  { table: "opportunites", dataKey: "opportunites", mapper: M.fromDbOpportunite },
  { table: "creances", dataKey: "creances", mapper: M.fromDbCreance },
  { table: "gapd_dossiers", dataKey: "gapd", mapper: M.fromDbGapd },
  { table: "fournisseurs_autres", dataKey: "fournisseursAutres", mapper: M.fromDbFournisseurAutre },
  { table: "fournisseurs_transport", dataKey: "fournisseursTransport", mapper: M.fromDbFournisseurTransport },
  { table: "contrats", dataKey: "contrats", mapper: M.fromDbContrat },
];
let realtimeChannels: any[] = [];
let realtimeTimer: any = null;

export function startRealtime(onChange: () => void) {
  if (!sb) return;
  stopRealtime();
  REALTIME_SYNC_TABLES.forEach((cfg) => {
    const ch = sb!.channel("dce-sync-" + cfg.table)
      .on("postgres_changes", { event: "*", schema: "public", table: cfg.table }, (payload: any) => {
        const row = payload.new;
        if (row && row.filiale && row.filiale !== FILIALE) return;
        const list: any[] = (DATA[cfg.dataKey] = DATA[cfg.dataKey] || []);
        if (payload.eventType === "INSERT") {
          const item = cfg.mapper(row);
          if (!list.some((x) => x.id === item.id)) list.push(item);
        } else if (payload.eventType === "UPDATE") {
          const item = cfg.mapper(row);
          const idx = list.findIndex((x) => x.id === item.id);
          if (idx > -1) list[idx] = item; else list.push(item);
        } else if (payload.eventType === "DELETE") {
          const oldId = payload.old && payload.old.id;
          if (oldId != null) DATA[cfg.dataKey] = list.filter((x) => x.id !== oldId);
        }
        clearTimeout(realtimeTimer);
        realtimeTimer = setTimeout(onChange, 150);
      })
      .subscribe();
    realtimeChannels.push(ch);
  });
}
export function stopRealtime() {
  if (!sb) return;
  realtimeChannels.forEach((ch) => sb!.removeChannel(ch));
  realtimeChannels = [];
}
