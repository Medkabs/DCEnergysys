/* Sidebar counters (original badgeCountFor … badge10CountFor), DC Energy only. */
import { getAppConfig } from "@/store/appConfig";
import { DATA, getDataVersion, scoped } from "@/store/data";
import { SCOPE_KEY } from "@/lib/config";
import { countBy } from "@/lib/format";
import { stageLabel, statutCommandeLabel, statutLabel } from "@/lib/statuts";
import type { BadgeKey } from "@/store/roles";
import { collectCiInbox } from "@/modules/controle/ciHub";
import { currentPersonIdentity, currentProfile, currentRole } from "@/store/session";
import type { PersistentNotification } from "@/store/notifications";
import { sortiesPourControle, sortiesPourDG } from "@/store/sortiesArgent";

export type AppAlert = {
  id: string;
  title: string;
  detail: string;
  view: string;
  target?: AlertTarget;
  notification?: PersistentNotification;
};

export type AlertTarget = {
  sourceTable?: string;
  sourceId?: string;
  ref?: string;
  title?: string;
  detail?: string;
};

const ROLES_SUIVI_DEMANDES_DECAISSEMENT = new Set([
  "comptable", "controle", "dg", "dga", "administrateur",
]);

/** One listAlerts build per direction per DATA version (Shell calls this many times / render). */
let alertsCacheVersion = -1;
const alertsByDir = new Map<string, AppAlert[]>();
let badgeCacheVersion = -1;
const badgeByKey = new Map<string, number>();

function intlAViser(): { id: string; ref: string; detail: string; view: string }[] {
  const s: any = (DATA as any).achatsIntl || {};
  return [
    ...(s.fournisseurs || []).filter((f: any) => f.statut === "attente_controle")
      .map((f: any) => ({ id: f.id, ref: f.nom, detail: f.changementBancaire ? "Changement bancaire à confirmer" : "Fournisseur international à viser", view: "intl_fournisseurs" })),
    ...(s.recherches || []).filter((r: any) => r.statut === "attente_controle")
      .map((r: any) => ({ id: r.id, ref: r.ref, detail: "Recherche de prix à viser", view: "intl_prix" })),
  ];
}

function badge(dir: string): number {
  const demandes = scoped(DATA.demandes), paiements = scoped(DATA.paiements);
  const opportunites = scoped(DATA.opportunites);
  if (dir === "dg") return listAlerts("dg").length;
  if (dir === "achats") return countBy(demandes, "attente_achats") + demandes.filter((d: any) => d.statut === "consultation_fournisseurs").length;
  if (dir === "comptable") return countBy(paiements, "attente_comptable") + countBy(paiements, "autorisee");
  if (dir === "controle") {
    try { return collectCiInbox().filter((i) => i.type !== "Après coup").length; } catch { return countBy(paiements, "attente_controle_interne") + intlAViser().length; }
  }
  if (dir === "commercial") return opportunites.filter((o: any) => o.etape !== "gagne" && o.etape !== "perdu").length;
  if (dir === "operations") return scoped(DATA.commandesClients).filter((c: any) => c.statut === "attente_operations").length;
  return 0;
}
function badge2(dir: string): number {
  if (dir === "comptable") return scoped(DATA.creances).filter((c: any) => c.retard > 0 || c.paiementSignaleAt).length;
  if (dir === "commercial") return scoped(DATA.creances).filter((c: any) =>
    c.statut !== "encaissee" && !c.paiementSignaleAt
  ).length;
  // Anomalies registry (écran Anomalies) — pas les écarts AP (déjà dans la file CI).
  if (dir === "controle") return (DATA.anomalies || []).filter((a: any) => a.statut !== "cloturee").length;
  if (dir === "dg") return scoped(DATA.commandesClients).filter((c: any) => c.statut === "attente_dg_final").length;
  return 0;
}
function badge3(dir: string): number {
  const cc = scoped(DATA.commandesClients);
  if (dir === "commercial") return cc.filter((c: any) => c.statut === "attente_commercial").length;
  if (dir === "comptable") return cc.filter((c: any) => c.statut === "attente_comptable_seuil" || c.statut === "attente_controle_seuil").length;
  return 0;
}

