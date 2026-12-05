/*
 * Role-scoped settings hub.
 * - Everyone: password, personal prefs
 * - DG / Administrateur: trésorerie + CA
 * - Administrateur: app thresholds, company display, notification defaults
 * - RH: paie deduction
 * - Each direction: the thresholds it actually uses, saved in Supabase
 */
import { useEffect, useState } from "react";
import { Bell, KeyRound, Settings as SettingsIcon } from "lucide-react";
import { deviceBannerState, disableDeviceAlerts, enableDeviceAlerts } from "@/lib/deviceNotifications";
import { ENTREPRISE } from "@/lib/config";
import { fmtGNF } from "@/lib/format";
import { openModal, toast } from "@/lib/ui";
import { ChangePasswordModal } from "@/app/MotDePasse";
import { getAppConfig, loadUserPrefs, persistAppConfig, saveUserPrefs, type UserPrefs } from "@/store/appConfig";
import { useData } from "@/store/data";
import { useSession } from "@/store/session";
import { renderParametresGroupePanel } from "@/modules/comptable/tresorerie";
import { ViewRH_parametres } from "@/modules/sgrh/rh";

function Section({ title, sub, children }: { title: string; sub?: string; children: any }) {
  return (
    <section className="panel" style={{ marginBottom: 16 }}>
      <div className="panel-head">
        <div className="panel-title">
          <h3>{title}</h3>
          {sub ? <span className="count">{sub}</span> : null}
        </div>
      </div>
      {children}
    </section>
  );
}

