/*
 * « Ordre DG » — quand le DG / DGA engage un processus ou prend une décision, la direction concernée
 * est prévenue (bannière + notification) et le dossier est signé « Ordre DG ».
 * Ainsi, si le rôle concerné est très occupé, il voit que l'action vient de la Direction Générale.
 *
 * Capture automatique : tout enregistrement métier effectué par le DG / DGA passe par
 * `setWriteObserver` (lib/db.ts) ; aucun écran n'a besoin d'être modifié.
 */
import { setWriteObserver, dbInsert, type WriteEvent } from "@/lib/db";
import { FILIALE, SCOPE_KEY } from "@/lib/config";
import { statutLabel } from "@/lib/statuts";
import { DATA, commit, saveSetting, scoped } from "@/store/data";
import { currentProfile, currentRole } from "@/store/session";
import { creerNotificationsOrdreDG, ordreDGNotificationKey } from "@/store/notifications";

export type OrdreDG = {
  id: string;
  ts: string;            // ISO
  par: string;           // nom de la personne
  parRole: "DG" | "DGA";
  table: string;
  ref: string;
  objet: string;         // « Demande d'achat », « Paiement »…
  action: string;        // « a validé », « a créé »…
  detail?: string;
  dir: string;           // direction concernée (clé de rôle.direction)
  vuPar: { id: string; nom: string; ts: string }[];
  prisEnComptePar?: { id: string; nom: string; ts: string }[];
};

/** Table → direction concernée + libellé métier. */
const TABLES: Record<string, { dir: string; objet: string }> = {
  demandes_achat: { dir: "achats", objet: "Demande d'achat" },
  fournisseurs_autres: { dir: "achats", objet: "Fournisseur" },
  fournisseurs_transport: { dir: "achats", objet: "Fournisseur transport" },
  fournisseurs: { dir: "achats", objet: "Fournisseur" },
  autorisations_paiement: { dir: "comptable", objet: "Autorisation de paiement" },
  decaissements: { dir: "comptable", objet: "Décaissement" },
  creances: { dir: "comptable", objet: "Créance" },
  factures_transport: { dir: "comptable", objet: "Facture transport" },
  factures_sonap: { dir: "comptable", objet: "Facture SONAP" },
  cheques_fournisseurs: { dir: "comptable", objet: "Chèque fournisseur" },
  cheques_clients: { dir: "comptable", objet: "Chèque client" },
  ordres_virement: { dir: "comptable", objet: "Ordre de virement" },
  rapprochements_bancaires: { dir: "comptable", objet: "Rapprochement bancaire" },
  anomalies: { dir: "controle", objet: "Anomalie" },
  risques: { dir: "controle", objet: "Risque" },
  commandes_clients: { dir: "commercial", objet: "Commande client" },
  clients: { dir: "commercial", objet: "Compte client" },
  opportunites: { dir: "commercial", objet: "Opportunité" },
  contrats: { dir: "commercial", objet: "Contrat" },
  intentions_commande: { dir: "operations", objet: "Intention de commande" },
  gapd_dossiers: { dir: "operations", objet: "Dossier GAPD" },
  stock_carburant: { dir: "operations", objet: "Stock carburant" },
  mouvements_stock: { dir: "operations", objet: "Mouvement de stock" },
  decades_douanes: { dir: "operations", objet: "Décade douane" },
  marches: { dir: "projets_marches", objet: "Marché" },
  procedures_ao: { dir: "projets_marches", objet: "Appel d'offre" },
  dossiers_ao: { dir: "projets_marches", objet: "Dossier AO" },
  projets_extension: { dir: "projets_marches", objet: "Projet" },
  documents_administratifs: { dir: "projets_marches", objet: "Document administratif" },
  employes: { dir: "rh", objet: "Dossier employé" },
  conges: { dir: "rh", objet: "Congé" },
  contrats_travail: { dir: "rh", objet: "Contrat de travail" },
  candidats: { dir: "rh", objet: "Candidat" },
  bulletins_paie: { dir: "rh", objet: "Bulletin de paie" },
  demandes_impression: { dir: "secretariat_general", objet: "Demande d'impression" },
  archives: { dir: "secretariat_general", objet: "Archive" },
  courrier: { dir: "secretariat_general", objet: "Courrier" },
  proces_verbaux: { dir: "secretariat_general", objet: "Procès-verbal" },
  notes_service: { dir: "secretariat_general", objet: "Note de service" },
};

