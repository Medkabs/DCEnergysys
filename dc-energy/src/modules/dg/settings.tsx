/*
 * Role-scoped settings hub.
 * - Everyone: password, personal prefs
 * - DG / DGA: trésorerie + CA + config applicative (CI then complementary DG/DGA)
 * - Contrôle Interne: visa on those proposals
 * - Administrateur: same panels with immediate save (no validation circuit)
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
import { getAppConfig, loadUserPrefs, persistAppConfig, saveUserPrefs, type AppConfig, type UserPrefs } from "@/store/appConfig";
import { DATA, commit, saveSetting, useData } from "@/store/data";
import { canPerformAs, currentActingAs, currentDirection, currentPerson, currentProfile, currentRole, go, isActingAs, useSession } from "@/store/session";
import { canEditDomainSettings, currentIsDirector } from "@/store/positionAccess";
import { envoyerAuxRoles } from "@/app/Messagerie";
import { renderParametresGroupePanel } from "@/modules/comptable/tresorerie";
import { ViewRH_parametres } from "@/modules/sgrh/rh";
import { CountBadge, MoneyInput } from "@/components/kit";

function roleLabelCourt(role: string) {
  if (role === "dg") return "DG";
  if (role === "dga") return "DGA";
  if (role === "controle") return "Contrôle Interne";
  return role;
}

function Section({ title, sub, children }: { title: string; sub?: string; children: any }) {
  return (
    <section className="panel" style={{ marginBottom: 16 }}>
      <div className="panel-head">
        <div className="panel-title">
          <h3>{title}</h3>
          {sub ? <CountBadge>{sub}</CountBadge> : null}
        </div>
      </div>
      {children}
    </section>
  );
}

function FieldNum({ label, value, onChange, hint, disabled }: { label: string; value: string; onChange: (v: string) => void; hint?: string; disabled?: boolean }) {
  return (
    <div className="field" style={{ flex: 1, minWidth: "min(220px, 100%)", maxWidth: 360 }}>
      <label className="field-label">{label}</label>
      {label.includes("GNF")
        ? <MoneyInput className="field-input" value={value} disabled={disabled} onValueChange={onChange} />
        : <input type="text" className="field-input" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />}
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
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            const key = currentRole()?.key || "default";
            const next = {
              ...prefs,
              tutorialTourDone: { ...(prefs.tutorialTourDone || {}), [key]: false },
            };
            setPrefs(next);
            saveUserPrefs(id, next);
            toast("Visite guidée réactivée.");
            go("dashboard");
            window.dispatchEvent(new CustomEvent("dce-replay-tutorial"));
          }}
        >
          Relancer le guide de mon rôle
        </button>
      </div>
    </Section>
  );
}

function draftFromConfig(cfg: AppConfig) {
  return {
    seuilFourn: String(cfg.seuilValidationFournisseur),
    grosClient: String(cfg.grosClientSeuilLitres),
    alerteGasoil: String(cfg.stockAlerteGasoil),
    alerteEssence: String(cfg.stockAlerteEssence),
    rappel: String(cfg.rappelEcheanceJours),
    nom: cfg.entrepriseNomAffiche,
    email: cfg.entrepriseEmail,
    tel: cfg.entrepriseTel,
    notifDec: cfg.notifDecisions,
    notifMsg: cfg.notifMessagerie,
  };
}

function configFromDraft(d: ReturnType<typeof draftFromConfig>): Partial<AppConfig> {
  return {
    seuilValidationFournisseur: parseMontant(d.seuilFourn),
    grosClientSeuilLitres: parseMontant(d.grosClient),
    stockAlerteGasoil: parseMontant(d.alerteGasoil),
    stockAlerteEssence: parseMontant(d.alerteEssence),
    rappelEcheanceJours: Math.max(1, Math.round(parseMontant(d.rappel)) || 7),
    entrepriseNomAffiche: d.nom.trim() || ENTREPRISE.nom,
    entrepriseEmail: d.email.trim() || ENTREPRISE.email,
    entrepriseTel: d.tel.trim() || ENTREPRISE.tel,
    notifDecisions: d.notifDec,
    notifMessagerie: d.notifMsg,
  };
}

function AppConfigPanel() {
  const data = useData();
  const { role } = useSession();
  const roleKey = role?.key || "";
  const isAdmin = roleKey === "administrateur";
  const actingControle = isActingAs("controle");
  const isControle = roleKey === "controle" || actingControle;
  const isDirection = (roleKey === "dg" || roleKey === "dga") && !actingControle;
  const needsCircuit = isDirection || isControle;
  const pending = data.appConfigPending;
  const cfg = getAppConfig();
  const [draft, setDraft] = useState(() => draftFromConfig(cfg));
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof draft>(k: K, v: (typeof draft)[K]) => setDraft((d) => ({ ...d, [k]: v }));

  useEffect(() => {
    if (pending?.config) setDraft(draftFromConfig({ ...cfg, ...pending.config } as AppConfig));
    else setDraft(draftFromConfig(cfg));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    cfg.seuilValidationFournisseur,
    cfg.grosClientSeuilLitres,
    cfg.stockAlerteGasoil,
    cfg.stockAlerteEssence,
    cfg.rappelEcheanceJours,
    cfg.entrepriseNomAffiche,
    cfg.entrepriseEmail,
    cfg.entrepriseTel,
    cfg.notifDecisions,
    cfg.notifMessagerie,
    pending?.proposeParId,
    pending?.statut,
    pending?.visaDg?.id,
    pending?.visaDga?.id,
    JSON.stringify(pending?.config || null),
  ]);

  const meId = currentProfile()?.id || "";
  const iProposed = !!(pending && pending.proposeParId === meId);
  const statut = pending?.statut || "attente_controle";
  const iCanValidateControle = !!(pending && isControle && statut === "attente_controle");
  const iCanValidateDirection = !!(pending && statut === "attente_direction" && isDirection && pending.proposeParId !== meId
    && ((roleKey === "dg" && pending.proposeParRole === "dga") || (roleKey === "dga" && pending.proposeParRole === "dg")));
  const iCanValidateCiOrigin =
    !!(pending && statut === "attente_dg_dga" && isDirection
      && ((roleKey === "dg" && !pending.visaDg) || (roleKey === "dga" && !pending.visaDga)));
  const iCanValidate = iCanValidateControle || iCanValidateDirection || iCanValidateCiOrigin;
  const editable = isAdmin || ((isDirection || isControle) && !pending);

  let etapeTxt = "";
  if (pending) {
    if (statut === "attente_controle") {
      etapeTxt = iCanValidateControle ? "À viser ou à rejeter par le Contrôle Interne." : "En attente du Contrôle Interne.";
    } else if (statut === "attente_dg_dga") {
      const parts = [
        pending.visaDg ? `DG : ${pending.visaDg.person}` : "DG : en attente",
        pending.visaDga ? `DGA : ${pending.visaDga.person}` : "DGA : en attente",
      ];
      etapeTxt = `Proposition Contrôle Interne — ${parts.join(" · ")}. Les deux validations sont requises.`;
    } else {
      const cible = pending.proposeParRole === "dg" ? "DGA" : "DG";
      etapeTxt = iCanValidateDirection
        ? `À valider ou à rejeter par le ${cible}.`
        : `Visé par le Contrôle Interne${pending.controlePar ? ` (${pending.controlePar})` : ""} — en attente du ${cible}.`;
    }
  }

  const appliquerConfig = async (p: NonNullable<typeof DATA.appConfigPending>, notifyRoles: string[]) => {
    const ok = await persistAppConfig(p.config || {});
    DATA.appConfigPending = null;
    commit();
    await saveSetting("app_config_pending", null);
    if (!ok) { toast("⚠ Échec d'application — réessaie."); return false; }
    await envoyerAuxRoles(notifyRoles,
      `[Config appliquée] Configuration applicative validée par ${currentPerson()} (${roleLabelCourt(roleKey)}).`);
    toast("Configuration validée et appliquée.");
    return true;
  };

  const proposer = async () => {
    if (DATA.appConfigPending) { toast("Une proposition de configuration est déjà en attente."); return; }
    if (roleKey !== "dg" && roleKey !== "dga" && roleKey !== "controle") {
      toast("Seuls DG, DGA ou Contrôle Interne peuvent proposer.");
      return;
    }
    const nextCfg = configFromDraft(draft);
    const fromCi = isControle;
    const pendingRow = {
      config: nextCfg,
      proposeParId: currentProfile()?.id || "",
      proposePar: currentPerson(),
      proposeParRole: roleKey,
      proposeLe: DATA.today,
      statut: (fromCi ? "attente_dg_dga" : "attente_controle") as "attente_controle" | "attente_dg_dga",
      visaDg: undefined as undefined | { id: string; person: string; le: string },
      visaDga: undefined as undefined | { id: string; person: string; le: string },
    };
    if (!pendingRow.proposeParId) { toast("Compte introuvable — impossible de soumettre."); return; }
    DATA.appConfigPending = pendingRow;
    commit();
    const ok = await saveSetting("app_config_pending", pendingRow);
    if (!ok) {
      DATA.appConfigPending = null;
      commit();
      toast("⚠ Échec de l'enregistrement — réessaie.");
      return;
    }
    if (fromCi) {
      const envoyes = await envoyerAuxRoles(["dg", "dga"],
        `[Config à valider] Configuration applicative\n` +
        `Proposée par ${pendingRow.proposePar} (Contrôle Interne) le ${pendingRow.proposeLe}.\n` +
        `Validation fournisseur : ${fmtGNF(nextCfg.seuilValidationFournisseur || 0)}\n` +
        `Validation requise du DG et du DGA dans Paramètres.`);
      toast(envoyes ? "Configuration soumise — en attente des validations DG et DGA." : "Proposition enregistrée (notification DG/DGA indisponible).");
      return;
    }
    const envoyes = await envoyerAuxRoles(["controle"],
      `[Config à viser] Configuration applicative\n` +
      `Proposée par ${pendingRow.proposePar} (${roleLabelCourt(roleKey)}) le ${pendingRow.proposeLe}.\n` +
      `Validation fournisseur : ${fmtGNF(nextCfg.seuilValidationFournisseur || 0)}\n` +
      `À viser dans Paramètres, puis validation par le ${roleKey === "dg" ? "DGA" : "DG"}.`);
    toast(envoyes ? "Configuration soumise — en attente du Contrôle Interne." : "Proposition enregistrée (notification CI indisponible).");
  };

  const valider = async () => {
    const p = DATA.appConfigPending;
    if (!p) { toast("Aucune proposition en attente."); return; }

    if (p.statut === "attente_controle") {
      if (!canPerformAs("controle")) {
        toast("Ouvrez la direction Contrôle pour viser (DG/DGA : votre nom sera joint à l'action).");
        return;
      }
      const next = {
        ...p,
        statut: "attente_direction" as const,
        controleParId: currentProfile()?.id || "",
        controlePar: currentPerson(),
        controleLe: DATA.today,
      };
      DATA.appConfigPending = next;
      commit();
      const ok = await saveSetting("app_config_pending", next);
      if (!ok) {
        DATA.appConfigPending = p;
        commit();
        toast("⚠ Échec du visa — réessaie.");
        return;
      }
      const cible = p.proposeParRole === "dg" ? "dga" : "dg";
      await envoyerAuxRoles([cible, p.proposeParRole],
        `[Config visée CI] Configuration applicative\n` +
        `Visée par ${currentPerson()} (Contrôle Interne).\n` +
        `Le ${cible === "dg" ? "DG" : "DGA"} doit valider dans Paramètres.`);
      toast(`Visé — en attente du ${cible === "dg" ? "DG" : "DGA"}.`);
      return;
    }

    if (p.statut === "attente_dg_dga") {
      if (roleKey !== "dg" && roleKey !== "dga") { toast("Seuls le DG et le DGA valident cette proposition."); return; }
      const visa = { id: meId, person: currentPerson(), le: DATA.today };
      const next = {
        ...p,
        visaDg: roleKey === "dg" ? visa : p.visaDg,
        visaDga: roleKey === "dga" ? visa : p.visaDga,
      };
      if ((roleKey === "dg" && p.visaDg) || (roleKey === "dga" && p.visaDga)) {
        toast("Vous avez déjà validé cette proposition.");
        return;
      }
      DATA.appConfigPending = next;
      commit();
      const ok = await saveSetting("app_config_pending", next);
      if (!ok) {
        DATA.appConfigPending = p;
        commit();
        toast("⚠ Échec de la validation — réessaie.");
        return;
      }
      if (next.visaDg && next.visaDga) {
        await appliquerConfig(next, ["controle", "dg", "dga"]);
        return;
      }
      const manque = next.visaDg ? "DGA" : "DG";
      await envoyerAuxRoles([manque === "DG" ? "dg" : "dga", "controle"],
        `[Config — visa ${roleLabelCourt(roleKey)}] ${currentPerson()} a validé. Encore en attente du ${manque}.`);
      toast(`Votre validation est enregistrée — en attente du ${manque}.`);
      return;
    }

    if (p.proposeParId === meId) { toast("Vous ne pouvez pas valider votre propre proposition."); return; }
    if (!((roleKey === "dg" && p.proposeParRole === "dga") || (roleKey === "dga" && p.proposeParRole === "dg"))) {
      toast("Seul le DG ou le DGA complémentaire peut valider à cette étape.");
      return;
    }
    await appliquerConfig(p, [p.proposeParRole, "controle"]);
  };

  const rejeter = async () => {
    const p = DATA.appConfigPending;
    if (!p) return;
    const asControle = isControle && p.statut === "attente_controle";
    const asDirection = p.statut === "attente_direction"
      && ((roleKey === "dg" && p.proposeParRole === "dga") || (roleKey === "dga" && p.proposeParRole === "dg"));
    const asDgDga = p.statut === "attente_dg_dga" && (roleKey === "dg" || roleKey === "dga");
    if (!asControle && !asDirection && !asDgDga) { toast("Vous ne pouvez pas rejeter à cette étape."); return; }
    DATA.appConfigPending = null;
    commit();
    const ok = await saveSetting("app_config_pending", null);
    if (!ok) toast("⚠ Échec du rejet — réessaie.");
    else {
      const notify = asDgDga
        ? ["controle", "dg", "dga"]
        : [p.proposeParRole, ...((asDirection || asControle) ? ["controle"] as const : [])];
      await envoyerAuxRoles(notify,
        `[Config rejetée] Configuration applicative rejetée par ${currentPerson()} (${roleLabelCourt(roleKey)}).`);
      toast("Proposition rejetée.");
    }
  };

  const annuler = async () => {
    const p = DATA.appConfigPending;
    if (!p || p.proposeParId !== meId) { toast("Aucune de vos propositions à annuler."); return; }
    DATA.appConfigPending = null;
    commit();
    const ok = await saveSetting("app_config_pending", null);
    toast(ok ? "Proposition annulée." : "⚠ Échec de l'annulation — réessaie.");
  };

  const saveAdmin = async () => {
    const ok = await persistAppConfig(configFromDraft(draft));
    toast(ok ? "Configuration applicative enregistrée." : "⚠ Échec de sauvegarde — réessaie.");
  };

  return (
    <Section
      title="Configuration applicative"
      sub={isAdmin
        ? "Administrateur — enregistrement immédiat"
        : isControle
          ? "Contrôle Interne — proposition validée par DG et DGA"
          : "DG / DGA — circuit Contrôle Interne puis validation croisée"}
    >
      <div className="rowsub" style={{ marginBottom: 14 }}>
        Seuils métier, alertes stock et identité affichée dans l’app. Ces valeurs remplacent les constantes par défaut.
        {isDirection ? " Circuit Direction : proposition → visa Contrôle Interne → validation du DG/DGA complémentaire." : null}
        {isControle ? " Circuit Contrôle Interne : votre proposition doit être validée par le DG et le DGA." : null}
        {isAdmin ? " En tant qu'administrateur, vous pouvez enregistrer sans validation." : null}
      </div>
      {pending ? (
        <div className="alert-box warn" style={{ marginBottom: 12 }}>
          Proposition de {pending.proposePar} ({roleLabelCourt(pending.proposeParRole)}) le {pending.proposeLe}. {etapeTxt}
        </div>
      ) : null}
      <div className="row wrap" style={{ gap: 14, marginBottom: 12 }}>
        <FieldNum disabled={!editable} label="Validation fournisseur Achats (GNF)" value={draft.seuilFourn} onChange={(v) => set("seuilFourn", v)} hint="Au-delà : Contrôle Interne puis DG" />
        <FieldNum disabled={!editable} label="Gros client — seuil litres" value={draft.grosClient} onChange={(v) => set("grosClient", v)} hint="Volume à partir duquel un client est « gros compte »" />
      </div>
      <div className="row wrap" style={{ gap: 14, marginBottom: 12 }}>
        <FieldNum disabled={!editable} label="Alerte stock Gasoil (L)" value={draft.alerteGasoil} onChange={(v) => set("alerteGasoil", v)} />
        <FieldNum disabled={!editable} label="Alerte stock Essence (L)" value={draft.alerteEssence} onChange={(v) => set("alerteEssence", v)} />
        <FieldNum disabled={!editable} label="Rappel échéance créances (jours)" value={draft.rappel} onChange={(v) => set("rappel", v)} />
      </div>
      <div className="row wrap" style={{ gap: 14, marginBottom: 12 }}>
        <div className="field" style={{ flex: 1, minWidth: "min(220px, 100%)" }}>
          <label className="field-label">Nom affiché</label>
          <input className="field-input" value={draft.nom} disabled={!editable} onChange={(e) => set("nom", e.target.value)} />
        </div>
        <div className="field" style={{ flex: 1, minWidth: "min(220px, 100%)" }}>
          <label className="field-label">E-mail société</label>
          <input className="field-input" value={draft.email} disabled={!editable} onChange={(e) => set("email", e.target.value)} />
        </div>
        <div className="field" style={{ flex: 1, minWidth: "min(220px, 100%)" }}>
          <label className="field-label">Téléphone</label>
          <input className="field-input" value={draft.tel} disabled={!editable} onChange={(e) => set("tel", e.target.value)} />
        </div>
      </div>
      <div className="row wrap" style={{ gap: 18, marginBottom: 14 }}>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={draft.notifDec} disabled={!editable} onChange={(e) => set("notifDec", e.target.checked)} />
          Notifications décisions (défaut nouveaux comptes)
        </label>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={draft.notifMsg} disabled={!editable} onChange={(e) => set("notifMsg", e.target.checked)} />
          Notifications messagerie (défaut)
        </label>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {iCanValidate ? (
          <>
            <button type="button" className="btn gold" disabled={busy} onClick={() => { setBusy(true); void valider().finally(() => setBusy(false)); }}>
              {iCanValidateControle ? "Viser (Contrôle Interne)" : iCanValidateCiOrigin ? "Valider (DG/DGA)" : "Valider et appliquer"}
            </button>
            <button type="button" className="btn danger sm" disabled={busy} onClick={() => { setBusy(true); void rejeter().finally(() => setBusy(false)); }}>
              Rejeter
            </button>
          </>
        ) : null}
        {iProposed ? (
          <button type="button" className="btn ghost sm" disabled={busy} onClick={() => { setBusy(true); void annuler().finally(() => setBusy(false)); }}>
            Annuler ma proposition
          </button>
        ) : null}
        {isAdmin ? (
          <button type="button" className="btn gold" disabled={busy} onClick={() => { setBusy(true); void saveAdmin().finally(() => setBusy(false)); }}>
            Enregistrer la configuration
          </button>
        ) : null}
        {(isDirection || isControle) && !pending ? (
          <button type="button" className="btn gold" disabled={busy} onClick={() => { setBusy(true); void proposer().finally(() => setBusy(false)); }}>
            {isControle ? "Soumettre au DG et au DGA" : "Soumettre au Contrôle Interne"}
          </button>
        ) : null}
      </div>
    </Section>
  );
}

const ROLE_FIELDS: Record<string, { title: string; sub: string; fields: { key: keyof ReturnType<typeof getAppConfig>; label: string; hint: string }[] }> = {
  comptable: {
    title: "Paramètres Comptabilité",
    sub: "Chef Comptable — caisse, AP, paiements et facturation",
    fields: [
      { key: "fondsNonRecusJours", label: "Fonds accordés non reçus (jours)", hint: "Alerte Contrôle si un appro reste « accordé » au-delà de ce délai." },
      { key: "comptageCaisseJours", label: "Comptage de caisse (jours)", hint: "Alerte si aucun comptage n'a été fait depuis ce nombre de jours." },
      { key: "comptaApRetardJours", label: "AP en retard (jours)", hint: "Autorisation en attente comptable signalée au-delà de ce délai." },
      { key: "comptaPlafondPaiementEmploye", label: "Plafond paiement employé (GNF)", hint: "Au-delà, seul le Chef Comptable confirme le paiement." },
      { key: "comptaRapprochementJours", label: "Rapprochement bancaire (jours)", hint: "Alerte si aucun import Excel / rapprochement depuis ce délai. Fichier .xlsx/.csv (Sage, banque, autre logiciel) — colonnes : Date, Libellé, N° pièce, Compte, Tiers, Débit, Crédit." },
      { key: "comptaFactureRetardJours", label: "Facturation après chargement (jours)", hint: "Commande chargée non facturée signalée au-delà." },
      { key: "rappelEcheanceJours", label: "Rappel échéance créances (jours)", hint: "Créances signalées quand l'échéance approche." },
      { key: "echeanceClientJours", label: "Échéance client défaut (jours)", hint: "Délai proposé si le contrat client n'en fixe pas." },
    ],
  },
  commercial: {
    title: "Paramètres Commercial",
    sub: "Directeur Commercial — seuils clients et plafonds",
    fields: [
      { key: "echeanceClientJours", label: "Échéance de paiement par défaut (jours)", hint: "Proposée à la création d'un client et utilisée si le contrat ne fixe pas de délai." },
      { key: "grosClientSeuilLitres", label: "Gros compte (litres / mois)", hint: "Volume à partir duquel un client est suivi comme gros compte." },
      { key: "rappelEcheanceJours", label: "Rappel avant échéance (jours)", hint: "Les créances qui arrivent à échéance dans ce délai sont signalées." },
      { key: "commercialRemiseMaxPct", label: "Remise max (%)", hint: "Au-delà, un employé commercial doit passer par le directeur." },
      { key: "commercialPlafondCommande", label: "Plafond commande (GNF)", hint: "Commandes au-dessus de ce montant signalées au directeur." },
    ],
  },
  operations: {
    title: "Paramètres Opérations",
    sub: "Directeur Opérations — stock, SLA et Transit",
    fields: [
      { key: "stockAlerteGasoil", label: "Alerte Gasoil (litres)", hint: "Le stock gasoil passe en alerte sous ce volume." },
      { key: "stockAlerteEssence", label: "Alerte Essence (litres)", hint: "Le stock essence passe en alerte sous ce volume." },
      { key: "opsPriseEnChargeHeures", label: "SLA prise en charge (heures)", hint: "Délai max avant marquage retard sur les commandes à prendre." },
      { key: "opsEcartStockInvestigationLitres", label: "Écart stock → investigation (L)", hint: "Au-delà, une investigation CI est proposée automatiquement." },
      { key: "delaiDouaneJours", label: "Transit — délai douanier estimé (jours)", hint: "Référence pour les retards douane / achats internationaux." },
      { key: "transitChargementSlaHeures", label: "Transit — SLA chargement (heures)", hint: "Bon à charger marqué en retard au-delà de ce délai." },
      { key: "transitAlerteAttenteJours", label: "Transit — alerte attente (jours)", hint: "Alerte forte si un bon reste non chargé aussi longtemps." },
      { key: "transitBlDoublonBloque", label: "Transit — bloquer BL en doublon (1/0)", hint: "1 = refuse un n° BL déjà utilisé sur une autre citerne." },
    ],
  },
  achats: {
    title: "Paramètres Achats",
    sub: "Directeur Achats — seuils et délais consultation",
    fields: [
      { key: "seuilValidationFournisseur", label: "Validation fournisseur (GNF)", hint: "Au-delà, le fournisseur retenu passe par le Contrôle Interne puis la Direction." },
      { key: "achatsConsultationJours", label: "Délai max consultation (jours)", hint: "Alerte si une consultation fournisseurs dépasse ce délai." },
      { key: "achatsOffresMin", label: "Offres minimum", hint: "Nombre minimum d'offres avant sélection fournisseur." },
      { key: "achatsDaInactiveJours", label: "DA inactive (jours)", hint: "Alerte pilotage équipe si une DA n'avance pas." },
      { key: "delaiDouaneJours", label: "Délai douanier (jours)", hint: "Référence pour les achats internationaux." },
    ],
  },
  controle: {
    title: "Paramètres de contrôle",
    sub: "Contrôle interne — délais, seuils et alertes opérationnels",
    fields: [
      { key: "alerteDossierJours", label: "Dossier en retard (jours)", hint: "Un dossier en attente est marqué en retard à partir de ce nombre de jours." },
      { key: "delaiCiCourtHeures", label: "Délai CI court (heures)", hint: "Seuils de créance et bons de commande à viser — délai avant « dépassé »." },
      { key: "delaiCiStandardHeures", label: "Délai CI standard (heures)", hint: "Décaissements à vérifier — délai avant « dépassé »." },
      { key: "delaiCiLongJours", label: "Délai CI long (jours ouvrés)", hint: "RH, contrats, transporteurs, rapprochements bancaires." },
      { key: "seuilIncidentsTransporteur", label: "Seuil incidents transporteur", hint: "À partir de ce nombre, le transporteur apparaît en alerte rouge." },
      { key: "risqueCritiqueMin", label: "Risque critique (P×I ≥)", hint: "Score minimal pour le niveau Critique dans la cartographie." },
      { key: "risqueEleveMin", label: "Risque élevé (P×I ≥)", hint: "Score minimal pour le niveau Élevé." },
      { key: "risqueMoyenMin", label: "Risque moyen (P×I ≥)", hint: "Score minimal pour le niveau Moyen." },
      { key: "apJustificationEcartMin", label: "Justification écart AP (caractères)", hint: "Longueur minimale pour juger conforme une autorisation avec écart facture / BC." },
      { key: "fondsNonRecusJours", label: "Fonds accordés non reçus (jours)", hint: "Alerte si un approvisionnement de caisse reste « accordé » trop longtemps." },
      { key: "comptageCaisseJours", label: "Comptage de caisse (jours)", hint: "Alerte si aucun comptage n'a été fait depuis ce nombre de jours." },
      { key: "rappelEcheanceJours", label: "Rappel échéance créances (jours)", hint: "Créances signalées quand l'échéance approche." },
      { key: "stockAlerteGasoil", label: "Alerte stock Gasoil (L)", hint: "Utilisé pour le suivi anti-fraude carburant." },
      { key: "stockAlerteEssence", label: "Alerte stock Essence (L)", hint: "Utilisé pour le suivi anti-fraude carburant." },
      { key: "delaiDouaneJours", label: "Délai douanier (jours)", hint: "Référence pour les retards sur achats internationaux." },
    ],
  },
  rh: {
    title: "Paramètres RH",
    sub: "Directeur RH — congés, pointage et alertes contrats",
    fields: [
      { key: "congesAnnuelsJours", label: "Congés annuels (jours)", hint: "Solde par défaut à l'ouverture d'un dossier employé." },
      { key: "minutesRetardSeuil", label: "Seuil retard pointage (min)", hint: "En dessous, le retard n'est pas comptabilisé." },
      { key: "rhCongeRetardJours", label: "Congé en retard (jours)", hint: "Demande de congé en attente signalée au-delà." },
      { key: "rhContratAlerteJours", label: "Alerte fin contrat / essai (jours)", hint: "Fenêtre d'alerte avant échéance." },
    ],
  },
  secretariat_general: {
    title: "Paramètres Secrétariat",
    sub: "Secrétaire Général — archives, impressions, courrier",
    fields: [
      { key: "conservationArchivesAnnees", label: "Conservation des archives (années)", hint: "Durée de conservation indiquée lors du classement." },
      { key: "copiesImpression", label: "Copies par défaut", hint: "Quantité proposée sur une demande d'impression." },
      { key: "sgImpressionSlaHeures", label: "SLA impressions (heures)", hint: "Demande d'impression en retard au-delà." },
      { key: "sgCourrierReponseJours", label: "Réponse courrier (jours)", hint: "Courrier entrant sans suite signalé au-delà." },
    ],
  },
  projets_marches: {
    title: "Paramètres Projets & Marchés",
    sub: "Directeur — AO, délais et documents",
    fields: [
      { key: "rappelSoumissionJours", label: "Rappel avant date limite (jours)", hint: "AO signalé quand la date limite de soumission approche." },
      { key: "pmAoInactiveJours", label: "AO inactive (jours)", hint: "Procédure sans avancement signalée au-delà." },
      { key: "pmDocExpireAlerteJours", label: "Doc admin avant expiration (jours)", hint: "Alerte sur documents administratifs bientôt expirés." },
    ],
  },
};

function RoleSettings({ roleKey }: { roleKey: string }) {
  const spec = ROLE_FIELDS[roleKey];
  const cfg = getAppConfig();
  const canEdit = canEditDomainSettings(roleKey);
  const [draft, setDraft] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!spec) return;
    const next: Record<string, string> = {};
    spec.fields.forEach((f) => { next[f.key] = String(cfg[f.key] ?? ""); });
    setDraft(next);
  }, [roleKey, cfg.alerteDossierJours, cfg.delaiCiCourtHeures, cfg.delaiCiStandardHeures, cfg.delaiCiLongJours, cfg.seuilIncidentsTransporteur, cfg.risqueCritiqueMin, cfg.risqueEleveMin, cfg.risqueMoyenMin, cfg.apJustificationEcartMin, cfg.fondsNonRecusJours, cfg.comptageCaisseJours, cfg.echeanceClientJours, cfg.grosClientSeuilLitres, cfg.rappelEcheanceJours, cfg.stockAlerteGasoil, cfg.stockAlerteEssence, cfg.seuilValidationFournisseur, cfg.conservationArchivesAnnees, cfg.copiesImpression, cfg.rappelSoumissionJours, cfg.delaiDouaneJours, cfg.achatsConsultationJours, cfg.achatsOffresMin, cfg.achatsDaInactiveJours, cfg.commercialRemiseMaxPct, cfg.commercialPlafondCommande, cfg.opsPriseEnChargeHeures, cfg.opsEcartStockInvestigationLitres, cfg.transitChargementSlaHeures, cfg.transitAlerteAttenteJours, cfg.transitBlDoublonBloque, cfg.comptaApRetardJours, cfg.comptaPlafondPaiementEmploye, cfg.comptaRapprochementJours, cfg.comptaFactureRetardJours, cfg.congesAnnuelsJours, cfg.minutesRetardSeuil, cfg.rhCongeRetardJours, cfg.rhContratAlerteJours, cfg.sgImpressionSlaHeures, cfg.sgCourrierReponseJours, cfg.pmAoInactiveJours, cfg.pmDocExpireAlerteJours]);
  if (!spec) return null;
  const save = async () => {
    if (!canEdit) { toast("Seuls le directeur de direction (ou l'administrateur) peuvent modifier ces paramètres."); return; }
    const partial: Record<string, number> = {};
    spec.fields.forEach((f) => { partial[f.key] = Math.max(0, parseMontant(draft[f.key] || "0")); });
    const ok = await persistAppConfig(partial);
    toast(ok ? "Paramètres enregistrés." : "⚠ Échec de l'enregistrement — réessaie.");
  };
  return (
    <Section
      title={spec.title}
      sub={canEdit
        ? spec.sub
        : `${spec.sub} — lecture seule (réservé au directeur).`}
    >
      {!canEdit ? (
        <div className="rowsub" style={{ marginBottom: 12 }}>
          Vous voyez les seuils en vigueur. Demandez à votre directeur de direction pour les faire évoluer.
        </div>
      ) : null}
      <div className="row wrap" style={{ gap: 14, marginBottom: 14 }}>
        {spec.fields.map((f) => (
          <FieldNum key={f.key} label={f.label} hint={f.hint} value={draft[f.key] ?? ""} disabled={!canEdit} onChange={(v) => setDraft({ ...draft, [f.key]: v })} />
        ))}
      </div>
      {canEdit ? <button type="button" className="btn gold" onClick={save}>Enregistrer</button> : null}
    </Section>
  );
}

/** Unified settings page — content depends on the logged-in role. */
export function ViewSettings() {
  const { role, profile } = useSession();
  const key = role?.key || "";
  const isAdmin = key === "administrateur";
  const isDgCore = key === "dg" || key === "dga" || isAdmin;
  const isControle = key === "controle" || isActingAs("controle");
  const isRh = key === "rh" || isActingAs("rh");
  const dir = currentDirection() || role?.direction || key;
  const settingsKey = dir === "comptabilite" ? "comptable" : dir;
  const showDomainSettings = !isAdmin && settingsKey !== "dg" && settingsKey !== "dga" && !!ROLE_FIELDS[settingsKey];

  useData();
  void currentActingAs();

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
                : isControle
                  ? "Visa des paramètres financiers et de la configuration applicative proposés par la Direction."
                  : "Préférences de votre compte et paramètres autorisés pour votre direction."}
          </p>
        </div>
      </div>

      <DeviceBannerPanel />
      <PersonalPrefsPanel />

      {(isDgCore || isControle) && renderParametresGroupePanel()}

      {(isDgCore || isControle) && <AppConfigPanel />}

      {showDomainSettings && <RoleSettings roleKey={settingsKey} />}
      {isRh && <ViewRH_parametres />}
    </div>
  );
}

/** Keep old export name used by viewMap / tresorerie. */
export function ViewDG_parametres() {
  return <ViewSettings />;
}

export function currentSeuilValidationFournisseur() {
  return getAppConfig().seuilValidationFournisseur;
}
