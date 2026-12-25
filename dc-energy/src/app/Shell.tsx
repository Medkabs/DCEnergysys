import { Component, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Archive, Banknote, Bell, Briefcase, Building2, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, FileSpreadsheet,
  FolderKanban, HardHat, KeyRound, LayoutDashboard, LogOut, Mail, Menu, MessageSquare, Moon,
  Phone, Plus, Printer, ScrollText, Search, Settings, ShieldCheck, ShoppingCart, Sun, Truck, UserCog,
  Users, Wallet, X, type LucideIcon,
} from "lucide-react";
import { closeModal, Modal, openModal, toast } from "@/lib/ui";
import { statutCommandeLabel, statutLabel } from "@/lib/statuts";
import { DATA, commit, getDataVersion, scoped, useData } from "@/store/data";
import { DIRECTION_LABELS, EXECUTIVE_DIRECTIONS, POSITION_LABELS, executiveDirectionLabel, menuGroupKey, type MenuGroup, type MenuItem } from "@/store/roles";
import { loadUserPrefs } from "@/store/appConfig";
import { useAuth } from "@/contexts/AuthContext";
import { activeView, currentDirection, currentPersonIdentity, go, goOwnProfile, returnToOwnProfile, useSession } from "@/store/session";
import { eteindreEtDeconnecter } from "./tvOff";
import { OUVERT_PAR_LIEN_RECUPERATION } from "@/lib/supabase";
import { ChangePasswordModal, NouveauMotDePasseApresLienModal } from "./MotDePasse";
import type { AppRole } from "@/types/auth";
import { alertCount, badgeCount, countAlertsForViews, listAlerts, listNotificationHistory, type AppAlert } from "./badges";
import { marquerNotificationLue, traiterNotificationPersistante } from "@/store/notifications";
import { useDeviceAlerts } from "@/lib/deviceNotifications";
import { resolveSearchTarget, runGlobalSearch } from "./globalSearch";
import { AppelsHost, AppelsPickerHost, openAppelsPicker } from "./Appels";
import { APPEL_LOG_UPDATED_EVENT, compterNotificationsAppels } from "@/lib/appelLogs";
import { MessagerieHost, openMessagerieModal, rafraichirBadgeMessagerie, useMessagerieUnread } from "./Messagerie";
import { getNavSeenVersion, markViewSeen, subscribeNavSeen } from "./navSeen";
import { loadNavUsage, recordNavUsage, type NavUsage } from "./navUsage";
import { toggleTheme, useTheme } from "./theme";
import { BrandLogo } from "./Logo";
import { resolveView } from "./viewMap";
import { OrdreDGBanner } from "./OrdresDG";
import { mouvementStockPourOrdre, vueDeOrdre } from "@/store/ordresDG";
import { AideDrawer, AideNavButton, TutorialTour, useRoleTutorial } from "./Tutorial";

type NavTab = { id: string; label: string; match?: string[]; dir?: string };
const NAV_TAB_PROMOTION_THRESHOLD = 3;

