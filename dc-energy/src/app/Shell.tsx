import { Component, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Archive, Banknote, Bell, Briefcase, Building2, ChevronDown, ClipboardList, FileSpreadsheet,
  FolderKanban, HardHat, KeyRound, LayoutDashboard, LogOut, Mail, Menu, MessageSquare, Moon,
  Plus, Printer, ScrollText, Search, Settings, ShieldCheck, ShoppingCart, Sun, Truck, UserCog,
  Users, Wallet, X, type LucideIcon,
} from "lucide-react";
import { closeModal, Modal, openModal, toast } from "@/lib/ui";
import { statutCommandeLabel, statutLabel } from "@/lib/statuts";
import { useData } from "@/store/data";
import { POSITION_LABELS, type MenuItem } from "@/store/roles";
import { loadUserPrefs } from "@/store/appConfig";
import { useAuth } from "@/contexts/AuthContext";
import { activeView, go, useSession } from "@/store/session";
import { eteindreEtDeconnecter } from "./tvOff";
import { OUVERT_PAR_LIEN_RECUPERATION } from "@/lib/supabase";
import { ChangePasswordModal, NouveauMotDePasseApresLienModal } from "./MotDePasse";
import type { AppRole } from "@/types/auth";
import { alertCount, badgeCount, listAlerts } from "./badges";
import { useDeviceAlerts } from "@/lib/deviceNotifications";
import { resolveSearchTarget, runGlobalSearch } from "./globalSearch";
import { MessagerieHost, openMessagerieModal, rafraichirBadgeMessagerie, useMessagerieUnread } from "./Messagerie";
import { getNavSeenVersion, markViewSeen, subscribeNavSeen } from "./navSeen";
import { toggleTheme, useTheme } from "./theme";
import { BrandLogo } from "./Logo";
import { resolveView } from "./viewMap";

type NavTab = { id: string; label: string; match?: string[] };

const BOARD: NavTab = { id: "dashboard", label: "Tableau de bord" };