const COUNTERS: Record<BadgeKey, (dir: string) => number> = {
  badge,
  badge2,
  badge3,
  badge4: (dir) => (dir === "comptable" ? scoped(DATA.demandes).filter((d: any) => d.statut === "attente_comptable_pm").length : 0),
  badge5: () => 0,
  badge6: (dir) => (dir === "controle" ? scoped(DATA.demandes).filter((d: any) => d.statut === "attente_validation_fournisseur").length : 0),
  badge7: (dir) => (dir === "dg" ? scoped(DATA.demandes).filter((d: any) => d.statut === "attente_validation_dg_fournisseur").length : 0),
  badge10: (dir) =>
    dir === "achats"
      ? scoped(DATA.paiements).filter((p: any) => p.statut === "attente_achats_justificatif").length +
        scoped(DATA.decaissements).filter((d: any) => d.statut === "attente_achats_justificatif").length
      : 0,
  badge11: (dir) =>
    dir === "achats"
      ? scoped(DATA.facturesTransport || []).filter((f: any) => !(DATA.paiements || []).some((p: any) => p.dossierRef === f.ref)).length
      : 0,
  badge12: () => {
    const role = currentRole()?.key;
    const profileId = currentProfile()?.id;
    const person = currentPersonIdentity().trim().toLowerCase();
    const requests = scoped<any>(DATA.demandesDecaissement || []);
    const isMine = (request: any) => profileId && request.createdByProfileId
      ? request.createdByProfileId === profileId
      : !!person && String(request.creePar || "").trim().toLowerCase() === person;
    if (role === "comptable") {
      return requests.filter((request) =>
        !isMine(request) && ["attente_comptable", "attente_decaissement"].includes(request.statut)
      ).length;
    }
    if (role === "controle") return requests.filter((request) => request.statut === "attente_controle").length;
    if (role === "dg" || role === "dga") return requests.filter((request) => request.statut === "attente_dg").length;
    if (role === "administrateur") return 0;
    return requests.filter((request) => isMine(request) && !["decaisse", "refusee"].includes(request.statut)).length;
  },
};

export function badgeCount(key: BadgeKey | undefined, direction: string): number {
  if (!key) return 0;
  const v = getDataVersion();
  if (v !== badgeCacheVersion) {
    badgeByKey.clear();
    badgeCacheVersion = v;
  }
  const cacheKey = `${direction}:${key}`;
  const hit = badgeByKey.get(cacheKey);
  if (hit != null) return hit;
  try {
    const n = COUNTERS[key](direction) || 0;
    badgeByKey.set(cacheKey, n);
    return n;
  } catch {
    badgeByKey.set(cacheKey, 0);
    return 0;
  }
}

function alert(items: AppAlert[], id: string, title: string, detail: string, view: string) {
  const inferredTarget = alertTargetFromId(id, title);
  items.push({
    id,
    title: title || "Activité",
    detail,
    view,
    target: inferredTarget ? { ...inferredTarget, title: title || "Activité", detail } : undefined,
  });
}

/** Files awaiting the current direction. The bell list and its count use this. */
export function listAlerts(direction: string): AppAlert[] {
  const v = getDataVersion();
  if (v !== alertsCacheVersion) {
    alertsByDir.clear();
    alertsCacheVersion = v;
  }
  const hit = alertsByDir.get(direction);
  if (hit) return hit;
  const persisted = persistentNotificationAlerts(direction, "active");
  const computed = [...sortiesAlerts(direction), ...listAlertsBase(direction)];
  const items = [...persisted, ...computed.filter((alertItem) =>
    !persisted.some((notification) => matchesNotification(alertItem, notification.notification!))
  )];
  alertsByDir.set(direction, items);
  return items;
}

export function listNotificationHistory(): AppAlert[] {
  return persistentNotificationAlerts("", "traitee");
}