function AccordionMenuSection({
  group,
  index,
  expanded,
  onToggle,
  children,
}: {
  group: MenuGroup;
  index: number;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const itemsId = `crm-pill-items-${index}`;
  return (
    <div className="pill-section">
      <button
        type="button"
        className="pill-section-toggle"
        aria-expanded={expanded}
        aria-controls={itemsId}
        onClick={onToggle}
      >
        <span className="pill-section-title">{group.group}</span>
        <ChevronDown className={expanded ? "expanded" : ""} size={14} aria-hidden="true" />
      </button>
      <div id={itemsId} hidden={!expanded}>{children}</div>
    </div>
  );
}

const ALERT_TARGET_DATA_KEYS: Record<string, string> = {
  demandes_decaissement: "demandesDecaissement",
  dce_ordres_dg: "ordresDG",
  mouvements_stock: "mouvementsStock",
  demandes_achat: "demandes",
  autorisations_paiement: "paiements",
  commandes_clients: "commandesClients",
  decaissements: "decaissements",
  conges: "conges",
  employes: "employes",
  contrats_travail: "contratsTravail",
  contrats: "contrats",
  gapd_dossiers: "gapd",
  demandes_impression: "demandesImpression",
  rapprochements_bancaires: "rapprochementsBancaires",
  fournisseurs_transport: "fournisseursTransport",
  intentions_commande: "intentionsCommande",
  deletion_requests: "deletionRequests",
  procedures_ao: "proceduresAO",
  restes_a_payer: "restesAPayer",
  creances: "creances",
  anomalies: "anomalies",
  opportunites: "opportunites",
};

function dossierRows(value: any, depth = 0, seen = new WeakSet<object>()): any[] {
  if (!value || typeof value !== "object" || depth > 5 || seen.has(value)) return [];
  seen.add(value);
  if (Array.isArray(value)) {
    return value.flatMap((row) => [
      row && typeof row === "object" && ("id" in row || "ref" in row) ? row : null,
      ...dossierRows(row, depth + 1, seen),
    ].filter(Boolean));
  }
  return Object.values(value).flatMap((nested) => dossierRows(nested, depth + 1, seen));
}

function dossierAlerteCible(target: AppAlert["target"]): any | null {
  if (!target) return null;
  const matchesId = (row: any) => target.sourceId
    && [row.id, row.ref].some((value) => String(value || "") === target.sourceId);
  const matchesRef = (row: any) => target.ref
    && [row.ref, row.id].some((value) => String(value || "") === target.ref);
  const preferred = target.sourceTable && ALERT_TARGET_DATA_KEYS[target.sourceTable]
    ? scoped<any>(DATA[ALERT_TARGET_DATA_KEYS[target.sourceTable]] || [])
    : [];
  const rows = scoped<any>(dossierRows(DATA));
  const match = preferred.find(matchesId)
    || rows.find(matchesId)
    || preferred.find(matchesRef)
    || rows.find(matchesRef)
    || null;
  if (target.sourceTable === "dce_ordres_dg" && match?.table) {
    const sourceKey = ALERT_TARGET_DATA_KEYS[match.table];
    const source = sourceKey && match.ref ? scoped<any>(DATA[sourceKey] || []).find((row) =>
      [row.id, row.ref, row.reference].some((value) => String(value || "") === String(match.ref))
    ) : null;
    const resolved = source || (match.table === "mouvements_stock" ? mouvementStockPourOrdre(match) : null);
    if (resolved) {
      return {
        ...resolved,
        table: match.table,
        ref: resolved.ref || resolved.reference || match.ref,
        sourceResolved: true,
        objet: match.objet,
        action: match.action,
        detail: match.detail,
      };
    }
  }
  return match;
}

function AlertDossierTarget({ target, onClose }: { target: AppAlert["target"]; onClose: () => void }) {
  if (!target) return null;
  const dossier = dossierAlerteCible(target);
  const isOrdreDG = target.sourceTable === "dce_ordres_dg";
  const reference = dossier?.ref || dossier?.reference || (isOrdreDG ? dossier?.objet : target.ref) || target.ref || target.sourceId || "Dossier";
  const summary = dossier && [
    dossier.titre, dossier.objet, dossier.action, dossier.detail, dossier.raison, dossier.description, dossier.nom, dossier.fournisseur,
    dossier.client, dossier.employeNom,
  ].find((value) => typeof value === "string" && value.trim());
  const status = dossier?.statut || dossier?.status || dossier?.etape;
  const amount = dossier?.montant;
  return (
    <div className="panel" style={{ maxWidth: 1180, marginBottom: 14 }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
        <div>
          <div className="rowtitle">Dossier ouvert depuis l’alerte : {reference}</div>
          <div className="rowsub">{target.detail || target.title || "Dossier signalé"}</div>
        </div>
        <button type="button" className="btn ghost sm" aria-label="Fermer le dossier ciblé" onClick={onClose}><X size={14} /></button>
      </div>
      {summary ? <div style={{ marginTop: 8 }}>{summary}</div> : null}
      {isOrdreDG && dossier?.table === "mouvements_stock" && dossier.sourceResolved ? (
        <div className="rowsub" style={{ marginTop: 6 }}>
          {[dossier.type === "entree" ? "Entrée" : "Sortie", dossier.produit, dossier.quantite != null ? `${Number(dossier.quantite).toLocaleString("fr-FR")} L` : null, dossier.date].filter(Boolean).join(" · ")}
        </div>
      ) : null}
      {status ? <div className="rowsub" style={{ marginTop: 4 }}>Statut : {status}</div> : null}
      {typeof amount === "number" ? <div className="rowsub">Montant : {amount.toLocaleString("fr-FR")} GNF</div> : null}
      {isOrdreDG && dossier?.table === "mouvements_stock" && !dossier?.sourceResolved
        ? <div className="rowsub" style={{ marginTop: 6 }}>L’ordre est chargé, mais sa référence de mouvement n’a pas été enregistrée.</div>
        : null}
      {!dossier ? <div className="rowsub" style={{ marginTop: 6 }}>La vue de traitement est ouverte, mais le dossier n’est pas chargé dans les données locales.</div> : null}
    </div>
  );
}

function targetRecordElement(root: HTMLElement, identifiers: string[]): HTMLElement | null {
  const exactNodes = Array.from(root.querySelectorAll<HTMLElement>("td, .ref, .rowtitle, a, [data-ref], [data-record-id], h1, h2, h3"));
  const exact = exactNodes.find((node) => identifiers.includes((node.textContent || "").trim()));
  const match = exact || Array.from(root.querySelectorAll<HTMLElement>(
    "tr, [role='row'], [data-record-id], [data-ref], article, .card, .alert-item, .dossier-card, .record-card",
  )).find((node) => {
    const text = (node.textContent || "").trim();
    return identifiers.some((identifier) => {
      const escaped = identifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, "iu").test(text);
    });
  });
  if (!match) return null;
  const record = match.closest<HTMLElement>(
    "tr, [role='row'], [data-record-id], [data-ref], article, .card, .alert-item, .dossier-card, .record-card",
  );
  if (record) return record;
  let node = match;
  while (node.parentElement && node.parentElement !== root) {
    const parent = node.parentElement;
    const className = node.getAttribute("class");
    const repeated = Array.from(parent.children).filter((sibling) =>
      sibling.tagName === node.tagName && sibling.getAttribute("class") === className,
    );
    if (repeated.length > 1) return node;
    node = parent;
  }
  return match;
}

function DossierTargetView({
  target, highlight, viewKey, requestKey, dataVersion, children,
}: {
  target: AppAlert["target"];
  highlight?: string;
  viewKey: string;
  requestKey: unknown;
  dataVersion: number;
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const focusedRef = useRef<HTMLElement | null>(null);
  const lastRequestRef = useRef<unknown>(null);
  const dossier = dossierAlerteCible(target);
  const identifiers = [
    highlight,
    target?.ref,
    dossier?.ref,
    dossier?.reference,
    dossier?.numero,
    dossier?.code,
    dossier?.nom,
    dossier?.titre,
    dossier?.employeNom,
    target?.title,
    target?.sourceId,
  ].filter((value): value is string => typeof value === "string" && value.trim().length >= 3)
    .map((value) => value.trim());
  const identifierKey = [...new Set(identifiers)].join("\u001f");

  useEffect(() => {
    if (!identifierKey) {
      focusedRef.current?.classList.remove("notification-target-focus");
      focusedRef.current = null;
      lastRequestRef.current = requestKey;
      return;
    }
    if (lastRequestRef.current === requestKey && focusedRef.current?.isConnected) return;
    const frame = requestAnimationFrame(() => {
      const root = rootRef.current;
      const element = root && targetRecordElement(root, [...new Set(identifiers)]);
      if (!element) return;
      focusedRef.current?.classList.remove("notification-target-focus");
      element.classList.add("notification-target-focus");
      element.scrollIntoView({ behavior: "smooth", block: "center" });
      focusedRef.current = element;
      lastRequestRef.current = requestKey;
    });
    return () => cancelAnimationFrame(frame);
  }, [identifierKey, viewKey, requestKey, dataVersion]);

  return <div ref={rootRef} style={{ display: "contents" }}>{children}</div>;
}

const BOARD: NavTab = { id: "dashboard", label: "Tableau de bord" };
const BESOINS: NavTab = { id: "expression_besoin", label: "Besoins", match: ["expression_besoin", "pm_expression_besoin"] };
const MON_RH: NavTab = { id: "mon_rh", label: "Mon RH" };

/** Vues DG/DGA « Décisions » (hors signatures / caisse, qui ont leurs propres onglets). */
const DG_DECISIONS_VIEWS = [
  "attente", "da_confirmer", "ap_autoriser", "decaissement_a_valider", "sorties_a_valider",
  "commandes_a_valider", "deletion_requests", "fournisseur_achat_a_valider", "intentions_a_valider",
  "employes_a_valider", "contrats_travail_a_valider", "conges_a_valider", "parametres", "tresorerie",
];

/** File unique Contrôle — toutes les vues de la boîte CI. */
const CI_FILE_VIEWS = [
  "attente", "ap_view", "da_view", "decaissement_a_verifier", "sorties_a_verifier",
  "seuils_a_valider", "commandes_vente_a_valider", "fournisseur_achat_a_valider", "contrats_a_valider",
  "fournisseurs_a_valider", "employes_a_valider", "contrats_travail_a_valider",
  "rapprochements_a_valider", "conges_a_valider", "intl_fournisseurs", "intl_prix",
  "modifs_apres_coup", "appros_caisse", "audit_fraude_carburant",
];

/** Visible pills. Everything else stays in Plus. */
const ROLE_TABS: Record<string, NavTab[]> = {
  dg: [
    BOARD,
    { id: "attente", label: "Décisions", match: DG_DECISIONS_VIEWS },
    { id: "commandes_vue_ensemble", label: "Commandes", match: ["commandes_vue_ensemble", "contrats_signature", "gapd_signature"] },
    { id: "situation_caisse", label: "Caisse", match: ["situation_caisse", "appros_caisse"] },
  ],
  dga: [
    BOARD,
    { id: "attente", label: "Décisions", match: DG_DECISIONS_VIEWS },
    { id: "commandes_vue_ensemble", label: "Commandes", match: ["commandes_vue_ensemble", "contrats_signature", "gapd_signature"] },
    { id: "situation_caisse", label: "Caisse", match: ["situation_caisse", "appros_caisse"] },
  ],
  administrateur: [
    BOARD,
    { id: "attente", label: "Décisions", match: DG_DECISIONS_VIEWS },
    { id: "commandes_vue_ensemble", label: "Commandes", match: ["commandes_vue_ensemble", "contrats_signature", "gapd_signature"] },
    { id: "situation_caisse", label: "Caisse", match: ["situation_caisse", "appros_caisse"] },
    { id: "administration", label: "Comptes" },
  ],
  achats: [
    BOARD,
    MON_RH,
    BESOINS,
    { id: "attente", label: "Demandes", match: ["attente", "locaux", "historique", "bc"] },
    { id: "paiements_justificatif", label: "Justificatifs", match: ["paiements_justificatif"] },
    { id: "internationaux", label: "Intl", match: ["internationaux", "intl_fournisseurs", "intl_prix", "intl_commandes", "intl_factures", "intl_base_prix"] },
    { id: "fournisseurs", label: "Fournisseurs", match: ["fournisseurs", "contrats_fournisseurs"] },
    { id: "decaissement", label: "Décaissement" },
  ],
  comptable: [
    BOARD,
    MON_RH,
    BESOINS,
    { id: "attente", label: "Paiements", match: ["attente", "factures_fourn", "executes", "restes_a_payer", "commandes_clients_seuil", "eb_projets_marches", "decaissement_a_confirmer", "decaissement_a_executer"] },
    { id: "tresorerie", label: "Trésorerie", match: ["tresorerie", "reporting_financier", "gapd", "structure_prix", "garanties_carburant", "facture_sonap", "prevision_factures", "decade_douane", "da_douane"] },
    { id: "caisse_journal", label: "Caisse", match: ["caisse_journal", "appros_caisse", "rapprochement_bancaire", "sorties_suivi", "cheques_fournisseurs", "ordres_virement", "cheques_clients"] },
    { id: "factures_clients", label: "Clients", match: ["factures_clients", "recouvrement_consult", "profils_clients", "bc_charges", "fournisseurs_a_enregistrer"] },
  ],
  controle: [
    BOARD,
    MON_RH,
    BESOINS,
    { id: "attente", label: "À vérifier", match: CI_FILE_VIEWS },
    { id: "anomalies", label: "Anomalies", match: ["anomalies", "nouvelle_anomalie", "cartographie_risques", "investigations_ci", "dossier_360"] },
    { id: "antifraude_action", label: "Anti-fraude", match: ["antifraude_action", "stock_temps_reel", "gestion_stock_consult", "audit_fraude_carburant", "controle_caisses"] },
    { id: "conformite", label: "Conformité", match: ["conformite", "audit_export", "ventes_mois", "echantillonnage", "segregation_fonctions", "evaluation_fournisseurs", "controle_cheques_virements", "controle_gapd"] },
  ],
  commercial: [
    BOARD,
    MON_RH,
    BESOINS,
    { id: "attente", label: "Pipeline", match: ["attente", "devis", "campagnes", "contrats", "contenus"] },
    { id: "profils_clients", label: "Clients", match: ["profils_clients", "prospects", "recouvrement", "contrats"] },
    { id: "commandes_clients", label: "Commandes", match: ["commandes_clients", "nouvelle_commande_client", "commandes_en_cours", "bc_charges"] },
  ],
  operations: [
    BOARD,
    MON_RH,
    BESOINS,
    { id: "attente", label: "À prendre", match: ["attente"] },
    { id: "encours", label: "En cours", match: ["encours", "bl", "suivi_bl", "enlevements"] },
    { id: "bons_a_charger", label: "À charger", match: ["bons_a_charger", "transit_file"] },
    { id: "bons_charges", label: "Chargés", match: ["bons_charges"] },
    { id: "gestion_stock", label: "Stock", match: ["gestion_stock", "intentions_commande"] },
  ],
  /** Ex-rôle Transitaire — même direction Opérations, onglets centrés chargement. */
  transitaire: [
    BOARD,
    MON_RH,
    BESOINS,
    { id: "transit_dashboard", label: "Transit", match: ["transit_dashboard", "transit_file", "bons_a_charger", "bons_charges"] },
    { id: "bons_a_charger", label: "À charger", match: ["bons_a_charger"] },
    { id: "bons_charges", label: "Chargés", match: ["bons_charges"] },
  ],
  projets_marches: [
    BOARD,
    MON_RH,
    BESOINS,
    { id: "pm_marches", label: "Marchés", match: ["pm_marches", "pm_nouveau_marche"] },
    { id: "pm_procedure_ao", label: "Appels d'offre", match: ["pm_procedure_ao", "pm_dossiers_ao", "pm_documents_admin"] },
    { id: "pm_projets", label: "Projets", match: ["pm_projets", "pm_nouveau_projet", "pm_financements"] },
    { id: "pm_contrats", label: "Contrats", match: ["pm_contrats", "pm_rentabilite"] },
  ],
  secretariat_general: [
    BOARD,
    MON_RH,
    BESOINS,
    { id: "sg_archives", label: "Archives", match: ["sg_archives", "sg_nouvelle_archive", "sg_classeur"] },
    { id: "sg_courrier", label: "Courrier", match: ["sg_courrier", "sg_nouveau_courrier"] },
    { id: "sg_pv", label: "Réunions", match: ["sg_pv", "sg_nouveau_pv"] },
    { id: "sg_notes", label: "Notes", match: ["sg_notes", "sg_nouvelle_note"] },
    { id: "sg_impressions", label: "Impressions", match: ["sg_impressions", "sg_historique_impressions"] },
  ],
  rh: [
    BOARD,
    MON_RH,
    BESOINS,
    { id: "rh_effectifs", label: "Employés", match: ["rh_effectifs", "rh_dossiers", "rh_nouveau_dossier", "rh_fiche", "rh_documents", "rh_recrutement", "rh_onboarding", "rh_contrats"] },
    { id: "rh_absences", label: "Congés", match: ["rh_absences", "rh_conges", "rh_nouveau_conge", "rh_alertes", "rh_rapports", "rh_pointage"] },
    { id: "rh_paie", label: "Paie", match: ["rh_paie", "rh_performance", "rh_parametres"] },
  ],
};

function tabsFor(roleKey: string): NavTab[] {
  return ROLE_TABS[roleKey] || ROLE_TABS.dg;
}

const NAV_ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  mon_rh: Users,
  attente: ClipboardList,
  expression_besoin: ShoppingCart,
  pm_expression_besoin: ShoppingCart,
  decaissement: Wallet,
  locaux: ShoppingCart,
  internationaux: ShoppingCart,
  fournisseurs: Building2,
  contrats: ScrollText,
  prospects: Users,
  commandes_clients: Truck,
  encours: Truck,
  pm_vue_dg: FolderKanban,
  pm_marches: FolderKanban,
  pm_projets: HardHat,
  transit_vue_dg: Truck,
  transit_dashboard: Truck,
  transit_file: Truck,
  bons_a_charger: Truck,
  bons_charges: Truck,
  rh_dossiers: Users,
  sg_archives: Archive,
  sg_courrier: Mail,
  sg_pv: Archive,
  sg_notes: Mail,
  sg_impressions: Printer,
  anomalies: ShieldCheck,
  antifraude_action: ShieldCheck,
  paiements_justificatif: Wallet,
  factures_clients: Banknote,
  rh_paie: Users,
  audit_export: FileSpreadsheet,
  export: FileSpreadsheet,
  tresorerie: Banknote,
  recouvrement: Banknote,
  parametres: Settings,
  administration: UserCog,
  reset_donnees: Settings,
  department_home: Building2,
};

function iconFor(id: string): LucideIcon {
  if (NAV_ICONS[id]) return NAV_ICONS[id];
  if (id.startsWith("rh_")) return Users;
  if (id.startsWith("sg_")) return Archive;
  if (id.startsWith("pm_")) return FolderKanban;
  if (id.includes("decaissement") || id.includes("paiement") || id.includes("facture")) return Wallet;
  if (id.includes("contrat")) return ScrollText;
  if (id.includes("stock") || id.includes("intention")) return Truck;
  return Briefcase;
}

function formatHitStatut(type: string, statut?: string) {
  if (!statut) return null;
  if (type === "commande") return statutCommandeLabel(statut);
  if (type === "vue" || type === "message") return null;
  try {
    return statutLabel(statut) || statut;
  } catch {
    return statut;
  }
}

function GlobalSearch({
  searchOpen,
  setSearchOpen,
}: {
  searchOpen: boolean;
  setSearchOpen: (v: boolean) => void;
}) {
  const data = useData();
  const { role } = useSession();
  const [q, setQ] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        if (!q.trim()) setSearchOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
      if (e.key === "Escape" && searchOpen) {
        setQ("");
        setSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); window.removeEventListener("keydown", onKey); };
  }, [q, searchOpen, setSearchOpen]);

  useEffect(() => {
    if (searchOpen) inputRef.current?.focus();
  }, [searchOpen]);

  const query = q.trim();
  const deferredQuery = useDeferredValue(query);
  const searchReady = searchOpen && deferredQuery.length >= 2;
  const results = useMemo(
    () => (searchReady
      ? runGlobalSearch(data, deferredQuery, { menu: role?.menu, direction: role?.direction, limit: 36 })
      : []),
    [searchReady, deferredQuery, data, role?.menu, role?.direction],
  );
  const searching = searchOpen && query.length >= 2 && deferredQuery !== query;

  const menuIds = useMemo(
    () => new Set((role?.menu || []).flatMap((g) => g.items.map((i) => i.id))),
    [role?.menu],
  );

  const closeSearch = () => {
    setQ("");
    setSearchOpen(false);
  };

  const openHit = (hit: ReturnType<typeof runGlobalSearch>[number]) => {
    const target = resolveSearchTarget(hit, menuIds);
    if (!target) {
      toast("Aucun écran accessible pour ce résultat avec votre profil.");
      return;
    }
    go(target, hit.ref ? { highlight: hit.ref } : null);
    closeSearch();
  };

  return (
    <div className="search-slot" ref={boxRef}>
      {searchOpen ? (
        <div className="search-wrap open">
          <Search size={15} className="search-ico" />
          <input
            ref={inputRef}
            className="search"
            autoFocus
            placeholder="Client, référence, dossier…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onBlur={() => { if (!q.trim()) setSearchOpen(false); }}
            onKeyDown={(e) => {
              if (e.key === "Escape") { e.preventDefault(); closeSearch(); }
              if (e.key === "Enter" && results[0]) { e.preventDefault(); openHit(results[0]); }
            }}
          />
          <button
            type="button"
            className="search-clear search-clear-mobile"
            onMouseDown={(e) => e.preventDefault()}
            onClick={closeSearch}
            aria-label="Fermer la recherche"
          >
            <X size={14} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="crm-icon"
          onClick={() => setSearchOpen(true)}
          title="Rechercher"
          aria-label="Rechercher"
        >
          <Search size={17} />
        </button>
      )}
      {searchOpen && query.length >= 2 ? (
        <div className="search-pop">
          {searching ? (
            <div className="search-empty">Recherche…</div>
          ) : results.length === 0 ? (
            <div className="search-empty">
              Aucun dossier.
              {role?.direction === "secretariat_general"
                ? " La recherche SG ne couvre pas les commandes, achats ni paiements."
                : ""}
            </div>
          ) : results.map((hit, i) => {
            const statutTxt = formatHitStatut(hit.type, hit.statut);
            return (
              <button
                key={`${hit.type}-${hit.id}-${i}`}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => openHit(hit)}
              >
                <strong>{hit.title}</strong>
                <div className="muted">
                  {hit.typeLabel}
                  {hit.subtitle ? ` · ${hit.subtitle}` : ""}
                  {statutTxt ? ` · ${statutTxt}` : ""}
                </div>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

const APP_ROLE_LABEL: Record<AppRole, string> = {
  administrateur: "Administrateur",
  dg: "Directeur Général",
  dga: "DG Adjoint",
  achats: "Achats",
  comptable: "Comptabilité",
  comptabilite: "Comptabilité",
  controle: "Contrôle interne",
  commercial: "Commercial",
  operations: "Opérations",
  directeur_operations: "Opérations",
  projets_marches: "Projets & marchés",
  secretariat_general: "Secrétariat général",
  rh: "Ressources Humaines",
  transitaire: "Transitaire",
};

function AlertsBell({ direction, hasAttente }: { direction: string; hasAttente: boolean }) {
  useData();
  const { role } = useSession();
  const [open, setOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  useLayoutEffect(() => {
    if (!open || window.innerWidth > 640) return;
    const positionPanel = () => {
      const anchor = ref.current?.getBoundingClientRect();
      const panel = panelRef.current;
      if (!anchor || !panel) return;
      const margin = 12;
      const left = Math.max(margin, Math.min(
        anchor.right - panel.offsetWidth,
        window.innerWidth - panel.offsetWidth - margin,
      ));
      panel.style.left = `${left}px`;
      panel.style.top = `${anchor.bottom + 8}px`;
    };
    positionPanel();
    window.addEventListener("resize", positionPanel);
    window.addEventListener("scroll", positionPanel, true);
    return () => {
      window.removeEventListener("resize", positionPanel);
      window.removeEventListener("scroll", positionPanel, true);
    };
  }, [open]);
  // Closed: count only. Open: reuse cached listAlerts for the panel.
  const pendingCount = alertCount(direction);
  const unreadCount = listAlerts(direction).filter(
    (item) => Boolean(item.notification && !item.notification.read_at),
  ).length;
  const items = open ? (showHistory ? listNotificationHistory() : listAlerts(direction)) : null;

  const ouvrirAlerte = (item: AppAlert) => {
    setOpen(false);
    const ordre = item.target?.sourceTable === "dce_ordres_dg"
      ? (DATA.ordresDG || []).find((row: any) => String(row.id) === String(item.target?.sourceId))
      : null;
    const executive = role?.key === "dg" || role?.key === "dga" || role?.key === "administrateur";
    const view = ordre
      ? vueDeOrdre(ordre)
      : item.target?.sourceTable === "commandes_clients" && role?.direction === "commercial"
        ? "commandes_clients"
        : item.view;
    const targetView = executive && ordre?.dir && ordre.dir !== "dg" ? `${ordre.dir}:${view}` : view;
    go(targetView, item.target ? { notificationTarget: item.target } : null);
    if (!item.notification) return;
    void marquerNotificationLue(item.notification).then((readAt) => {
      const current = (DATA.notifications || []).find((notification: any) => notification.id === item.notification?.id);
      if (current && readAt) {
        current.read_at = readAt;
        commit();
      }
    }).catch((error) => {
      console.error("[notification read]", error);
      toast(error instanceof Error ? error.message : "La notification n'a pas pu être marquée comme lue.");
    });
  };

  const traiterAlerte = async (item: AppAlert) => {
    if (!item.notification) return;
    try {
      const processedAt = await traiterNotificationPersistante(item.notification);
      const current = (DATA.notifications || []).find((notification: any) => notification.id === item.notification?.id);
      if (current) {
        current.status = "traitee";
        current.processed_at = processedAt;
      }
      commit();
      toast("Notification marquée comme traitée.");
    } catch (error) {
      console.error("[notification process]", error);
      toast(error instanceof Error ? error.message : "Le traitement de la notification a échoué.");
    }
  };

  return (
    <div className="alerts-anchor" ref={ref}>
      <button
        type="button"
        className={`crm-icon${unreadCount > 0 ? " has-alerts" : ""}`}
        title={unreadCount > 0
          ? `${unreadCount} notification${unreadCount > 1 ? "s" : ""} non lue${unreadCount > 1 ? "s" : ""}`
          : pendingCount > 0 ? `${pendingCount} activité${pendingCount > 1 ? "s" : ""} en attente` : "Alertes"}
        aria-label={unreadCount > 0
          ? `Alertes, ${unreadCount} notification${unreadCount > 1 ? "s" : ""} non lue${unreadCount > 1 ? "s" : ""}`
          : pendingCount > 0 ? `Alertes, ${pendingCount} activité${pendingCount > 1 ? "s" : ""} en attente` : "Alertes"}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Bell size={17} />
        {unreadCount > 0 && <span className="dot">{unreadCount}</span>}
      </button>
      {open && items && (
        <div className="dropdown alerts" ref={panelRef} role="menu">
          <div className="dd-head">
            <div className="rowtitle">Alertes</div>
            <div className="rowsub">{showHistory ? `${items.length} notification${items.length === 1 ? "" : "s"} traitée${items.length === 1 ? "" : "s"}` : items.length ? `${items.length} activité${items.length > 1 ? "s" : ""} en attente` : "Aucune activité en attente"}</div>
          </div>
          <div className="alert-tabs">
            <button type="button" className={!showHistory ? "active" : ""} onClick={() => setShowHistory(false)}>En attente</button>
            <button type="button" className={showHistory ? "active" : ""} onClick={() => setShowHistory(true)}>Historique</button>
          </div>
          {items.length === 0 && <div className="alert-empty">{showHistory ? "Aucune notification traitée." : "Rien n'attend votre action pour le moment."}</div>}
          {items.map((item) => {
            const unread = !showHistory && Boolean(item.notification && !item.notification.read_at);
            return (
              <div key={item.id} className={`alert-entry${unread ? " is-unread" : ""}`}>
                <button type="button" className={`alert-row${unread ? " is-unread" : ""}`} role="menuitem" onClick={() => ouvrirAlerte(item)}>
                  <span className="alert-copy">
                    <span className="alert-title-line">
                      <span className="rowtitle">{item.title}</span>
                      {unread ? <span className="alert-unread-label">Non lue</span> : null}
                    </span>
                    <span className="rowsub">{item.detail}</span>
                  </span>
                </button>
                {!showHistory && item.notification?.status === "active" &&
                  (item.notification.type === "workflow" || item.notification.type === "ordre_dg") && (
                  <button type="button" className="btn ghost sm alert-process" onClick={() => void traiterAlerte(item)}>
                    Marquer comme traitée
                  </button>
                )}
              </div>
            );
          })}
          {!showHistory && hasAttente && items.length > 0 && (
            <button type="button" onClick={() => { setOpen(false); go("attente"); }}>Voir toute la file</button>
          )}
          <button type="button" className="alert-device" onClick={() => { setOpen(false); go("parametres"); }}>
            Bannières sur cet appareil — Paramètres
          </button>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { role, profile, actingAs } = useSession();
  const { profile: authProfile } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  if (!role) return null;
  const dbRole = authProfile?.role && authProfile.role in APP_ROLE_LABEL ? APP_ROLE_LABEL[authProfile.role] : null;
  const person = authProfile?.full_name || role.person;
  const departmentPosition = role.department
    && ["director", "employee", "specialist"].includes(role.positionLevel);
  const displayedRole = dbRole && departmentPosition
    ? `${dbRole} · ${POSITION_LABELS[role.positionLevel]}`
    : dbRole || role.label.replace(" — DC Energy", "");
  return (
    <div className="crm-user" ref={ref} onClick={() => setOpen(!open)}>
      <div className="crm-av">{role.initials}</div>
      <div className="crm-who">
        <div className="n">{person}</div>
        <div className="r">{displayedRole}</div>
      </div>
      <ChevronDown size={14} />
      {open && (
        <div className="dropdown" onClick={(e) => e.stopPropagation()}>
          <div className="dd-head"><div className="rowtitle">{person}</div><div className="rowsub">{profile?.email}{dbRole ? ` · ${authProfile?.role}` : ""}</div></div>
          {actingAs && (
            <button onClick={() => { setOpen(false); returnToOwnProfile(); }}>
              <LayoutDashboard size={15} /> Retour au profil {role.key === "dga" ? "DGA" : role.key === "dg" ? "DG" : "administrateur"}
            </button>
          )}
          <button onClick={() => { setOpen(false); openModal(<ChangePasswordModal />); }}><KeyRound size={15} /> Changer mon mot de passe</button>
          <button onClick={() => { setOpen(false); go("parametres"); }}><Settings size={15} /> Paramètres</button>
          {role.key === "administrateur" && (
            <button onClick={() => { setOpen(false); go("administration"); }}><UserCog size={15} /> Comptes utilisateurs</button>
          )}
          <button className="danger" onClick={() => { setOpen(false); void eteindreEtDeconnecter(); }}><LogOut size={15} /> Se déconnecter</button>
        </div>
      )}
    </div>
  );
}

class ViewBoundary extends Component<{ children: ReactNode; viewKey: string }, { error: any }> {
  state = { error: null as any };
  static getDerivedStateFromError(error: any) { return { error }; }
  componentDidUpdate(prev: any) { if (prev.viewKey !== this.props.viewKey && this.state.error) this.setState({ error: null }); }
  componentDidCatch(error: any) { console.error(error); }
  render() {
    if (this.state.error) {
      return (
        <div className="panel">
          <div className="alert-box danger">
            <b>Cet écran a rencontré une erreur.</b><br />
            {String(this.state.error?.message || this.state.error)}
          </div>
          <div style={{ marginTop: 12 }}><button className="btn ghost" onClick={() => go("dashboard")}>Retour au tableau de bord</button></div>
        </div>
      );
    }
    return this.props.children;
  }
}

function useNavSeenTick() {
  return useSyncExternalStore(subscribeNavSeen, getNavSeenVersion, getNavSeenVersion);
}

/** La DG / DGA ont accès à tous les rôles — seule la gestion des comptes reste réservée à l'administrateur. */
const LEADERSHIP_DATA_ENTRY_VIEWS = new Set(["administration"]);

let recuperationOuverte = false;

export function Shell() {
  const { role, view, profile, params } = useSession();
  const profileId = profile?.id || profile?.email || role?.key || "anon";
  useData();
  const dataVersion = getDataVersion();
  useNavSeenTick();
  const unread = useMessagerieUnread();
  const [notificationsAppels, setNotificationsAppels] = useState(0);
  const theme = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [modsOpen, setModsOpen] = useState(false);
  const [dirOpen, setDirOpen] = useState<string | null>(null);
  const [drawerGroupChoice, setDrawerGroupChoice] = useState<{
    context: string;
    groupKey: string | null;
  } | null>(null);
  const [popupGroupChoice, setPopupGroupChoice] = useState<{
    context: string;
    groupKey: string | null;
  } | null>(null);
  const [navUsage, setNavUsage] = useState<NavUsage>(() =>
    role ? loadNavUsage(profileId, role.key) : {}
  );
  const lastTrackedNavVisitRef = useRef("");
  const [searchOpen, setSearchOpen] = useState(false);
  const navScrollRef = useRef<HTMLElement | null>(null);
  const [navScroll, setNavScroll] = useState({ left: false, right: false });
  const [menuPosition, setMenuPosition] = useState({ left: 12, top: 80 });
  const isExecutive = role?.key === "dg" || role?.key === "dga" || role?.key === "administrateur";
  const tuto = useRoleTutorial();

  const updateNavScroll = () => {
    const nav = navScrollRef.current;
    if (!nav) return;
    const next = {
      left: nav.scrollLeft > 1,
      right: nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 1,
    };
    setNavScroll((current) =>
      current.left === next.left && current.right === next.right ? current : next
    );
  };

  useEffect(() => {
    rafraichirBadgeMessagerie();
    const i = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      rafraichirBadgeMessagerie();
    }, 45000);
    return () => clearInterval(i);
  }, [profile?.id]);

  useEffect(() => {
    setNotificationsAppels(0);
    if (!profile?.id) {
      return;
    }
    let active = true;
    let loading = false;
    let refreshPending = false;
    let requestId = 0;
    const refresh = async () => {
      if (loading) {
        refreshPending = true;
        return;
      }
      loading = true;
      const currentRequestId = ++requestId;
      try {
        const count = await compterNotificationsAppels(profile.id);
        if (active && currentRequestId === requestId) setNotificationsAppels(count);
      } catch (error) {
        console.error("[call notification badge]", error);
      } finally {
        loading = false;
        if (active && refreshPending) {
          refreshPending = false;
          void refresh();
        }
      }
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const onAppelLogUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ callNotificationsCount?: number }>).detail;
      if (typeof detail?.callNotificationsCount === "number") {
        requestId++;
        setNotificationsAppels(detail.callNotificationsCount);
      } else {
        refreshWhenVisible();
      }
    };
    void refresh();
    const interval = setInterval(refreshWhenVisible, 45000);
    window.addEventListener("focus", refreshWhenVisible);
    window.addEventListener(APPEL_LOG_UPDATED_EVENT, onAppelLogUpdated);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener("focus", refreshWhenVisible);
      window.removeEventListener(APPEL_LOG_UPDATED_EVENT, onAppelLogUpdated);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [profile?.id]);

  useEffect(() => {
    if (!OUVERT_PAR_LIEN_RECUPERATION || recuperationOuverte) return;
    recuperationOuverte = true;
    history.replaceState(null, "", "#/dashboard");
    openModal(<NouveauMotDePasseApresLienModal />, { dismissable: false });
  }, []);

  useEffect(() => {
    const prefs = loadUserPrefs(profileId);
    document.documentElement.dataset.density = prefs.densiteTableau;
  }, [profileId]);

  const alertDir = currentDirection() || role?.direction || "";
  useDeviceAlerts({
    profileId: profile?.id,
    role: role?.roleBase,
    alerts: role ? alertCount(alertDir) : 0,
    unread: unread.count,
  });

  useEffect(() => {
    const onHash = () => {
      const h = location.hash.replace(/^#\/?/, "");
      if (h && h !== activeView()) go(h);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!role) {
      setNavUsage({});
      lastTrackedNavVisitRef.current = "";
      return;
    }
    setNavUsage(loadNavUsage(profileId, role.key));
  }, [profileId, role?.key]);

  useEffect(() => {
    if (!role) return;
    const viewDirection = view.includes(":") ? view.split(":")[0]! : "";
    const bareView = view.includes(":") ? view.split(":")[1]! : view;
    const exactItem = role.menu.flatMap((group) => group.items).find((item) => item.id === view)?.id;
    const matchingTab = tabsFor(viewDirection || role.key)
      .find((tab) => tab.id === bareView || tab.match?.includes(bareView));
    const matchedItemId = matchingTab
      ? `${viewDirection ? `${viewDirection}:` : ""}${matchingTab.id}`
      : "";
    const usageTab = exactItem
      || (role.menu.some((group) => group.items.some((item) => item.id === matchedItemId)) ? matchedItemId : "");
    if (!usageTab) return;
    const visitKey = `${profileId}:${role.key}:${view}`;
    if (lastTrackedNavVisitRef.current === visitKey) return;
    lastTrackedNavVisitRef.current = visitKey;
    setNavUsage(recordNavUsage(profileId, role.key, usageTab));
  }, [profileId, role?.key, view]);

  useEffect(() => {
    setMenuOpen(false);
    setModsOpen(false);
    setDirOpen(null);
  }, [view]);

  useEffect(() => {
    if (!menuOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [menuOpen]);

  useEffect(() => {
    const nav = navScrollRef.current;
    if (!nav) {
      setNavScroll({ left: false, right: false });
      return;
    }
    const observer = new ResizeObserver(updateNavScroll);
    observer.observe(nav);
    Array.from(nav.children).forEach((child) => observer.observe(child));
    nav.addEventListener("scroll", updateNavScroll, { passive: true });
    window.addEventListener("resize", updateNavScroll);
    updateNavScroll();
    return () => {
      observer.disconnect();
      nav.removeEventListener("scroll", updateNavScroll);
      window.removeEventListener("resize", updateNavScroll);
    };
  }, [role?.menu, view]);

  useEffect(() => {
    navScrollRef.current?.querySelector<HTMLElement>(".nav-pill.on")
      ?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [view]);

  useEffect(() => {
    if (!role) return;
    const item = role.menu.flatMap((g) => g.items).find((i) => i.id === view);
    if (!item?.badge) return;
    markViewSeen(profileId, view, badgeCount(item.badge, item.dir || role.direction));
  }, [role, view, profileId]);

  useEffect(() => {
    if (role && ["dg", "dga"].includes(role.roleBase) && LEADERSHIP_DATA_ENTRY_VIEWS.has(view)) {
      go("dashboard");
    }
  }, [role, view]);

  const hasDepartmentHome = Boolean(role?.department)
    && ["director", "employee", "specialist"].includes(role?.positionLevel || "");
  useEffect(() => {
    if (view === "department_home" && !hasDepartmentHome) go("dashboard");
  }, [hasDepartmentHome, view]);
  if (!role) return null;
  const drawerContext = `${role.key}:${view}`;
  const activeDrawerGroupIndex = role.menu.findIndex((group) =>
    group.items.some((item) => item.id === view)
  );
  const defaultDrawerGroupKey = activeDrawerGroupIndex >= 0
    ? menuGroupKey(role.menu[activeDrawerGroupIndex]!, activeDrawerGroupIndex)
    : null;
  const openDrawerGroup = drawerGroupChoice?.context === drawerContext
    ? drawerGroupChoice.groupKey
    : defaultDrawerGroupKey;
  const toggleDrawerGroup = (groupKey: string) => {
    setDrawerGroupChoice({
      context: drawerContext,
      groupKey: openDrawerGroup === groupKey ? null : groupKey,
    });
  };
  const isLeadershipDataEntry = ["dg", "dga"].includes(role.roleBase) && LEADERSHIP_DATA_ENTRY_VIEWS.has(view);
  const View = resolveView(role.direction, isLeadershipDataEntry ? "dashboard" : view, role.key, role.positionLevel);
  const hasAttente = role.menu.some((g) => g.items.some((i) => i.id === "attente"));
  const isOverview = view === "dashboard";
  const menuItems = role.menu.flatMap((g) => g.items);
  const tabs = tabsFor(role.key).filter((tab) => tab.id === "dashboard" || menuItems.some((item) => item.id === tab.id));
  const navCandidates = new Map<string, NavTab>();
  role.menu.forEach((group) => {
    group.items.forEach((item) => {
      if (!navCandidates.has(item.id)) {
        const bareItemId = item.id.includes(":") ? item.id.split(":")[1]! : item.id;
        const baseTab = group.dir
          ? tabsFor(group.dir).find((tab) => tab.id === bareItemId)
          : tabs.find((tab) => tab.id === item.id);
        navCandidates.set(item.id, {
          id: item.id,
          label: group.dir ? `${executiveDirectionLabel(group.dir)} · ${item.label}` : item.label,
          match: baseTab?.match?.map((match) => group.dir ? `${group.dir}:${match}` : match),
          dir: group.dir || item.dir,
        });
      }
    });
  });
  const baseTabOrder = new Map(tabs.map((tab, index) => [tab.id, index]));
  const pinnedTabs = tabs.filter((tab) => tab.id === "dashboard");
  const promotedTabs = [...navCandidates.values()]
    .filter((tab) => tab.id !== "dashboard" && (navUsage[tab.id] || 0) >= NAV_TAB_PROMOTION_THRESHOLD)
    .sort((a, b) =>
      (navUsage[b.id] || 0) - (navUsage[a.id] || 0)
      || (baseTabOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (baseTabOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER)
      || a.label.localeCompare(b.label)
    )
    .slice(0, Math.max(0, tabs.length - pinnedTabs.length));
  const promotedTabIds = new Set(promotedTabs.map((tab) => tab.id));
  const navbarTabs = [
    ...pinnedTabs,
    ...promotedTabs,
    ...tabs.filter((tab) => tab.id !== "dashboard" && !promotedTabIds.has(tab.id)),
  ].slice(0, tabs.length);
  const activeNavbarTab =
    navbarTabs.find((tab) => tab.id === view || tab.match?.includes(view))?.id || (view === "dashboard" ? "dashboard" : "");

  const navigateTo = (id: string, ownProfile = false) => {
    if (ownProfile && isExecutive) goOwnProfile(id);
    else if (menuItems.some((i) => i.id === id) || id === "dashboard") go(id);
    else {
      const tab = tabs.find((t) => t.id === id);
      go(menuItems.find((i) => tab?.match?.includes(i.id))?.id || "dashboard");
    }
    setMenuOpen(false);
    setModsOpen(false);
  };

  /** Compteur sur l'entrée de menu exacte (vue cible de l'alerte), y compris menus DG/DGA « agir comme ». */
  const itemCount = (it: MenuItem) => {
    const bare = it.id.includes(":") ? it.id.split(":")[1]! : it.id;
    const dir = it.dir || role.direction;
    if (bare === "attente") {
      // Ne pas mélanger les ordres DG (vue ordres_dg) — sinon badge > 0 alors que la liste métier est vide.
      if (dir === "controle") return countAlertsForViews(dir, CI_FILE_VIEWS);
      if (dir === "dg") return countAlertsForViews(dir, DG_DECISIONS_VIEWS);
      // La file « Commandes à prendre en charge » ne compte que les commandes encore en attente_operations.
      if (dir === "operations") return badgeCount("badge", dir);
      return Math.max(countAlertsForViews(dir, ["attente"]), it.badge ? badgeCount(it.badge, dir) : 0);
    }
    const fromAlerts = countAlertsForViews(dir, [bare]);
    const fromBadge = it.badge ? badgeCount(it.badge, dir) : 0;
    return Math.max(fromAlerts, fromBadge);
  };
  const tabCount = (tab: NavTab, dir: string) => {
    const bare = tab.id.includes(":") ? tab.id.split(":")[1]! : tab.id;
    if (bare === "dashboard" || bare === "mon_rh" || bare === "expression_besoin" || bare === "administration") {
      return 0;
    }
    const views = [
      bare,
      ...(tab.match || []).map((match) => match.includes(":") ? match.split(":")[1]! : match),
    ];
    if (bare === "attente" && dir === "comptable") return badgeCount("badge", dir);
    const fromAlerts = countAlertsForViews(dir, views);
    if (fromAlerts > 0) return fromAlerts;
    // Compteurs menu badge* non entièrement couverts par listAlerts.
    if (bare === "anomalies") return badgeCount("badge2", dir);
    if (bare === "attente" && dir === "operations") return badgeCount("badge", dir);
    if (bare === "attente" && dir === "controle") return alertCount(dir);
    if (bare === "factures_clients" || bare === "recouvrement_consult") return badgeCount("badge2", dir);
    if (bare === "paiements_justificatif") return badgeCount("badge10", dir);
    if (bare === "commandes_clients") return badgeCount("badge3", dir);
    return 0;
  };
  const ownGroups = isExecutive ? role.menu.filter((g) => !g.dir) : role.menu;
  const dirOfView = (v: string) => {
    if (!isExecutive) return "";
    if (v.includes(":")) return v.split(":")[0];
    return role.menu.find((g) => g.dir && g.items.some((i) => i.id === v))?.dir || "";
  };
  const activeDir = dirOfView(view);
  const executiveMenuGroups = dirOpen
    ? role.menu.filter((group) => group.dir === dirOpen)
    : ownGroups;
  const popupGroups = isExecutive ? executiveMenuGroups : ownGroups;
  const popupContext = `${role.key}:${dirOpen ? `direction:${dirOpen}` : "plus"}:${view}`;
  const activePopupGroupIndex = popupGroups.findIndex((group) =>
    group.items.some((item) => item.id === view)
  );
  const defaultPopupGroupKey = activePopupGroupIndex >= 0
    ? menuGroupKey(popupGroups[activePopupGroupIndex]!, activePopupGroupIndex)
    : null;
  const openPopupGroup = popupGroupChoice?.context === popupContext
    ? popupGroupChoice.groupKey
    : defaultPopupGroupKey;
  const togglePopupGroup = (groupKey: string) => {
    setPopupGroupChoice({
      context: popupContext,
      groupKey: openPopupGroup === groupKey ? null : groupKey,
    });
  };

  return (
    <div className="crm-shell">
      <header className={`crm-header ${modsOpen ? "mods-open" : ""}`}>
        <div className={`crm-top ${searchOpen ? "searching" : ""}`}>
          <button type="button" className="crm-icon menu-toggle" onClick={() => setMenuOpen(true)} aria-label="Menu">
            <Menu size={18} />
          </button>

          <button type="button" className="crm-brand-mark" onClick={() => navigateTo("dashboard", isExecutive)} aria-label="DC Energy">
            <BrandLogo height={52} clear />
          </button>

          <div className="crm-nav-scroll">
          {navScroll.left ? (
            <button
              type="button"
              className="crm-nav-arrow"
              aria-label="Défiler la navigation vers la gauche"
              title="Défiler vers la gauche"
              onClick={() => navScrollRef.current?.scrollBy({ left: -Math.max(200, navScrollRef.current.clientWidth * 0.7), behavior: "smooth" })}
            >
              <ChevronLeft size={16} aria-hidden />
            </button>
          ) : null}
          <nav
            ref={navScrollRef}
            className="crm-pills nav-scroll"
            aria-label="Navigation"
            onScroll={updateNavScroll}
          >
            {navbarTabs.map((tab) => {
              const active = activeNavbarTab === tab.id && !modsOpen && !dirOpen;
              const tabBadge = tabCount(tab, tab.dir || role.direction);
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => navigateTo(tab.id, isExecutive && !tab.dir)}
                  className={`nav-pill ${active ? "on" : ""}`}
                >
                  {tab.label}
                  {tabBadge > 0 ? <span className="pill-badge">{tabBadge}</span> : null}
                </button>
              );
            })}
            {isExecutive ? EXECUTIVE_DIRECTIONS.map((d) => {
              const groups = role.menu.filter((g) => g.dir === d.dir);
              if (groups.length === 0) return null;
              const open = dirOpen === d.dir;
              // Badge direction = alertes menu + surplus des badge* (ex. anomalies CI, EB-PM Compta).
              const menuItemsDir = groups.flatMap((g) => g.items);
              const menuViews = menuItemsDir.map((it) => (it.id.includes(":") ? it.id.split(":")[1]! : it.id));
              let dirBadge = countAlertsForViews(d.dir, menuViews);
              for (const it of menuItemsDir) {
                if (!it.badge) continue;
                const bare = it.id.includes(":") ? it.id.split(":")[1]! : it.id;
                const badgeOnly = badgeCount(it.badge, d.dir);
                const alertForView = countAlertsForViews(d.dir, [bare]);
                if (badgeOnly > alertForView) dirBadge += badgeOnly - alertForView;
              }
              return (
                <div key={d.dir} className={`crm-more ${open ? "open" : ""}`}>
                  <button
                    type="button"
                    className={`nav-pill nav-dir ${open || (activeDir === d.dir && !modsOpen) ? "on" : ""}`}
                    aria-expanded={open}
                    aria-haspopup="menu"
                    title={`Accès ${executiveDirectionLabel(d.dir)} — ${dirBadge} action${dirBadge > 1 ? "s" : ""} en attente`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const width = Math.min(352, window.innerWidth - 24);
                      setMenuPosition({ left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)), top: rect.bottom + 8 });
                      setModsOpen(false);
                      setDirOpen(open ? null : d.dir);
                    }}
                  >
                    {d.label}
                    {dirBadge > 0 ? <span className="pill-badge nav-dir-badge">{dirBadge}</span> : null}
                    <ChevronDown size={12} aria-hidden />
                  </button>
                  {!isExecutive && open && (
                    <>
                      <button type="button" className="crm-more-scrim" onClick={() => setDirOpen(null)} aria-label="Fermer" />
                      <div className="pill-menu dir-menu" role="menu">
                        {groups.map((group, index) => {
                          const groupKey = menuGroupKey(group, index);
                          return (
                            <AccordionMenuSection
                              key={groupKey}
                              group={group}
                              index={index}
                              expanded={openPopupGroup === groupKey}
                              onToggle={() => togglePopupGroup(groupKey)}
                            >
                              {group.items.map((item) => {
                                const Icon = iconFor(item.id.includes(":") ? item.id.split(":")[1] : item.id);
                                const count = itemCount(item);
                                return (
                                  <button key={item.id} type="button" role="menuitem" onClick={() => navigateTo(item.id)} className={view === item.id ? "on" : ""}>
                                    <Icon size={14} className="pill-ic" />
                                    <span className="pill-label">{item.label}</span>
                                    {count > 0 && <span className="pill-badge">{count}</span>}
                                  </button>
                                );
                              })}
                            </AccordionMenuSection>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              );
            }) : null}
          </nav>
          {navScroll.right ? (
            <button
              type="button"
              className="crm-nav-arrow"
              aria-label="Défiler la navigation vers la droite"
              title="Défiler vers la droite"
              onClick={() => navScrollRef.current?.scrollBy({ left: Math.max(200, navScrollRef.current.clientWidth * 0.7), behavior: "smooth" })}
            >
              <ChevronRight size={16} aria-hidden />
            </button>
          ) : null}
          <div className={`crm-more ${modsOpen ? "open" : ""}`}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                const width = Math.min(352, window.innerWidth - 24);
                setMenuPosition({ left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)), top: rect.bottom + 8 });
                setDirOpen(null);
                setModsOpen((v) => !v);
              }}
              className={`nav-pill nav-plus ${modsOpen || (!activeNavbarTab && view !== "dashboard") ? "on" : ""}`}
              aria-expanded={modsOpen}
              aria-haspopup="menu"
              aria-label="Plus de modules"
              title="Plus de modules"
            >
              <Plus size={17} strokeWidth={2} aria-hidden />
            </button>
            {!isExecutive && modsOpen && (
              <>
                <button
                  type="button"
                  className="crm-more-scrim"
                  style={{ zIndex: 100 }}
                  onClick={() => setModsOpen(false)}
                  aria-label="Fermer"
                />
                <div
                  className="pill-menu"
                  role="menu"
                  style={{
                    position: "fixed",
                    left: menuPosition.left,
                    top: menuPosition.top,
                    right: "auto",
                    zIndex: 101,
                  }}
                >
                  {ownGroups.map((group, index) => {
                    const groupKey = menuGroupKey(group, index);
                    return (
                      <AccordionMenuSection
                        key={groupKey}
                        group={group}
                        index={index}
                        expanded={openPopupGroup === groupKey}
                        onToggle={() => togglePopupGroup(groupKey)}
                      >
                        {group.items.map((item) => {
                          const Icon = iconFor(item.id);
                          const count = itemCount(item);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              role="menuitem"
                              onClick={() => navigateTo(item.id, isExecutive && !dirOpen)}
                              className={view === item.id ? "on" : ""}
                            >
                              <Icon size={14} className="pill-ic" />
                              <span className="pill-label">{item.label}</span>
                              {count > 0 && <span className="pill-badge">{count}</span>}
                            </button>
                          );
                        })}
                      </AccordionMenuSection>
                    );
                  })}
                </div>
              </>
            )}
          </div>
          </div>

          <div className={`topnav-tools ${searchOpen ? "searching" : ""}`}>
            <div className="topnav-tools-rest">
              <button type="button" className="crm-icon crm-icon-settings" title="Paramètres" aria-label="Paramètres" onClick={() => go("parametres")}>
                <Settings size={17} />
              </button>
              <AideNavButton onClick={tuto.openAide} />
              <button
                type="button"
                className="crm-icon crm-icon-theme"
                title={theme === "dark" ? "Passer en mode clair" : "Passer en mode sombre"}
                aria-label={theme === "dark" ? "Mode clair" : "Mode sombre"}
                onClick={() => toggleTheme()}
              >
                {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
              </button>
              <AlertsBell
                direction={role.key === "administrateur"
                  ? "administrateur"
                  : ["dg", "dga"].includes(role.key) ? role.direction : currentDirection() || role.direction}
                hasAttente={hasAttente}
              />
              <button
                type="button"
                className={`crm-icon${notificationsAppels > 0 ? " has-unread" : ""}`}
                title={notificationsAppels > 0 ? `${notificationsAppels} notification${notificationsAppels > 1 ? "s" : ""} d'appel non lue${notificationsAppels > 1 ? "s" : ""}` : "Appels (vocal, vidéo, groupe)"}
                aria-label={notificationsAppels > 0 ? `${notificationsAppels} notification${notificationsAppels > 1 ? "s" : ""} d'appel non lue${notificationsAppels > 1 ? "s" : ""}` : "Appels (vocal, vidéo, groupe)"}
                onClick={() => openAppelsPicker(notificationsAppels > 0)}
              >
                <Phone size={17} />
                {notificationsAppels > 0 && <span className="dot">{notificationsAppels}</span>}
              </button>
              <button
                type="button"
                className={`crm-icon${unread.count > 0 ? " has-unread-blue" : ""}`}
                title={unread.count > 0 ? `${unread.count} nouveau${unread.count > 1 ? "x" : ""} message${unread.count > 1 ? "s" : ""}` : "Messagerie"}
                aria-label={unread.count > 0 ? `Messagerie, ${unread.count} message${unread.count > 1 ? "s" : ""} non lu${unread.count > 1 ? "s" : ""}` : "Messagerie"}
                onClick={openMessagerieModal}
              >
                <MessageSquare size={17} />
                {unread.count > 0 && <span className="dot">{unread.count}</span>}
              </button>
            </div>
            <GlobalSearch searchOpen={searchOpen} setSearchOpen={setSearchOpen} />
          </div>
          <UserMenu />
        </div>
        {isExecutive && (dirOpen || modsOpen) && createPortal(
          <>
            <button
              type="button"
              className="crm-more-scrim"
              style={{ zIndex: 100 }}
              onClick={() => { setDirOpen(null); setModsOpen(false); }}
              aria-label="Fermer"
            />
            <div
              className={`pill-menu${dirOpen ? " dir-menu" : ""}`}
              role="menu"
              style={{ position: "fixed", left: menuPosition.left, top: menuPosition.top, right: "auto", zIndex: 101 }}
            >
              {executiveMenuGroups.map((group, index) => {
                const groupKey = menuGroupKey(group, index);
                return (
                  <AccordionMenuSection
                    key={groupKey}
                    group={group}
                    index={index}
                    expanded={openPopupGroup === groupKey}
                    onToggle={() => togglePopupGroup(groupKey)}
                  >
                    {group.items.map((item) => {
                      const itemId = item.id.includes(":") ? item.id.split(":")[1] : item.id;
                      const Icon = iconFor(itemId);
                      const count = itemCount(item);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="menuitem"
                          onClick={() => navigateTo(item.id, isExecutive && !dirOpen)}
                          className={view === item.id ? "on" : ""}
                        >
                          <Icon size={14} className="pill-ic" />
                          <span className="pill-label">{item.label}</span>
                          {count > 0 && <span className="pill-badge">{count}</span>}
                        </button>
                      );
                    })}
                  </AccordionMenuSection>
                );
              })}
            </div>
          </>,
          document.body,
        )}
      </header>

      {menuOpen && (
        <>
          <button type="button" className="crm-drawer-scrim" onClick={() => setMenuOpen(false)} aria-label="Fermer le menu" />
          <aside className="crm-drawer">
            <div className="crm-drawer-head">
              <div className="crm-drawer-brand">
                <div className="crm-drawer-mark"><BrandLogo height={44} clear /></div>
                <p className="crm-drawer-title">DC Energy</p>
              </div>
              <button type="button" className="crm-drawer-close" onClick={() => setMenuOpen(false)} aria-label="Fermer">
                <X size={16} />
              </button>
            </div>
            <div className="crm-drawer-tabs">
              {navbarTabs.map((tab) => {
                const tabBadge = tabCount(tab, tab.dir || role.direction);
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => navigateTo(tab.id, isExecutive && !tab.dir)}
                    className={`crm-drawer-tab ${activeNavbarTab === tab.id ? "active" : ""}`}
                  >
                    {tab.label}
                    {tabBadge > 0 ? <span className="pill-badge">{tabBadge}</span> : null}
                  </button>
                );
              })}
            </div>
            <nav className="crm-drawer-nav">
              {role.menu.map((group, index) => {
                const groupKey = menuGroupKey(group, index);
                const expanded = openDrawerGroup === groupKey;
                const itemsId = `crm-drawer-items-${index}`;
                return (
                  <div key={groupKey} className="crm-drawer-group">
                    <button
                      type="button"
                      className="crm-drawer-label crm-drawer-group-toggle"
                      aria-expanded={expanded}
                      aria-controls={itemsId}
                      onClick={() => toggleDrawerGroup(groupKey)}
                    >
                      <span className="crm-drawer-group-title">
                        {group.dir ? `${executiveDirectionLabel(group.dir)} — ${group.group}` : group.group}
                      </span>
                      <ChevronDown className={expanded ? "expanded" : ""} size={14} aria-hidden="true" />
                    </button>
                    <div id={itemsId} hidden={!expanded}>
                      {group.items.map((item) => {
                        const Icon = iconFor(item.id);
                        const count = itemCount(item);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            className={view === item.id ? "active" : ""}
                            onClick={() => navigateTo(item.id, isExecutive && !group.dir)}
                            title={item.label}
                          >
                            <span className="crm-drawer-ic"><Icon size={14} /></span>
                            <span className="crm-drawer-text">{item.label}</span>
                            {count > 0 ? <span className="badge">{count}</span> : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </nav>
          </aside>
        </>
      )}

      <div className="crm-main">
        <main className={`crm-content ${isOverview ? "overview" : ""} ${view === "tresorerie" ? "tresorerie-content" : ""}`} key={view}>
          {isExecutive && activeDir ? (
            <div className="ordre-dg-banner" role="status" style={{ borderColor: "var(--gold, #c9a227)" }}>
              <div className="ordre-dg-head">
                <strong>Agissant pour {executiveDirectionLabel(activeDir)}</strong>
                <span className="rowsub" style={{ marginLeft: 8 }}>
                  Les actions seront signées « {currentPersonIdentity()} ({role.key === "dga" ? "DGA" : "DG"} agissant pour {DIRECTION_LABELS[activeDir] || executiveDirectionLabel(activeDir)}) »
                </span>
                <button type="button" className="btn ghost sm" onClick={returnToOwnProfile}>
                  Retour au profil {role.key === "dga" ? "DGA" : "DG"}
                </button>
              </div>
            </div>
          ) : null}
          <OrdreDGBanner />
          <AlertDossierTarget
            target={params?.notificationTarget}
            onClose={() => go(view)}
          />
          <DossierTargetView
            target={params?.notificationTarget}
            highlight={params?.highlight}
            viewKey={view}
            requestKey={params}
            dataVersion={dataVersion}
          >
            <ViewBoundary viewKey={view}>
              {View ? <View /> : <div className="notfound">Écran introuvable.</div>}
            </ViewBoundary>
          </DossierTargetView>
        </main>
      </div>
      <MessagerieHost />
      <AppelsPickerHost />
      <AppelsHost />
      <TutorialTour open={tuto.tourOpen} onClose={tuto.markTourDone} tutorial={tuto.tutorial} />
      <AideDrawer
        open={tuto.aideOpen}
        onClose={() => tuto.setAideOpen(false)}
        onStartTour={tuto.startTour}
        tutorial={tuto.tutorial}
        completedStepIds={tuto.completedStepIds}
        onToggleStep={tuto.toggleStep}
      />
    </div>
  );
}