/** Direction → valeurs possibles de profiles.role pour les messages. */
export const ROLES_BY_DIRECTION: Record<string, string[]> = {
  achats: ["achats"],
  comptable: ["comptable", "comptabilite", "daf"],
  controle: ["controle"],
  commercial: ["commercial"],
  operations: ["operations", "directeur_operations", "transitaire"],
  projets_marches: ["projets_marches"],
  secretariat_general: ["secretariat_general"],
  rh: ["rh"],
};

const DIR_LABEL: Record<string, string> = {
  achats: "Achats", comptable: "Comptabilité", controle: "Contrôle interne", commercial: "Commercial",
  operations: "Opérations", projets_marches: "Projets & Marchés", secretariat_general: "Secrétariat général", rh: "Ressources Humaines",
};
export function directionLabelOrdre(dir: string) { return DIR_LABEL[dir] || dir; }

const recent = new Map<string, number>();

export function listOrdresDG(): OrdreDG[] {
  return ((DATA as any).ordresDG || []) as OrdreDG[];
}

export function mouvementStockPourOrdre(ordre: Pick<OrdreDG, "ref" | "ts">): any | null {
  const mouvements = scoped<any>(DATA.mouvementsStock || []);
  if (ordre.ref) {
    const parReference = mouvements.find((row) =>
      [row.id, row.ref, row.reference].some((value) => String(value || "") === String(ordre.ref))
    );
    if (parReference) return parReference;
  }

  const ordreTs = Date.parse(ordre.ts);
  if (!Number.isFinite(ordreTs)) return null;
  const proches = mouvements.filter((row) => {
    const mouvementTs = Date.parse(row.createdAt || "");
    return Number.isFinite(mouvementTs) && Math.abs(mouvementTs - ordreTs) <= 60_000;
  });
  return proches.length === 1 ? proches[0] : null;
}

function actorKind(): "DG" | "DGA" | null {
  const role = currentRole();
  if (role?.key === "dg") return "DG";
  if (role?.key === "dga") return "DGA";
  return null;
}

function describe(e: WriteEvent): { action: string; detail?: string } {
  if (e.op === "insert") return { action: "a créé / lancé" };
  if (e.op === "delete") return { action: "a supprimé" };
  const statut = e.patch && (e.patch as any).statut;
  if (statut) {
    let label = String(statut);
    try { label = statutLabel(String(statut)) || label; } catch { /* ignore */ }
    return { action: "a pris une décision", detail: `Nouveau statut : ${label}` };
  }
  return { action: "a modifié" };
}

function onWrite(e: WriteEvent) {
  const kind = actorKind();
  if (!kind) return;
  const info = TABLES[e.table];
  if (!info) return;
  const ref = e.ref != null ? String(e.ref) : "";
  const key = `${e.table}|${ref}|${e.op}`;
  const now = Date.now();
  if ((recent.get(key) || 0) > now - 15_000) return;
  recent.set(key, now);

  const { action, detail } = describe(e);
  const par = currentRole().person;
  const ordre: OrdreDG = {
    id: `odg-${now}-${Math.random().toString(36).slice(2, 7)}`,
    ts: new Date().toISOString(),
    par, parRole: kind, table: e.table, ref, objet: info.objet, action, detail, dir: info.dir, vuPar: [],
  };
  const d = DATA as any;
  d.ordresDG = [ordre, ...(d.ordresDG || [])];
  commit();
  void (async () => {
    if (!(await saveSetting("ordres_dg", d.ordresDG))) return;
    await creerNotificationsOrdreDG(ordre.id, ROLES_BY_DIRECTION[ordre.dir] || [], vueDeOrdre(ordre));
  })().catch((err) => {
    console.error("[ordreDG] notifications", err);
  });
  void dbInsert("journal_validations", {
    dossier: ref || info.objet, action: `Ordre ${kind} — ${info.objet} ${action}`, motif: detail || null,
    direction: "dg", filiale: FILIALE,
  });
}

/** Ordres avec une notification persistante encore active pour le profil courant. */
export function ordresPourMoi(direction: string, profileId?: string | null): OrdreDG[] {
  if (!profileId) return [];
  const activeOrders = new Set(
    ((DATA.notifications || []) as any[])
      .filter((n) => n.profile_id === profileId && n.scope === SCOPE_KEY && n.status !== "traitee")
      .map((n) => String(n.dedupe_key || ""))
      .filter((key) => key.startsWith("ordre-dg:"))
      .map((key) => key.slice("ordre-dg:".length)),
  );
  return listOrdresDG().filter((o) => o.dir === direction && activeOrders.has(o.id));
}