function persistentNotificationAlerts(direction: string, status: string): AppAlert[] {
  const me = currentProfile()?.id;
  if (!me || DATA.notificationsProfileId !== me) return [];
  const roleKey = currentRole()?.key;
  return ((DATA.notifications || []) as PersistentNotification[])
    .filter((notification) =>
      notification.scope === SCOPE_KEY
      && notification.status === status
      && (DATA.notificationsIsAdmin || notification.profile_id === me)
      && !(status === "active" && notification.type === "ordre_dg" &&
        (direction === "dg" || roleKey === "dg" || roleKey === "dga" || roleKey === "administrateur"))
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .flatMap((notification) => {
      if (status === "active" && notification.view === "controle_gapd" && notification.source_table === "gapd_dossiers") return [];
      const live: { view: string; detail: string; title?: string } | null = status === "active" ? liveOperationsNotification(notification) : {
        view: notification.view || "attente",
        detail: notification.body || "Dossier à consulter.",
      };
      if (!live) return [];
      const title = live.title || notification.title || "Notification persistante";
      return [{
        id: `notification-${notification.id}`,
        title,
        detail: live.detail,
        view: live.view,
        target: {
          sourceTable: notification.source_table || undefined,
          sourceId: notification.source_id
            || (notification.source_table === "dce_ordres_dg" && notification.dedupe_key?.startsWith("ordre-dg:")
              ? notification.dedupe_key.slice("ordre-dg:".length)
              : undefined),
          ref: notification.source_table === "dce_ordres_dg" ? undefined : title,
          title,
          detail: live.detail,
        },
        notification,
      }];
    });
}

/** Recale une notification Opérations sur l'état réel de la commande, pour que le badge « À prendre » suive la liste. */
function liveOperationsNotification(notification: PersistentNotification): { view: string; detail: string; title?: string } | null {
  const storedView = notification.view || "attente";
  const detail = notification.body || "Dossier à consulter.";
  if (notification.source_table === "demandes_decaissement") {
    const roleKey = currentRole()?.key;
    const canFollowOthers = ROLES_SUIVI_DEMANDES_DECAISSEMENT.has(roleKey || "");
    return {
      view: canFollowOthers ? "suivi_demandes_decaissement" : "demande_decaissement",
      detail,
    };
  }

  if (notification.source_table === "demandes_achat" && notification.source_id) {
    const demande = (DATA.demandes || []).find((d: any) => String(d.id) === String(notification.source_id));
    const roleKey = currentRole()?.key;
    const isExecutive = roleKey === "dg" || roleKey === "dga";
    if (demande && isExecutive) {
      if (demande.statut === "attente_dg") {
        return {
          view: "da_confirmer",
          title: "Demande d'achat à confirmer par la DG",
          detail: "La demande attend votre confirmation par la Direction Générale.",
        };
      }
      if (demande.statut === "attente_validation_dg_fournisseur") {
        return {
          view: "fournisseur_achat_a_valider",
          title: "Fournisseur retenu à valider par la DG",
          detail: "Le fournisseur retenu attend votre validation.",
        };
      }
      return null;
    }
    if (demande && ["attente_achats", "consultation_fournisseurs"].includes(demande.statut)) {
      return null;
    }
  }

  if (notification.type === "ordre_dg" && storedView === "attente") {
    const title = `${notification.title || ""} ${notification.body || ""}`;
    if (/mouvement de stock|stock carburant|dossier gapd/i.test(title)) return { view: "gestion_stock", detail };
    if (/intention de commande/i.test(title)) return { view: "intentions_commande", detail };
  }

  if (notification.source_table !== "commandes_clients" || !notification.source_id || storedView !== "attente") {
    return { view: storedView, detail };
  }

  const order = (DATA.commandesClients || []).find((c: any) => String(c.id) === String(notification.source_id));
  if (!order) return { view: storedView, detail };
  if (order.statut === "attente_operations") {
    return { view: "attente", detail: "Commande transmise aux Opérations pour prise en charge." };
  }
  if (order.statut !== "en_cours") return null;

  const citernes = (order.citernes || []).filter((ct: any) => ct?.quantite);
  const toLoad = citernes.filter((ct: any) => !["chargee", "en_livraison", "livree"].includes(String(ct.statut || "en_attente")));
  if (toLoad.length) {
    return {
      view: "bons_a_charger",
      detail: `Commande à traiter par les Opérations — ${toLoad.length} citerne${toLoad.length > 1 ? "s" : ""} à charger.`,
    };
  }
  const delivering = citernes.filter((ct: any) => String(ct.statut || "") === "en_livraison");
  if (delivering.length) {
    return {
      view: "suivi_bl",
      detail: `${delivering.length} citerne${delivering.length > 1 ? "s" : ""} en cours de livraison.`,
    };
  }
  return { view: "encours", detail: "Commande en cours de traitement." };
}

const ALERT_SOURCE_PREFIXES: Array<[string, string]> = [
  ["justif-ap-", "autorisations_paiement"],
  ["apres-da-", "demandes_achat"],
  ["ap-", "autorisations_paiement"],
  ["da-", "demandes_achat"],
  ["eb-pm-", "demandes_achat"],
  ["fournisseur-", "demandes_achat"],
  ["commande-", "commandes_clients"],
  ["cc-", "commandes_clients"],
  ["seuil-", "commandes_clients"],
  ["seu-", "commandes_clients"],
  ["cv-", "commandes_clients"],
  ["decaissement-", "decaissements"],
  ["dc-conf-", "decaissements"],
  ["dc-exec-", "decaissements"],
  ["justif-dc-", "decaissements"],
  ["dc-", "decaissements"],
  ["conge-rh-", "conges"],
  ["conge-", "conges"],
  ["cg-", "conges"],
  ["emp-rh-", "employes"],
  ["empmod-", "employes"],
  ["emp-", "employes"],
  ["employe-modif-", "employes"],
  ["employe-", "employes"],
  ["contrat-travail-", "contrats_travail"],
  ["ctt-", "contrats_travail"],
  ["contrat-signature-", "contrats"],
  ["ct-", "contrats"],
  ["gapd-", "gapd_dossiers"],
  ["imp-", "demandes_impression"],
  ["ao-", "procedures_ao"],
  ["ctr-alerte-", "contrats_travail"],
  ["rb-", "rapprochements_bancaires"],
  ["ft-", "fournisseurs_transport"],
  ["fourn-", "demandes_achat"],
  ["intention-", "intentions_commande"],
  ["suppression-", "deletion_requests"],
  ["ctr-alerte-", "contrats_travail"],
  ["ao-", "procedures_ao"],
  ["reste-", "restes_a_payer"],
  ["creance-", "creances"],
  ["anom-", "anomalies"],
  ["op-", "opportunites"],
  ["appro-caisse-", "parametres_groupe"],
  ["appro-recu-", "parametres_groupe"],
];

function alertTargetFromId(id: string, ref?: string): AlertTarget | undefined {
  const mapping = ALERT_SOURCE_PREFIXES.find(([prefix]) => id.startsWith(prefix));
  if (!mapping) {
    const lookupPrefix = ["ci-", "intl-f-", "intl-r-"].find((prefix) => id.startsWith(prefix));
    if (lookupPrefix) return { sourceId: id.slice(lookupPrefix.length), ref: ref || undefined };
    if (id.startsWith("cit-")) return { ref: ref || undefined };
    return undefined;
  }
  const [prefix, sourceTable] = mapping;
  return { sourceTable, sourceId: id.slice(prefix.length), ref: ref || undefined };
}

function matchesNotification(alertItem: AppAlert, notification: PersistentNotification): boolean {
  if (/(retard|expire|échéance|SLA)/iu.test(alertItem.detail)) return false;
  if (notification.source_id) {
    const mapping = ALERT_SOURCE_PREFIXES.find(([prefix]) => alertItem.id.startsWith(prefix));
    if (mapping) {
      const [prefix, sourceTable] = mapping;
      const suffix = alertItem.id.slice(prefix.length);
      if (notification.source_table === sourceTable && notification.source_id === suffix) return true;
    }
  }

  if (alertItem.id.startsWith("sa-") && notification.source_id) {
    const bankRows = notification.source_table === "cheques_fournisseurs"
      ? DATA.chequesFournisseurs
      : notification.source_table === "ordres_virement"
        ? DATA.ordresVirement
        : [];
    if (bankRows.some((row: any) => row.ref === alertItem.id.slice("sa-".length) && row.id === notification.source_id)) return true;
  }
  if (notification.source_table !== "parametres_groupe") return false;
  const virtualRef = alertItem.id.startsWith("sa-")
    ? alertItem.id.slice("sa-".length)
    : alertItem.id.startsWith("appro-caisse-")
      ? alertItem.id.slice("appro-caisse-".length)
      : alertItem.id.startsWith("appro-recu-")
        ? alertItem.id.slice("appro-recu-".length)
        : null;
  if (virtualRef && notification.dedupe_key.includes(`:${virtualRef}:`)) return true;
  if (alertItem.id.startsWith("intl-f-")) {
    const identity = alertItem.id.slice("intl-f-".length);
    return notification.dedupe_key.includes(`:achats_internationaux:fournisseurs:${identity}:`);
  }
  if (alertItem.id.startsWith("intl-r-")) {
    const identity = alertItem.id.slice("intl-r-".length);
    return notification.dedupe_key.includes(`:achats_internationaux:recherches:${identity}:`);
  }
  if (alertItem.id === "app-config-pending") {
    return notification.dedupe_key.includes(":pending:dce_app_config_pending:");
  }
  if (alertItem.id === "financial-config-pending") {
    return notification.dedupe_key.includes(":pending:dce_parametres_financiers_pending:");
  }
  return false;
}

function sortiesAlerts(direction: string): AppAlert[] {
  if (direction === "controle") {
    // Inclus dans collectCiInbox (badge / file unique) — éviter le double comptage ici.
    return [];
  }
  if (direction === "dg") {
    return sortiesPourDG().map((s) => ({
      id: `sa-${s.ref}`,
      title: s.ref,
      detail: `${s.kind === "appro_caisse" ? "Approvisionnement" : "Sortie d'argent"} à valider — ${s.tiers}`,
      view: s.kind === "appro_caisse" ? "appros_caisse" : "sorties_a_valider",
      target: {
        ref: s.ref,
        title: s.ref,
        detail: `${s.kind === "appro_caisse" ? "Approvisionnement" : "Sortie d'argent"} à valider — ${s.tiers}`,
      },
    }));
  }
  return [];
}

function listAlertsBase(direction: string): AppAlert[] {
  const items: AppAlert[] = [];
  const demandes = scoped<any>(DATA.demandes);
  const paiements = scoped<any>(DATA.paiements);
  const commandes = scoped<any>(DATA.commandesClients);

  if (direction === "secretariat_general") {
    const slaH = Math.max(1, Number(getAppConfig().sgImpressionSlaHeures) || 24);
    for (const d of DATA.demandesImpression || []) {
      if (d.statut === "en_attente") {
        const t = Date.parse(String(d.dateCreation || "").slice(0, 10));
        const late = !Number.isNaN(t) && ((Date.now() - t) / 3600000) >= slaH;
        alert(items, `imp-${d.id}`, d.ref || "Impression", late ? `Impression en retard SLA` : `${d.typeDocument || "Document"} · ${d.demandeur || "demande en attente"}`, "sg_impressions");
      }
    }
    return items;
  }
  if (direction === "rh") {
    const retardJ = Math.max(1, Number(getAppConfig().rhCongeRetardJours) || 3);
    const contratJ = Math.max(1, Number(getAppConfig().rhContratAlerteJours) || 30);
    for (const c of DATA.conges || []) {
      if (c.statut === "attente_dg" || c.statut === "attente_controle_interne") {
        const t = Date.parse(String(c.dateCreation || "").slice(0, 10));
        const late = !Number.isNaN(t) && Math.floor((Date.now() - t) / 86400000) >= retardJ;
        alert(items, `conge-rh-${c.id}`, c.employeNom || c.ref, late ? `Congé en retard · ${statutLabel(c.statut)}` : `Congé · ${statutLabel(c.statut)}`, "rh_conges");
      }
    }
    for (const e of DATA.employes || []) {
      if (e.statutValidationDG === "attente_dg" || e.statutValidationDG === "attente_controle_interne") {
        alert(items, `emp-rh-${e.id}`, e.nom || e.ref, "Dossier employé à valider", "rh_dossiers");
      }
    }
    for (const c of DATA.contratsTravail || []) {
      if (!c.dateFin) continue;
      const left = Math.floor((Date.parse(String(c.dateFin).slice(0, 10)) - Date.now()) / 86400000);
      if (!Number.isNaN(left) && left >= 0 && left <= contratJ) {
        alert(items, `ctr-alerte-${c.id || c.ref}`, c.employeNom || c.ref, `Contrat expire dans ${left} j`, "rh_alertes");
      }
    }
    return items;
  }
  if (direction === "projets_marches") {
    const rappelJ = Math.max(1, Number(getAppConfig().rappelSoumissionJours) || 7);
    for (const p of DATA.proceduresAO || []) {
      if (!p.dateLimiteSoumission) continue;
      const left = Math.floor((Date.parse(String(p.dateLimiteSoumission).slice(0, 10)) - Date.now()) / 86400000);
      if (!Number.isNaN(left) && left >= 0 && left <= rappelJ) {
        alert(items, `ao-${p.id || p.ref}`, p.ref || "AO", `Soumission dans ${left} j — ${p.intitule || ""}`, "pm_procedure_ao");
      }
    }
    return items;
  }
  if (direction === "dg") {
    for (const d of demandes) {
      if (d.statut === "attente_dg") alert(items, `da-${d.id}`, d.ref, "Demande d'achat à confirmer", "attente");
      if (d.statut === "attente_validation_dg_fournisseur") {
        alert(items, `fournisseur-${d.id}`, d.ref, "Fournisseur retenu à valider", "attente");
      }
    }
    for (const p of paiements) if (p.statut === "attente_dg") alert(items, `ap-${p.id}`, p.ref, "Autorisation de paiement à valider", "ap_autoriser");
    for (const c of commandes) {
      if (c.statut === "attente_dg_final") alert(items, `commande-${c.id}`, c.ref, "Commande client à valider", "commandes_a_valider");
    }
    for (const d of scoped<any>(DATA.decaissements)) {
      if (d.statut === "attente_dg") alert(items, `decaissement-${d.id}`, d.ref, "Décaissement à valider", "decaissement_a_valider");
    }
    // DG alerts : uniquement ce qui attend vraiment la DG (pas encore chez le Contrôle).
    for (const e of DATA.employes || []) {
      if (e.statutValidationDG === "attente_dg") {
        alert(items, `employe-${e.id}`, e.nom || e.ref, "Dossier employé à valider", "employes_a_valider");
      }
      if (e.modificationEnAttente?.statut === "attente_dg") {
        alert(items, `employe-modif-${e.id}`, e.nom || e.ref, "Modification du dossier employé à valider", "employes_a_valider");
      }
    }
    for (const c of DATA.contratsTravail || []) {
      if (c.statut === "attente_dg") {
        alert(items, `contrat-travail-${c.id}`, c.ref, "Contrat de travail à valider", "contrats_travail_a_valider");
      }
    }
    for (const c of DATA.conges || []) {
      if (c.statut === "attente_dg") {
        alert(items, `conge-${c.id}`, c.employeNom || c.ref, "Congé à valider", "conges_a_valider");
      }
    }
    for (const i of DATA.intentionsCommande || []) {
      if (i.statut === "attente_dg") alert(items, `intention-${i.id}`, i.ref, "Intention de commande à valider", "intentions_a_valider");
    }
    for (const c of scoped<any>(DATA.contrats)) {
      if (c.statut === "attente_signature_dg") alert(items, `contrat-signature-${c.id}`, c.ref, "Contrat client à signer", "contrats_signature");
    }
    for (const g of DATA.gapd || []) {
      if (g.lettreStatut === "attente_signature_dg") alert(items, `gapd-${g.id || g.ref}`, g.ref, "Lettre GAPD à signer", "gapd_signature");
    }
    for (const d of (DATA.deletionRequests || []).filter((request: any) => request.status === "pending")) {
      alert(items, `suppression-${d.id}`, d.target_ref || "Suppression", "Demande de suppression à approuver", "deletion_requests");
    }

    const roleKey = currentRole()?.key;
    const profileId = currentProfile()?.id;
    const awaitsThisExecutive = (pending: any) =>
      pending?.statut === "attente_dg_dga"
        ? (roleKey === "dg" ? !pending.visaDg : roleKey === "dga" ? !pending.visaDga : false)
        : pending?.statut === "attente_direction"
          && pending.proposeParId !== profileId
          && ((roleKey === "dg" && pending.proposeParRole === "dga")
            || (roleKey === "dga" && pending.proposeParRole === "dg"));
    if (awaitsThisExecutive(DATA.appConfigPending)) {
      alert(items, "app-config-pending", "Configuration", "Proposition à valider", "parametres");
    }
    if (awaitsThisExecutive(DATA.parametresFinanciersPending)) {
      alert(items, "financial-config-pending", "Trésorerie et objectifs", "Proposition à valider", "tresorerie");
    }
    return items;
  }
  if (direction === "achats") {
    for (const d of demandes) {
      if (d.statut === "attente_achats" || d.statut === "consultation_fournisseurs") alert(items, `da-${d.id}`, d.ref, statutLabel(d.statut), "attente");
    }
    for (const p of paiements) {
      if (p.statut === "attente_achats_justificatif") {
        alert(items, `justif-ap-${p.id}`, p.ref, "Facture / justificatif à fournir", "paiements_justificatif");
      }
    }
    for (const d of scoped<any>(DATA.decaissements)) {
      if (d.statut === "attente_achats_justificatif") {
        alert(items, `justif-dc-${d.id}`, d.ref, "Justificatif décaissement à fournir", "paiements_justificatif");
      }
    }
    for (const f of scoped<any>(DATA.facturesTransport || [])) {
      if (!(DATA.paiements || []).some((p: any) => p.dossierRef === f.ref)) {
        alert(items, `ft-${f.id || f.ref}`, f.ref, "Facture transport fournisseur en attente de paiement", "factures_transport");
      }
    }
    return items;
  }
  if (direction === "comptable") {
    const apRetardJ = Math.max(1, Number(getAppConfig().comptaApRetardJours) || 3);
    for (const p of paiements) {
      if (p.statut === "attente_comptable" || p.statut === "autorisee") {
        const late = p.statut === "attente_comptable" && (Number(p.jours) || 0) >= apRetardJ;
        alert(items, `ap-${p.id}`, p.ref, late ? `Paiement · retard (≥ ${apRetardJ} j)` : `Paiement · ${statutLabel(p.statut)}`, "attente");
      }
    }
    for (const d of demandes) {
      if (d.statut === "attente_comptable_pm") {
        alert(items, `eb-pm-${d.id}`, d.ref, "Expression Projets & Marchés à traiter", "eb_projets_marches");
      }
    }
    for (const d of scoped<any>(DATA.decaissements)) {
      if (d.statut === "attente_comptable") {
        alert(items, `dc-conf-${d.id}`, d.ref, "Décaissement à confirmer", "decaissement_a_confirmer");
      } else if (d.statut === "attente_decaissement") {
        alert(items, `dc-exec-${d.id}`, d.ref, "Décaissement à exécuter", "decaissement_a_executer");
      }
    }
    for (const c of commandes) {
      if (c.statut === "attente_comptable_seuil" || c.statut === "attente_controle_seuil") {
        alert(items, `seuil-${c.id}`, c.ref, "Seuil de créance à vérifier", "commandes_clients_seuil");
      }
    }
    for (const r of (DATA.restesAPayer || [])) {
      if (r.statut === "reste_a_payer") {
        alert(items, `reste-${r.ref}`, r.ref, "Reste à payer — à resoumettre / suivre", "restes_a_payer");
      }
    }
    for (const c of scoped(DATA.creances)) {
      if ((Number(c.retard) || 0) > 0) {
        alert(items, `creance-${c.id || c.ref}`, c.ref || c.client, `Créance en retard · ${c.retard} j`, "recouvrement_consult");
      }
    }
    for (const a of (DATA.caisse?.appros || [])) {
      if (a.statut === "attente_direction") {
        alert(items, `appro-caisse-${a.ref}`, a.ref, "Approvisionnement en circuit", "appros_caisse");
      } else if (a.statut === "accordee") {
        alert(items, `appro-recu-${a.ref}`, a.ref, "Réception d'approvisionnement à confirmer", "appros_caisse");
      }
    }
    return items;
  }
  if (direction === "controle") {
    try {
      for (const i of collectCiInbox()) {
        alert(items, i.id, i.ref, `${i.type} · ${i.detail}`, i.view);
      }
    } catch {
      for (const p of paiements) if (p.statut === "attente_controle_interne") alert(items, `ap-${p.id}`, p.ref, `Paiement · ${statutLabel(p.statut)}`, "attente");
      for (const x of intlAViser()) alert(items, `ci-${x.id}`, x.ref, x.detail, x.view);
    }
    for (const a of (DATA.anomalies || [])) {
      if (a.statut !== "cloturee") {
        alert(items, `anom-${a.id || a.ref}`, a.ref || "Anomalie", a.description || a.type || "Anomalie ouverte", "anomalies");
      }
    }
    return items;
  }
  if (direction === "commercial") {
    for (const o of scoped<any>(DATA.opportunites)) {
      if (o.etape !== "gagne" && o.etape !== "perdu") alert(items, `op-${o.id}`, o.client || o.ref, stageLabel(o.etape), "attente");
    }
    for (const c of commandes) {
      if (c.statut === "attente_commercial") {
        alert(items, `cc-${c.id}`, c.ref, statutCommandeLabel(c.statut), "commandes_clients");
      }
    }
    return items;
  }
  if (direction === "operations") {
    for (const c of commandes) if (c.statut === "attente_operations") alert(items, `cc-${c.id}`, c.ref, statutCommandeLabel(c.statut), "attente");
    // Menu Transit (Opérations) — citernes à charger.
    const slaH = Math.max(1, Number(getAppConfig().transitChargementSlaHeures) || 12);
    for (const c of commandes) {
      for (const [index, ct] of (c.citernes || []).entries()) {
        if (ct?.quantite && ct.statut !== "chargee" && ct.statut !== "en_livraison" && ct.statut !== "livree" && (c.statut === "en_cours" || c.statut === "attente_operations")) {
          const late = (Number(c.jours) || 0) * 24 >= slaH;
          alert(items, `cit-${c.id}-${index}`, c.ref || "Commande", late ? `Citerne à charger — retard SLA (${slaH} h)` : "Citerne à charger", "bons_a_charger");
        }
      }
    }
  }
  return items;
}

/** Number of files awaiting the current direction (bell icon and device alerts). */
export function alertCount(direction: string): number {
  return listAlerts(direction).filter(
    (item) => !item.notification?.read_at
  ).length;
}

/** Compte les alertes dont la vue cible est dans la liste (onglet / entrée de menu). */
export function countAlertsForViews(direction: string, views: string[]): number {
  const set = new Set(views.filter(Boolean));
  if (!set.size) return 0;
  const alerts = listAlerts(direction);
  let n = 0;
  for (const a of alerts) if (set.has(a.view)) n++;
  return n;
}