function FieldNum({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  return (
    <div className="field" style={{ flex: 1, minWidth: "min(220px, 100%)", maxWidth: 360 }}>
      <label className="field-label">{label}</label>
      <input type="text" className="field-input" value={value} onChange={(e) => onChange(e.target.value)} />
      {hint ? <div className="rowsub" style={{ marginTop: 4 }}>{hint}</div> : null}
    </div>
  );
}

function parseMontant(v: string) {
  return parseFloat(String(v).replace(/[^\d,.\-]/g, "").replace(",", ".")) || 0;
}

function DeviceBannerPanel() {
  const { profile, role } = useSession();
  const [state, setState] = useState<"checking" | "on" | "off" | "denied" | "unsupported" | "ios-install">("checking");
  const [busy, setBusy] = useState(false);

  const refresh = () => deviceBannerState().then(setState).catch(() => setState("off"));
  useEffect(() => { void refresh(); }, []);

  const turn = async (next: boolean) => {
    if (!profile?.id || !role || busy) return;
    setBusy(true);
    if (!next) {
      await disableDeviceAlerts();
      toast("Les bannières sont coupées sur cet appareil.");
      await refresh();
      setBusy(false);
      return;
    }
    const result = await enableDeviceAlerts(profile.id, role.roleBase);
    if (result === "ok") toast("Les bannières sont actives sur cet appareil, même lorsque DC Energy est fermé.");
    else if (result === "ios-install") toast("Sur iPhone, ouvrez le partage Safari et choisissez « Sur l'écran d'accueil ». Ouvrez ensuite cette icône et revenez ici.");
    else if (result === "denied") toast("Les bannières sont bloquées. Autorisez les notifications de DC Energy dans les réglages du téléphone ou du navigateur.");
    else if (result === "not-saved") toast("Cet appareil n'a pas pu être enregistré. Le bouton reste sur arrêt.");
    else toast("Cet appareil ne peut pas afficher de bannière système.");
    await refresh();
    setBusy(false);
  };

  const on = state === "on";
  const blocked = state === "unsupported" || state === "checking";
  return (
    <Section title="Bannières de notification" sub="Cet appareil">
      <div className="row" style={{ gap: 16, alignItems: "center" }}>
        <button
          type="button"
          className="banner-bell"
          role="switch"
          aria-checked={on}
          aria-label={on ? "Couper les bannières" : "Activer les bannières"}
          title={on ? "Cliquer pour couper" : "Cliquer pour activer"}
          disabled={busy || blocked}
          onClick={() => { void turn(!on); }}
        >
          <Bell size={22} />
        </button>
        <div style={{ flex: 1 }}>
          <div className="rowtitle">{on ? "Bannières activées" : "Bannières coupées"}</div>
          <div className="rowsub" style={{ marginTop: 4 }}>
            {state === "ios-install"
              ? "Sur iPhone, ajoutez d'abord DC Energy à l'écran d'accueil, ouvrez cette icône, puis cliquez la cloche."
              : state === "denied"
                ? "Le téléphone ou le navigateur bloque les notifications. Autorisez DC Energy dans ses réglages, puis cliquez la cloche."
                : state === "unsupported"
                  ? "Cet appareil ne peut pas afficher de bannière système."
                  : "Cliquez la cloche pour activer les bannières. Cliquez-la encore pour les couper."}
          </div>
        </div>
      </div>
    </Section>
  );
}

function PersonalPrefsPanel() {
  const { profile } = useSession();
  const id = profile?.id || profile?.email || "anon";
  const [prefs, setPrefs] = useState<UserPrefs>(() => loadUserPrefs(id));

  useEffect(() => {
    setPrefs(loadUserPrefs(id));
  }, [id]);

  const save = () => {
    saveUserPrefs(id, prefs);
    document.documentElement.dataset.density = prefs.densiteTableau;
    toast("Préférences personnelles enregistrées.");
  };

  return (
    <Section title="Préférences personnelles" sub="Cet appareil uniquement">
      <div className="row wrap" style={{ gap: 18, marginBottom: 14 }}>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={prefs.notifDecisions} onChange={(e) => setPrefs({ ...prefs, notifDecisions: e.target.checked })} />
          Alertes dossiers en attente
        </label>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={prefs.notifMessagerie} onChange={(e) => setPrefs({ ...prefs, notifMessagerie: e.target.checked })} />
          Badge messagerie
        </label>
        <label className="field" style={{ minWidth: "min(200px, 100%)" }}>
          <span className="field-label">Densité des tableaux</span>
          <select className="field-input" value={prefs.densiteTableau} onChange={(e) => setPrefs({ ...prefs, densiteTableau: e.target.value as UserPrefs["densiteTableau"] })}>
            <option value="confortable">Confortable</option>
            <option value="compact">Compact</option>
          </select>
        </label>
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <button type="button" className="btn gold" onClick={save}>Enregistrer mes préférences</button>
        <button type="button" className="btn ghost" onClick={() => openModal(<ChangePasswordModal />)}>
          <KeyRound size={14} /> Changer mon mot de passe
        </button>
      </div>
    </Section>
  );
}

function AdminAppConfigPanel() {
  useData();
  const cfg = getAppConfig();
  const [seuilEng, setSeuilEng] = useState(String(cfg.seuilEngagement));
  const [seuilFourn, setSeuilFourn] = useState(String(cfg.seuilValidationFournisseur));
  const [grosClient, setGrosClient] = useState(String(cfg.grosClientSeuilLitres));
  const [alerteGasoil, setAlerteGasoil] = useState(String(cfg.stockAlerteGasoil));
  const [alerteEssence, setAlerteEssence] = useState(String(cfg.stockAlerteEssence));
  const [rappel, setRappel] = useState(String(cfg.rappelEcheanceJours));
  const [nom, setNom] = useState(cfg.entrepriseNomAffiche);
  const [email, setEmail] = useState(cfg.entrepriseEmail);
  const [tel, setTel] = useState(cfg.entrepriseTel);
  const [notifDec, setNotifDec] = useState(cfg.notifDecisions);
  const [notifMsg, setNotifMsg] = useState(cfg.notifMessagerie);

  const save = async () => {
    const ok = await persistAppConfig({
      seuilEngagement: parseMontant(seuilEng),
      seuilValidationFournisseur: parseMontant(seuilFourn),
      grosClientSeuilLitres: parseMontant(grosClient),
      stockAlerteGasoil: parseMontant(alerteGasoil),
      stockAlerteEssence: parseMontant(alerteEssence),
      rappelEcheanceJours: Math.max(1, Math.round(parseMontant(rappel)) || 7),
      entrepriseNomAffiche: nom.trim() || ENTREPRISE.nom,
      entrepriseEmail: email.trim() || ENTREPRISE.email,
      entrepriseTel: tel.trim() || ENTREPRISE.tel,
      notifDecisions: notifDec,
      notifMessagerie: notifMsg,
    });
    toast(ok ? "Configuration applicative enregistrée." : "⚠ Échec de sauvegarde — réessaie.");
  };

  return (
    <Section title="Configuration applicative" sub="Administrateur uniquement">
      <div className="rowsub" style={{ marginBottom: 14 }}>
        Seuils métier, alertes stock et identité affichée dans l’app. Ces valeurs remplacent les constantes par défaut.
      </div>
      <div className="row wrap" style={{ gap: 14, marginBottom: 12 }}>
        <FieldNum label="Seuil d'engagement (GNF)" value={seuilEng} onChange={setSeuilEng} hint={`Actuel : ${fmtGNF(cfg.seuilEngagement)} — dossiers « seuil dépassé »`} />
        <FieldNum label="Validation fournisseur Achats (GNF)" value={seuilFourn} onChange={setSeuilFourn} hint="Au-delà : Contrôle Interne puis DG" />
        <FieldNum label="Gros client — seuil litres" value={grosClient} onChange={setGrosClient} hint="Volume à partir duquel un client est « gros compte »" />
      </div>
      <div className="row wrap" style={{ gap: 14, marginBottom: 12 }}>
        <FieldNum label="Alerte stock Gasoil (L)" value={alerteGasoil} onChange={setAlerteGasoil} />
        <FieldNum label="Alerte stock Essence (L)" value={alerteEssence} onChange={setAlerteEssence} />
        <FieldNum label="Rappel échéance créances (jours)" value={rappel} onChange={setRappel} />
      </div>
      <div className="row wrap" style={{ gap: 14, marginBottom: 12 }}>
        <div className="field" style={{ flex: 1, minWidth: "min(220px, 100%)" }}>
          <label className="field-label">Nom affiché</label>
          <input className="field-input" value={nom} onChange={(e) => setNom(e.target.value)} />
        </div>
        <div className="field" style={{ flex: 1, minWidth: "min(220px, 100%)" }}>
          <label className="field-label">E-mail société</label>
          <input className="field-input" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="field" style={{ flex: 1, minWidth: "min(220px, 100%)" }}>
          <label className="field-label">Téléphone</label>
          <input className="field-input" value={tel} onChange={(e) => setTel(e.target.value)} />
        </div>
      </div>
      <div className="row wrap" style={{ gap: 18, marginBottom: 14 }}>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={notifDec} onChange={(e) => setNotifDec(e.target.checked)} />
          Notifications décisions (défaut nouveaux comptes)
        </label>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={notifMsg} onChange={(e) => setNotifMsg(e.target.checked)} />
          Notifications messagerie (défaut)
        </label>
      </div>
      <button type="button" className="btn gold" onClick={save}>Enregistrer la configuration</button>
    </Section>
  );
}

const ROLE_FIELDS: Record<string, { title: string; sub: string; fields: { key: keyof ReturnType<typeof getAppConfig>; label: string; hint: string }[] }> = {
  comptable: {
    title: "Paramètres caisse",
    sub: "Comptabilité",
    fields: [
      { key: "fondsNonRecusJours", label: "Fonds accordés non reçus (jours)", hint: "Alerte Contrôle si un appro reste « accordé » au-delà de ce délai." },
      { key: "comptageCaisseJours", label: "Comptage de caisse (jours)", hint: "Alerte si aucun comptage n'a été fait depuis ce nombre de jours." },
    ],
  },
  commercial: {
    title: "Paramètres clients",
    sub: "Commercial",
    fields: [
      { key: "echeanceClientJours", label: "Échéance de paiement par défaut (jours)", hint: "Proposée à la création d'un client et utilisée si le contrat ne fixe pas de délai." },
      { key: "grosClientSeuilLitres", label: "Gros compte (litres / mois)", hint: "Volume à partir duquel un client est suivi comme gros compte." },
      { key: "rappelEcheanceJours", label: "Rappel avant échéance (jours)", hint: "Les créances qui arrivent à échéance dans ce délai sont signalées." },
    ],
  },
  operations: {
    title: "Alertes stock",
    sub: "Opérations",
    fields: [
      { key: "stockAlerteGasoil", label: "Alerte Gasoil (litres)", hint: "Le stock gasoil passe en alerte sous ce volume." },
      { key: "stockAlerteEssence", label: "Alerte Essence (litres)", hint: "Le stock essence passe en alerte sous ce volume." },
    ],
  },
  achats: {
    title: "Seuil fournisseur",
    sub: "Achats",
    fields: [
      { key: "seuilValidationFournisseur", label: "Validation fournisseur (GNF)", hint: "Au-delà, le fournisseur retenu passe par le Contrôle Interne puis la Direction." },
    ],
  },
  controle: {
    title: "Délais de contrôle",
    sub: "Contrôle interne",
    fields: [
      { key: "alerteDossierJours", label: "Dossier en retard (jours)", hint: "Un dossier en attente est marqué en retard à partir de ce nombre de jours." },
    ],
  },
  secretariat_general: {
    title: "Archives et impressions",
    sub: "Secrétariat général",
    fields: [
      { key: "conservationArchivesAnnees", label: "Conservation des archives (années)", hint: "Durée de conservation indiquée lors du classement d'une archive." },
      { key: "copiesImpression", label: "Copies par défaut", hint: "Nombre de copies proposé sur une demande d'impression." },
    ],
  },
  projets_marches: {
    title: "Appels d'offres",
    sub: "Projets et marchés",
    fields: [
      { key: "rappelSoumissionJours", label: "Rappel avant date limite (jours)", hint: "Un dossier d'appel d'offres est signalé quand la date limite approche." },
    ],
  },
  transitaire: {
    title: "Délai douane",
    sub: "Transitaire",
    fields: [
      { key: "delaiDouaneJours", label: "Délai douanier estimé (jours)", hint: "Proposé sur les achats internationaux quand le délai n'est pas saisi." },
    ],
  },
};

function RoleSettings({ roleKey }: { roleKey: string }) {
  const spec = ROLE_FIELDS[roleKey];
  const cfg = getAppConfig();
  const [draft, setDraft] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!spec) return;
    const next: Record<string, string> = {};
    spec.fields.forEach((f) => { next[f.key] = String(cfg[f.key] ?? ""); });
    setDraft(next);
  }, [roleKey, cfg.alerteDossierJours, cfg.fondsNonRecusJours, cfg.comptageCaisseJours, cfg.echeanceClientJours, cfg.grosClientSeuilLitres, cfg.rappelEcheanceJours, cfg.stockAlerteGasoil, cfg.stockAlerteEssence, cfg.seuilValidationFournisseur, cfg.conservationArchivesAnnees, cfg.copiesImpression, cfg.rappelSoumissionJours, cfg.delaiDouaneJours]);
  if (!spec) return null;
  const save = async () => {
    const partial: Record<string, number> = {};
    spec.fields.forEach((f) => { partial[f.key] = Math.max(0, parseMontant(draft[f.key] || "0")); });
    const ok = await persistAppConfig(partial);
    toast(ok ? "Paramètres enregistrés." : "⚠ Échec de l'enregistrement — réessaie.");
  };
  return (
    <Section title={spec.title} sub={spec.sub}>
      <div className="row wrap" style={{ gap: 14, marginBottom: 14 }}>
        {spec.fields.map((f) => (
          <FieldNum key={f.key} label={f.label} hint={f.hint} value={draft[f.key] ?? ""} onChange={(v) => setDraft({ ...draft, [f.key]: v })} />
        ))}
      </div>
      <button type="button" className="btn gold" onClick={save}>Enregistrer</button>
    </Section>
  );
}