/** Accusé local de consultation, conservé si l'écriture partagée est temporairement refusée. */
const VUS_KEY = (id: string) => `dce_ordres_vus_${id}`;
function vusLocaux(profileId: string): string[] {
  try { return JSON.parse(localStorage.getItem(VUS_KEY(profileId)) || "[]"); } catch { return []; }
}
export function ordreVuPar(o: OrdreDG, profileId: string): boolean {
  return (o.vuPar || []).some((v) => v.id === profileId) || vusLocaux(profileId).includes(o.id);
}

export function ordreDGPourRef(ref: string): OrdreDG | undefined {
  return listOrdresDG().find((o) => o.ref === ref);
}

export function marquerOrdreVu(id: string) {
  const profile = currentProfile();
  const role = currentRole();
  if (!profile?.id || !role) return;
  const d = DATA as any;
  const o = (d.ordresDG || []).find((x: OrdreDG) => x.id === id);
  if (!o) return;
  try {
    const vus = vusLocaux(profile.id);
    if (!vus.includes(id)) localStorage.setItem(VUS_KEY(profile.id), JSON.stringify([...vus, id].slice(-500)));
  } catch { /* stockage indisponible */ }
  o.vuPar = o.vuPar || [];
  if (o.vuPar.some((v: any) => v.id === profile.id)) { commit(); return; }
  o.vuPar.push({ id: profile.id, nom: currentRole().person, ts: new Date().toISOString() });
  commit();
  void saveSetting("ordres_dg", d.ordresDG);
}

export function marquerOrdrePrisEnCompte(id: string) {
  const profile = currentProfile();
  const role = currentRole();
  if (!profile?.id || !role) return;
  const d = DATA as any;
  const o = (d.ordresDG || []).find((x: OrdreDG) => x.id === id);
  if (!o || (role.key !== "administrateur" && role.direction !== o.dir)) return;
  o.prisEnComptePar = o.prisEnComptePar || [];
  if (o.prisEnComptePar.some((v) => v.id === profile.id)) return;
  o.prisEnComptePar.push({ id: profile.id, nom: role.person, ts: new Date().toISOString() });
  commit();
  void saveSetting("ordres_dg", d.ordresDG);
}

/** Écran de la direction concernée vers lequel « Voir le dossier » doit ouvrir. */
export function vueDeOrdre(o: OrdreDG): string {
  const map: Record<string, string> = {
    demandes_achat: "attente",
    fournisseurs_autres: "fournisseurs",
    fournisseurs_transport: "fournisseurs",
    fournisseurs: "fournisseurs",
    autorisations_paiement: "attente",
    decaissements: "decaissement_a_confirmer",
    creances: "factures_clients",
    factures_transport: "factures_transport",
    factures_sonap: "facture_sonap",
    cheques_fournisseurs: "cheques_fournisseurs",
    cheques_clients: "cheques_clients",
    ordres_virement: "ordres_virement",
    rapprochements_bancaires: "rapprochement_bancaire",
    anomalies: "anomalies",
    risques: "cartographie_risques",
    commandes_clients: "commandes_clients",
    clients: "profils_clients",
    opportunites: "attente",
    contrats: "contrats",
    intentions_commande: "intentions_commande",
    gapd_dossiers: "gestion_stock",
    stock_carburant: "gestion_stock",
    mouvements_stock: "gestion_stock",
    decades_douanes: "enlevements",
    marches: "pm_marches",
    procedures_ao: "pm_procedure_ao",
    dossiers_ao: "pm_dossiers_ao",
    projets_extension: "pm_projets",
    documents_administratifs: "pm_documents_admin",
    employes: "rh_dossiers",
    conges: "rh_conges",
    contrats_travail: "rh_contrats",
    candidats: "rh_recrutement",
    bulletins_paie: "rh_paie",
    demandes_impression: "sg_impressions",
    archives: "sg_archives",
    courrier: "sg_courrier",
    proces_verbaux: "sg_pv",
    notes_service: "sg_notes",
  };
  return map[o.table] || "dashboard";
}

let installed = false;
export function installOrdresDG() {
  if (installed) return;
  installed = true;
  setWriteObserver(onWrite);
}