/** Visible pills. Everything else stays in Plus. */
const ROLE_TABS: Record<string, NavTab[]> = {
  dg: [
    BOARD,
    { id: "attente", label: "Décisions", match: ["attente", "da_confirmer", "ap_autoriser", "decaissement_a_valider", "commandes_a_valider", "deletion_requests"] },
    { id: "commandes_vue_ensemble", label: "Commandes", match: ["commandes_vue_ensemble", "contrats_signature", "gapd_signature"] },
    { id: "situation_caisse", label: "Caisse", match: ["situation_caisse", "appros_caisse"] },
    { id: "rh_effectifs", label: "Employés", match: ["rh_effectifs", "rh_dossiers", "employes_a_valider", "contrats_travail_a_valider"] },
  ],
  dga: [
    BOARD,
    { id: "attente", label: "Décisions", match: ["attente", "da_confirmer", "ap_autoriser", "decaissement_a_valider", "commandes_a_valider", "deletion_requests"] },
    { id: "commandes_vue_ensemble", label: "Commandes", match: ["commandes_vue_ensemble", "contrats_signature", "gapd_signature"] },
    { id: "situation_caisse", label: "Caisse", match: ["situation_caisse", "appros_caisse"] },
    { id: "rh_effectifs", label: "Employés", match: ["rh_effectifs", "rh_dossiers", "employes_a_valider", "contrats_travail_a_valider"] },
  ],
  administrateur: [
    BOARD,
    { id: "administration", label: "Comptes" },
    { id: "attente", label: "Décisions", match: ["attente", "da_confirmer", "ap_autoriser", "commandes_a_valider"] },
    { id: "rh_effectifs", label: "Employés", match: ["rh_effectifs", "rh_dossiers", "employes_a_valider"] },
    { id: "tresorerie", label: "Trésorerie", match: ["tresorerie", "reporting_financier", "caisse_journal"] },
  ],
  achats: [
    BOARD,
    { id: "attente", label: "Demandes", match: ["attente", "locaux", "internationaux", "historique", "bc"] },
    { id: "fournisseurs", label: "Fournisseurs", match: ["fournisseurs", "contrats_fournisseurs"] },
    { id: "decaissement", label: "Décaissement" },
    { id: "expression_besoin", label: "Besoins" },
  ],
  comptable: [
    BOARD,
    { id: "attente", label: "Paiements", match: ["attente", "factures_fourn", "executes", "restes_a_payer"] },
    { id: "tresorerie", label: "Trésorerie", match: ["tresorerie", "reporting_financier", "gapd"] },
    { id: "factures_clients", label: "Créances", match: ["factures_clients", "recouvrement_consult", "profils_clients"] },
    { id: "caisse_journal", label: "Caisse", match: ["caisse_journal", "appros_caisse", "rapprochement_bancaire"] },
  ],
  controle: [
    BOARD,
    { id: "attente", label: "À vérifier", match: ["attente", "ap_view", "da_view", "decaissement_a_verifier"] },
    { id: "anomalies", label: "Anomalies", match: ["anomalies", "nouvelle_anomalie", "cartographie_risques"] },
    { id: "controle_caisses", label: "Caisses", match: ["controle_caisses", "appros_caisse"] },
    { id: "conformite", label: "Conformité", match: ["conformite", "audit_export", "ventes_mois"] },
  ],
  commercial: [
    BOARD,
    { id: "attente", label: "Pipeline", match: ["attente", "devis", "campagnes"] },
    { id: "profils_clients", label: "Clients", match: ["profils_clients", "prospects", "recouvrement"] },
    { id: "commandes_clients", label: "Commandes", match: ["commandes_clients", "nouvelle_commande_client", "bc_charges"] },
    { id: "contrats", label: "Contrats" },
  ],
  operations: [
    BOARD,
    { id: "attente", label: "À prendre", match: ["attente"] },
    { id: "encours", label: "En cours", match: ["encours", "bl", "suivi_bl"] },
    { id: "gestion_stock", label: "Stock", match: ["gestion_stock"] },
    { id: "intentions_commande", label: "SONAP" },
  ],
  projets_marches: [
    BOARD,
    { id: "pm_marches", label: "Marchés", match: ["pm_marches", "pm_nouveau_marche"] },
    { id: "pm_procedure_ao", label: "Appels d'offre", match: ["pm_procedure_ao", "pm_dossiers_ao", "pm_documents_admin"] },
    { id: "pm_contrats", label: "Contrats", match: ["pm_contrats", "pm_rentabilite"] },
    { id: "pm_projets", label: "Projets", match: ["pm_projets", "pm_nouveau_projet"] },
  ],
  secretariat_general: [
    BOARD,
    { id: "sg_archives", label: "Archives", match: ["sg_archives", "sg_nouvelle_archive", "sg_classeur"] },
    { id: "sg_courrier", label: "Courrier", match: ["sg_courrier", "sg_nouveau_courrier"] },
    { id: "sg_impressions", label: "Impressions", match: ["sg_impressions", "sg_historique_impressions"] },
    { id: "sg_pv", label: "Réunions", match: ["sg_pv", "sg_nouveau_pv", "sg_notes"] },
  ],
  rh: [
    BOARD,
    { id: "rh_effectifs", label: "Employés", match: ["rh_effectifs", "rh_dossiers", "rh_nouveau_dossier", "rh_fiche"] },
    { id: "rh_conges", label: "Congés", match: ["rh_conges", "rh_nouveau_conge"] },
    { id: "rh_pointage", label: "Pointage" },
    { id: "rh_contrats", label: "Contrats", match: ["rh_contrats", "rh_paie", "rh_performance"] },
  ],
  transitaire: [
    BOARD,
    { id: "bons_a_charger", label: "À charger" },
    { id: "bons_charges", label: "Chargés" },
  ],
};

function tabsFor(roleKey: string): NavTab[] {
  return ROLE_TABS[roleKey] || ROLE_TABS.dg;
}