/** Unified settings page — content depends on the logged-in role. */
export function ViewSettings() {
  const { role, profile } = useSession();
  const key = role?.key || "";
  const isAdmin = key === "administrateur";
  const isDgCore = key === "dg" || key === "dga" || isAdmin;
  const isRh = key === "rh";

  useData();

  useEffect(() => {
    const id = profile?.id || profile?.email || "anon";
    const prefs = loadUserPrefs(id);
    document.documentElement.dataset.density = prefs.densiteTableau;
  }, [profile?.id, profile?.email]);

  return (
    <div className="crm-settings">
      <div className="greet" style={{ marginBottom: 8 }}>
        <div>
          <h1 style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <SettingsIcon size={28} /> Paramètres
          </h1>
          <p>
            {isAdmin
              ? "Profil Administrateur — accès complet DG + configuration de l’application."
              : isDgCore
                ? "Pilotage financier et préférences de votre compte."
                : "Préférences de votre compte et paramètres autorisés pour votre direction."}
          </p>
        </div>
      </div>

      <DeviceBannerPanel />
      <PersonalPrefsPanel />

      {isDgCore && renderParametresGroupePanel()}

      {isAdmin && <AdminAppConfigPanel />}

      {isRh && <ViewRH_parametres />}

      {!isAdmin && !isRh && <RoleSettings roleKey={key} />}
    </div>
  );
}

/** Keep old export name used by viewMap / tresorerie. */
export function ViewDG_parametres() {
  return <ViewSettings />;
}

export function currentSeuilEngagement() {
  return getAppConfig().seuilEngagement;
}

export function currentSeuilValidationFournisseur() {
  return getAppConfig().seuilValidationFournisseur;
}