const NAV_ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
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
  pm_marches: FolderKanban,
  pm_projets: HardHat,
  rh_dossiers: Users,
  sg_archives: Archive,
  sg_courrier: Mail,
  sg_impressions: Printer,
  anomalies: ShieldCheck,
  audit_export: FileSpreadsheet,
  export: FileSpreadsheet,
  tresorerie: Banknote,
  recouvrement: Banknote,
  parametres: Settings,
  administration: UserCog,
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
  const results = useMemo(
    () => runGlobalSearch(data, query, { menu: role?.menu, direction: role?.direction, limit: 36 }),
    [query, data, role?.menu, role?.direction],
  );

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
      {query.length >= 2 ? (
        <div className="search-pop">
          {results.length === 0 ? (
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
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  const items = listAlerts(direction);
  return (
    <div className="alerts-anchor" ref={ref}>
      <button
        type="button"
        className="crm-icon"
        title={items.length > 0 ? `${items.length} activité${items.length > 1 ? "s" : ""} en attente` : "Alertes"}
        aria-label="Alertes"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Bell size={17} />
        {items.length > 0 && <span className="dot">{items.length}</span>}
      </button>
      {open && (
        <div className="dropdown alerts" role="menu">
          <div className="dd-head">
            <div className="rowtitle">Alertes</div>
            <div className="rowsub">{items.length ? `${items.length} activité${items.length > 1 ? "s" : ""} en attente` : "Aucune activité en attente"}</div>
          </div>
          {items.length === 0 && <div className="alert-empty">Rien n'attend votre action pour le moment.</div>}
          {items.map((item) => (
            <button key={item.id} type="button" className="alert-row" role="menuitem" onClick={() => { setOpen(false); go(item.view); }}>
              <span>
                <div className="rowtitle">{item.title}</div>
                <div className="rowsub">{item.detail}</div>
              </span>
            </button>
          ))}
          {hasAttente && items.length > 0 && (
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
  const { role, profile } = useSession();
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

const LEADERSHIP_DATA_ENTRY_VIEWS = new Set([
  "profils_clients", "fournisseurs", "nouvelle_commande_client", "intentions_commande", "achats_admin", "administration",
]);

let recuperationOuverte = false;

export function Shell() {
  const { role, view, profile } = useSession();
  useData();
  useNavSeenTick();
  const unread = useMessagerieUnread();
  const theme = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [modsOpen, setModsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const profileId = profile?.id || profile?.email || role?.key || "anon";

  useEffect(() => {
    rafraichirBadgeMessagerie();
    const i = setInterval(rafraichirBadgeMessagerie, 30000);
    return () => clearInterval(i);
  }, []);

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

  useDeviceAlerts({
    profileId: profile?.id,
    role: role?.roleBase,
    alerts: role ? alertCount(role.direction) : 0,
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
    setMenuOpen(false);
    setModsOpen(false);
  }, [view]);

  useEffect(() => {
    if (!menuOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [menuOpen]);

  useEffect(() => {
    if (!role) return;
    const item = role.menu.flatMap((g) => g.items).find((i) => i.id === view);
    if (!item?.badge) return;
    markViewSeen(profileId, view, badgeCount(item.badge, role.direction));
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
  const isLeadershipDataEntry = ["dg", "dga"].includes(role.roleBase) && LEADERSHIP_DATA_ENTRY_VIEWS.has(view);
  const View = resolveView(role.direction, isLeadershipDataEntry ? "dashboard" : view, role.key, role.positionLevel);
  const hasAttente = role.menu.some((g) => g.items.some((i) => i.id === "attente"));
  const isOverview = view === "dashboard";
  const menuItems = role.menu.flatMap((g) => g.items);
  const tabs = tabsFor(role.key).filter((tab) => tab.id === "dashboard" || menuItems.some((item) => item.id === tab.id));
  const activeTab =
    tabs.find((t) => t.id === view || t.match?.includes(view))?.id || (view === "dashboard" ? "dashboard" : "");

  const navigateTo = (id: string) => {
    if (menuItems.some((i) => i.id === id) || id === "dashboard") go(id);
    else {
      const tab = tabs.find((t) => t.id === id);
      go(menuItems.find((i) => tab?.match?.includes(i.id))?.id || "dashboard");
    }
    setMenuOpen(false);
    setModsOpen(false);
  };

  const itemCount = (it: MenuItem) => (it.badge ? badgeCount(it.badge, role.direction) : 0);

  return (
    <div className="crm-shell">
      <header className={`crm-header ${modsOpen ? "mods-open" : ""}`}>
        <div className={`crm-top ${searchOpen ? "searching" : ""}`}>
          <button type="button" className="crm-icon menu-toggle" onClick={() => setMenuOpen(true)} aria-label="Menu">
            <Menu size={18} />
          </button>

          <button type="button" className="crm-brand-mark" onClick={() => navigateTo("dashboard")} aria-label="DC Energy">
            <BrandLogo height={52} clear />
          </button>

          <nav className="crm-pills" aria-label="Navigation">
            {tabs.map((tab) => {
              const active = activeTab === tab.id && !modsOpen;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => navigateTo(tab.id)}
                  className={`nav-pill ${active ? "on" : ""}`}
                >
                  {tab.label}
                </button>
              );
            })}
            <div className={`crm-more ${modsOpen ? "open" : ""}`}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setModsOpen((v) => !v);
                }}
                className={`nav-pill nav-plus ${modsOpen || (!activeTab && view !== "dashboard") ? "on" : ""}`}
                aria-expanded={modsOpen}
                aria-haspopup="menu"
                aria-label="Plus de modules"
                title="Plus de modules"
              >
                <Plus size={17} strokeWidth={2} aria-hidden />
              </button>
              {modsOpen && (
                <>
                  <button type="button" className="crm-more-scrim" onClick={() => setModsOpen(false)} aria-label="Fermer" />
                  <div className="pill-menu" role="menu">
                    {role.menu.map((group) => (
                      <div key={group.group} className="pill-section">
                        <p>{group.group}</p>
                        {group.items.map((item) => {
                          const Icon = iconFor(item.id);
                          const count = itemCount(item);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              role="menuitem"
                              onClick={() => navigateTo(item.id)}
                              className={view === item.id ? "on" : ""}
                            >
                              <Icon size={14} className="pill-ic" />
                              <span className="pill-label">{item.label}</span>
                              {count > 0 && <span className="pill-badge">{count}</span>}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </nav>

          <div className={`topnav-tools ${searchOpen ? "searching" : ""}`}>
            <GlobalSearch searchOpen={searchOpen} setSearchOpen={setSearchOpen} />
            <div className="topnav-tools-rest">
              <button type="button" className="crm-icon" title="Messagerie" onClick={openMessagerieModal}>
                <MessageSquare size={17} />
                {unread.count > 0 && <span className="dot">{unread.count}</span>}
              </button>
              <button
                type="button"
                className="crm-icon crm-icon-theme"
                title={theme === "dark" ? "Passer en mode clair" : "Passer en mode sombre"}
                aria-label={theme === "dark" ? "Mode clair" : "Mode sombre"}
                onClick={() => toggleTheme()}
              >
                {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
              </button>
              <AlertsBell direction={role.direction} hasAttente={hasAttente} />
              <button type="button" className="crm-icon crm-icon-settings" title="Paramètres" onClick={() => go("parametres")}>
                <Settings size={17} />
              </button>
              <UserMenu />
            </div>
          </div>
        </div>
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
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => navigateTo(tab.id)}
                  className={`crm-drawer-tab ${activeTab === tab.id ? "active" : ""}`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <nav className="crm-drawer-nav">
              {role.menu.map((group) => (
                <div key={group.group} className="crm-drawer-group">
                  <div className="crm-drawer-label">{group.group}</div>
                  {group.items.map((item) => {
                    const Icon = iconFor(item.id);
                    const count = itemCount(item);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={view === item.id ? "active" : ""}
                        onClick={() => navigateTo(item.id)}
                        title={item.label}
                      >
                        <span className="crm-drawer-ic"><Icon size={14} /></span>
                        <span className="crm-drawer-text">{item.label}</span>
                        {count > 0 ? <span className="badge">{count}</span> : null}
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
          </aside>
        </>
      )}

      <div className="crm-main">
        <main className={`crm-content ${isOverview ? "overview" : ""}`} key={view}>
          <ViewBoundary viewKey={view}>
            {View ? <View /> : <div className="notfound">Écran introuvable.</div>}
          </ViewBoundary>
        </main>
      </div>
      <MessagerieHost />
    </div>
  );
}
