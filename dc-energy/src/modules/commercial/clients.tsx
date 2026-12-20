import { useState } from "react";
import { Plus, RefreshCw, SlidersHorizontal, X } from "lucide-react";
import { getAppConfig } from "@/store/appConfig";
import { DATA, render, useData, currentFiliale } from "@/store/data";
import { dbInsert, dbUpdate, dbDelete } from "@/lib/db";
import { toast, openModal, closeModal, Modal, confirmerSuppression, openErrorBanner } from "@/lib/ui";
import { fmtGNF } from "@/lib/format";
import { Panel, EmptyRow, Field, Grid, MoneyInput, TableWrap } from "@/components/kit";
import { recalculerEncoursClients } from "@/modules/comptable";
import { currentIsDirector } from "@/store/positionAccess";
import { clientExtra, saveClientExtra, seuilsClient, type ClientParamKey } from "@/store/clientSettings";
import { currentPerson } from "@/store/session";
import { logValidation } from "@/modules/manuel/manuelViews";

function emptyCpDraft(): any {
  return {
    nom: "", categorie: "", secteur: "", contact: "", telephone: "", email: "", adresse: "", filiale: currentFiliale() || "",
    seuilCredit: "", echeanceJours: String(getAppConfig().echeanceClientJours || 30), prixVente: "", rccm: "", nif: "", errors: {},
  };
}
let cpFormOpen = false;
let cpDraft: any = emptyCpDraft();
let cpSubmitting = false;

export function cpToggleForm() {
  cpFormOpen = !cpFormOpen;
  if (cpFormOpen) cpDraft = emptyCpDraft();
  render();
}
/** Inputs are controlled: the draft is always up to date (original read the DOM here). */
export function cpCapture() {}
export function cpSetField(key: string, val: any) {
  cpCapture();
  cpDraft[key] = val;
  if (cpDraft.errors[key]) delete cpDraft.errors[key];
  render();
}
export function clientEstIncomplet(c: any): boolean {
  return !c.contact || c.contact === "—" || !c.telephone || c.telephone === "—" || !c.email || c.email === "—" || !c.adresse || c.adresse === "—";
}

export function cpSubmit() {
  cpCapture();
  const errors: Record<string, boolean> = {};
  const filiale = currentFiliale() || cpDraft.filiale;
  if (!cpDraft.nom.trim()) errors.nom = true;
  if (!filiale) errors.filiale = true;
  if (!cpDraft.contact.trim()) errors.contact = true;
  if (!cpDraft.seuilCredit || isNaN(parseInt(cpDraft.seuilCredit.replace(/\D/g, ""), 10))) errors.seuilCredit = true;
  if (DATA.clients[cpDraft.nom.trim()]) errors.nom = true;
  if (Object.keys(errors).length) { cpDraft.errors = errors; render(); return; }

  cpSubmitAsync(filiale);
}

export async function cpSubmitAsync(filiale: string) {
  const nom = cpDraft.nom.trim();
  const newClient: any = {
    categorie: cpDraft.categorie || null, secteur: cpDraft.secteur.trim() || "—", contact: cpDraft.contact.trim() || "—", telephone: cpDraft.telephone.trim() || "—",
    email: cpDraft.email.trim() || "—", adresse: cpDraft.adresse.trim() || "—", filiale,
    rccm: cpDraft.rccm ? cpDraft.rccm.trim() : null, nif: cpDraft.nif ? cpDraft.nif.trim() : null,
    seuilCredit: parseInt((cpDraft.seuilCredit || "0").replace(/\D/g, ""), 10) || 0,
    echeanceJours: parseInt((cpDraft.echeanceJours || "30").replace(/\D/g, ""), 10) || 30,
    encours: 0, clientDepuis: DATA.today,
  };

  cpSubmitting = true;
  render();

  const inserted = await dbInsert("clients", {
    nom, categorie: newClient.categorie, secteur: newClient.secteur, contact: newClient.contact, telephone: newClient.telephone, email: newClient.email,
    adresse: newClient.adresse, filiale: newClient.filiale, rccm: newClient.rccm, nif: newClient.nif, seuil_credit: newClient.seuilCredit,
    echeance_jours: newClient.echeanceJours, encours: 0, client_depuis: newClient.clientDepuis,
  });

  cpSubmitting = false;
  if (!inserted) {
    render();
    openErrorBanner(`Échec de l'enregistrement du profil client « ${nom} ». Rien n'a été transmis — ouvrez la console du navigateur (F12) pour voir le message d'erreur exact de Supabase, ou vérifiez la table "clients" et sa policy RLS.`);
    return;
  }

  newClient.id = inserted.id;
  DATA.clients[nom] = newClient;
  const prix = parseInt(String(cpDraft.prixVente || "").replace(/\D/g, ""), 10) || 0;
  if (prix > 0) await saveClientExtra(nom, { ...clientExtra(nom), prixVenteGnflitre: prix });
  toast(`Profil client « ${nom} » créé et confirmé en base — ${filiale}.${clientEstIncomplet(newClient) ? " Profil incomplet — pensez à compléter les coordonnées." : ""}`);
  cpFormOpen = false;
  render();
}

function CpForm() {
  useData();
  const err = cpDraft.errors || {};
  const star = (k: string) => (err[k] ? <span style={{ color: "var(--red)" }}>*</span> : null);
  const input = (k: string, placeholder: string, opts: { numeric?: boolean } = {}) => (
    <input
      type="text" id={`cp-${k}`} className="field-input" inputMode={opts.numeric ? "numeric" : undefined}
      style={err[k] ? { borderColor: "var(--red)" } : undefined} placeholder={placeholder}
      value={cpDraft[k] || ""} onChange={(e) => cpSetField(k, e.target.value)}
    />
  );
  return (
    <div style={{ marginTop: 14, padding: 16, border: "1.5px solid var(--gray-200)", borderRadius: 10, background: "var(--gray-50)" }}>
      <Grid cols={2} style={{ marginBottom: 12 }}>
        <Field label={<>Nom du client {star("nom")}</>} error={!!err.nom}>{input("nom", "Ex : Négoce Atlantique SARL")}</Field>
        <Field label="Secteur d'activité">{input("secteur", "Ex : Distribution")}</Field>
      </Grid>
      <Grid cols={2} style={{ marginBottom: 12 }}>
        <Field label={<>Contact principal {star("contact")}</>} error={!!err.contact}>{input("contact", "Nom du contact")}</Field>
        <Field label="Téléphone">{input("telephone", "+224 ...")}</Field>
      </Grid>
      <Grid cols={2} style={{ marginBottom: 12 }}>
        <Field label="Email">{input("email", "contact@client.com")}</Field>
        <Field label="Adresse">{input("adresse", "Ville, quartier")}</Field>
      </Grid>
      <Grid cols={2} style={{ marginBottom: 12 }}>
        <Field label="RCCM du client">{input("rccm", "Ex : RCCM/GC-KAL-M2/085.9666/2017")}</Field>
        <Field label="NIF du client">{input("nif", "Ex : 154062665 3N")}</Field>
      </Grid>
      <div className="rowsub" style={{ marginTop: -8, marginBottom: 12 }}>RCCM et NIF apparaissent sur la facture imprimée du client.</div>
      <Grid cols={2} style={{ marginBottom: 14 }}>
        <Field label="Activité rattachée">
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--navy-800)", paddingTop: 6 }}>{currentFiliale()}</div>
        </Field>
        <Field label={<>Seuil de créance (GNF) {star("seuilCredit")}</>} error={!!err.seuilCredit}>
          <MoneyInput className="field-input" style={err.seuilCredit ? { borderColor: "var(--red)" } : undefined} value={cpDraft.seuilCredit || ""} onValueChange={(value) => cpSetField("seuilCredit", value)} placeholder="0" />
        </Field>
      </Grid>
      <Grid cols={2} style={{ marginBottom: 14 }}>
        <Field label="Échéance de paiement (jours)">{input("echeanceJours", "Ex : 30", { numeric: true })}</Field>
        <Field label="Prix de vente applicable (GNF / litre)">
          <MoneyInput className="field-input" value={cpDraft.prixVente || ""} onValueChange={(value) => cpSetField("prixVente", value)} placeholder="Ex : 12500" />
        </Field>
      </Grid>
      <button className="btn gold" id="cp-submit-btn" disabled={cpSubmitting} onClick={cpSubmit}>
        {cpSubmitting ? "Enregistrement en cours..." : "Enregistrer le profil"}
      </button>
    </div>
  );
}

export function ViewClientsProfils() {
  const data = useData();
  const entries = Object.entries(data.clients as Record<string, any>).filter(([, c]) => !currentFiliale() || c.filiale === currentFiliale());
  return (
    <Panel title="Profils clients" count={`${entries.length} client${entries.length > 1 ? "s" : ""} — ${currentFiliale()}`}>
      <div className="rowsub" style={{ marginBottom: 12 }}>Sans identifiants de connexion client, chaque profil et chaque commande sont paramétrés ici directement par les équipes internes.</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className={`btn ${cpFormOpen ? "ghost" : "gold"} sm`} onClick={cpToggleForm}>
          {cpFormOpen ? <><X size={14} /> Annuler</> : <><Plus size={14} /> Nouveau profil client</>}
        </button>
        <button className="btn ghost sm" onClick={() => recalculerEncoursClients()}>
          <RefreshCw size={14} /> Recalculer les encours (à partir des factures existantes)
        </button>
      </div>

      {cpFormOpen ? <CpForm /> : null}

      <div style={{ marginTop: 16 }}>
        <TableWrap>
          <table>
            <thead><tr><th>Client</th><th>Contact</th><th>Activité</th><th>Seuil de créance</th><th>Seuil d'engagement</th><th>Échéance</th><th>Encours</th><th></th></tr></thead>
            <tbody>
              {entries.length === 0 ? <EmptyRow cols={8}>Aucun profil client pour cette activité.</EmptyRow> : null}
              {entries.map(([name, c]) => {
                const pct = c.seuilCredit > 0 ? Math.min(100, Math.round((c.encours / c.seuilCredit) * 100)) : 0;
                const incomplet = clientEstIncomplet(c);
                return (
                  <tr key={name}>
                    <td>
                      <div className="rowtitle">
                        {name}
                        {incomplet ? <span className="tag" style={{ background: "var(--red-bg)", color: "var(--red-dark)", marginLeft: 4 }}>Profil incomplet</span> : null}
                      </div>
                      <div className="rowsub">{c.secteur && c.secteur !== "—" ? c.secteur + " · " : ""}Client depuis {c.clientDepuis}</div>
                    </td>
                    <td>
                      <div className="rowtitle" style={{ fontSize: 12.5 }}>{c.contact}</div>
                      <div className="rowsub">{c.telephone} · {c.email}</div>
                    </td>
                    <td>{c.filiale}</td>
                    <td className="amount">{fmtGNF(c.seuilCredit)}</td>
                    <td className="amount">
                      {seuilsClient(name).specifique.seuilEngagement ? fmtGNF(seuilsClient(name).seuilEngagement) : "—"}
                      <div className="rowsub">{seuilsClient(name).specifique.seuilEngagement ? "propre à ce client" : "non défini"}</div>
                    </td>
                    <td>{c.echeanceJours || 30} jours</td>
                    <td>
                      <div className="amount" style={{ marginBottom: 4 }}>{fmtGNF(c.encours)}</div>
                      <div className="seuilbar" style={{ margin: 0, width: 110 }}>
                        <div className="fill" style={{ width: `${pct}%`, background: pct >= 90 ? "var(--red)" : "var(--green)" }} />
                      </div>
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button className="btn gold sm" onClick={() => openClientParamsModal(name)} title="Seuils et paramètres propres à ce client">
                        <SlidersHorizontal size={13} /> Paramètres
                      </button>{" "}
                      <button className="btn ghost sm" onClick={() => openCpEditModal(name)}>Modifier</button>{" "}
                      <button className="btn danger sm" onClick={() => supprimerClient(name)}>Supprimer</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </div>
    </Panel>
  );
}

function CpEditModal({ nom }: { nom: string }) {
  const c = DATA.clients[nom];
  const isDCEnergy = c?.filiale === "DC Energy";
  const clean = (v: any) => (v === "—" ? "" : v || "");
  const [f, setF] = useState<any>(() => ({
    contact: clean(c?.contact), telephone: clean(c?.telephone), email: clean(c?.email), adresse: clean(c?.adresse), secteur: clean(c?.secteur),
    seuilCredit: String(c?.seuilCredit || 0), echeanceJours: String(c?.echeanceJours || 30), rccm: c?.rccm || "", nif: c?.nif || "",
  }));
  if (!c) return null;
  const input = (k: string, label: string) => (
    <Field label={label}>
      <input type="text" className="field-input" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </Field>
  );
  return (
    <Modal
      title={`Modifier le profil — ${nom}`}
      sub={c.filiale}
      width={560}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" onClick={() => cpEditSubmit(nom, f, isDCEnergy)}>Enregistrer les modifications</button></>}
    >
      <Grid cols={2} style={{ marginTop: 14, marginBottom: 12 }}>{input("contact", "Contact principal")}{input("telephone", "Téléphone")}</Grid>
      <Grid cols={2} style={{ marginBottom: 12 }}>{input("email", "Email")}{input("adresse", "Adresse")}</Grid>
      <Grid cols={2} style={{ marginBottom: 12 }}>{input("secteur", "Secteur d'activité")}{input("seuilCredit", "Seuil de créance (GNF)")}</Grid>
      <Grid cols={2} style={{ marginBottom: 12 }}>{input("echeanceJours", "Échéance de paiement (jours)")}</Grid>
      {isDCEnergy ? <Grid cols={2} style={{ marginBottom: 12 }}>{input("rccm", "RCCM du client")}{input("nif", "NIF du client")}</Grid> : null}
    </Modal>
  );
}
export function openCpEditModal(nom: string) {
  if (!DATA.clients[nom]) return;
  openModal(<CpEditModal nom={nom} />);
}

export function cpEditSubmit(nom: string, form: any, withRccmNif = true) {
  const c = DATA.clients[nom];
  if (!c) return;
  const prev = { contact: c.contact, telephone: c.telephone, email: c.email, adresse: c.adresse, secteur: c.secteur, seuilCredit: c.seuilCredit, echeanceJours: c.echeanceJours, rccm: c.rccm, nif: c.nif };
  const v = (k: string) => String(form[k] ?? "");
  c.contact = v("contact").trim() || "—";
  c.telephone = v("telephone").trim() || "—";
  c.email = v("email").trim() || "—";
  c.adresse = v("adresse").trim() || "—";
  c.secteur = v("secteur").trim() || "—";
  c.seuilCredit = parseInt(v("seuilCredit").replace(/\D/g, ""), 10) || 0;
  c.echeanceJours = parseInt(v("echeanceJours").replace(/\D/g, ""), 10) || 30;
  const patch: any = { contact: c.contact, telephone: c.telephone, email: c.email, adresse: c.adresse, secteur: c.secteur, seuil_credit: c.seuilCredit, echeance_jours: c.echeanceJours };
  if (withRccmNif) {
    c.rccm = v("rccm").trim() || null; patch.rccm = c.rccm;
    c.nif = v("nif").trim() || null; patch.nif = c.nif;
  }
  closeModal();
  toast(`Profil « ${nom} » mis à jour.${clientEstIncomplet(c) ? " Profil toujours incomplet — coordonnées manquantes." : ""}`);
  render();
  dbUpdate("clients", nom, patch, "nom").then((ok) => {
    if (!ok) { Object.assign(c, prev); toast(`Échec — le profil « ${nom} » n'a pas été mis à jour, réessaie.`); render(); }
  });
}

export function supprimerClient(nom: string) {
  confirmerSuppression(`Supprimer le client « ${nom} » ?`, "Son historique de commandes et factures resterait sous ce nom mais ne serait plus rattaché à un profil actif.", () => {
    const removed = DATA.clients[nom];
    delete DATA.clients[nom];
    render();
    toast(`Client « ${nom} » supprimé.`);
    dbDelete("clients", nom, "nom").then((ok) => {
      if (!ok && removed) {
        DATA.clients[nom] = removed;
        toast(`Échec de la suppression du client « ${nom} » — rien n'a été supprimé, réessaie.`);
        render();
      }
    });
  });
}

/* ---- Paramètres par client : seuils, échéance, remise, plafond, gros compte ---- */
const PARAM_FIELDS: { key: ClientParamKey; label: string; unit: string; hint: string }[] = [
  { key: "seuilEngagement", label: "Seuil d'engagement", unit: "GNF", hint: "Une commande de ce client au-dessus de ce montant est signalée « engagement dépassé » : transmission obligatoire au Contrôle Interne avant les Opérations." },
  { key: "seuilCredit", label: "Seuil de créance", unit: "GNF", hint: "Encours maximum autorisé pour ce client (encours + commande ≤ seuil)." },
  { key: "plafondCommande", label: "Plafond par commande (employé commercial)", unit: "GNF", hint: "Au-dessus, le Directeur Commercial est notifié." },
  { key: "remiseMaxPct", label: "Remise maximale", unit: "%", hint: "Remise au-delà de laquelle seul le Directeur Commercial peut valider." },
  { key: "echeanceJours", label: "Échéance de paiement", unit: "jours", hint: "Délai de paiement appliqué à ce client." },
  { key: "prixVenteGnflitre", label: "Prix de vente", unit: "GNF/L", hint: "Prix de vente applicable à ce client pour les commandes carburant." },
  { key: "grosCompteLitres", label: "Gros compte (litres / mois)", unit: "L", hint: "Volume mensuel à partir duquel ce client est suivi comme gros compte." },
];

function ClientParamsModal({ nom }: { nom: string }) {
  const c = DATA.clients[nom];
  const editable = currentIsDirector();
  const eff = seuilsClient(nom);
  const [f, setF] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    PARAM_FIELDS.forEach((p) => {
      // An empty engagement threshold means no custom threshold applies.
      out[p.key] = eff.specifique[p.key] || p.key === "seuilCredit" || p.key === "echeanceJours" ? String(eff[p.key] ?? "") : "";
    });
    return out;
  });
  if (!c) return null;
  const defaut = (k: ClientParamKey): string => {
    const cfg = getAppConfig();
    const map: Partial<Record<ClientParamKey, number>> = {
      plafondCommande: Number(cfg.commercialPlafondCommande) || 0,
      remiseMaxPct: Number(cfg.commercialRemiseMaxPct) || 5, echeanceJours: Number(cfg.echeanceClientJours) || 30,
      grosCompteLitres: Number(cfg.grosClientSeuilLitres) || 0,
      prixVenteGnflitre: 0,
    };
    if (k === "seuilEngagement") return "non défini";
    if (k === "seuilCredit") return "à définir";
    return String(map[k] ?? "");
  };
  return (
    <Modal
      title={`Paramètres du compte — ${nom}`}
      sub={editable ? "Le seuil d'engagement n'a pas de défaut global. Les valeurs par défaut des autres paramètres sont indiquées sous chaque champ." : "Lecture seule — réservé au directeur / à la Direction Générale."}
      width={600}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>{editable ? "Annuler" : "Fermer"}</button>
        {editable ? <button className="btn gold" onClick={() => saveClientParams(nom, f)}>Enregistrer les paramètres</button> : null}
      </>}
    >
      <div style={{ display: "grid", gap: 12, marginTop: 14 }}>
        {PARAM_FIELDS.map((p) => (
          <Field key={p.key} label={`${p.label} (${p.unit})`}>
            {p.unit.includes("GNF")
              ? <MoneyInput className="field-input" disabled={!editable} placeholder={p.key === "seuilEngagement" ? "Aucun seuil personnalisé" : `Défaut global : ${defaut(p.key)}`} value={f[p.key]} onValueChange={(value) => setF({ ...f, [p.key]: value })} />
              : <input
                type="text" className="field-input" inputMode="numeric" disabled={!editable}
                placeholder={p.key === "seuilEngagement" ? "Aucun seuil personnalisé" : `Défaut global : ${defaut(p.key)}`}
                value={f[p.key]} onChange={(e) => setF({ ...f, [p.key]: e.target.value })}
              />}
            <div className="rowsub" style={{ marginTop: 4 }}>{p.hint}</div>
          </Field>
        ))}
      </div>
      {clientExtra(nom).modifiePar ? (
        <div className="rowsub" style={{ marginTop: 12 }}>Dernière modification : {clientExtra(nom).modifiePar} — {clientExtra(nom).modifieLe}</div>
      ) : null}
    </Modal>
  );
}

export function openClientParamsModal(nom: string) {
  if (!DATA.clients[nom]) return;
  openModal(<ClientParamsModal nom={nom} />);
}

function saveClientParams(nom: string, f: Record<string, string>) {
  const c = DATA.clients[nom];
  if (!c) return;
  const n = (k: string): number | null => {
    const raw = String(f[k] ?? "").replace(/[^\d.,]/g, "").replace(",", ".");
    if (raw === "") return null;
    const v = Number(raw);
    return Number.isFinite(v) ? v : null;
  };
  const credit = n("seuilCredit");
  const echeance = n("echeanceJours");
  const prev = { seuilCredit: c.seuilCredit, echeanceJours: c.echeanceJours };
  if (credit != null) c.seuilCredit = Math.round(credit);
  if (echeance != null) c.echeanceJours = Math.round(echeance) || 30;
  const extra = {
    seuilEngagement: n("seuilEngagement"), plafondCommande: n("plafondCommande"),
    remiseMaxPct: n("remiseMaxPct"), grosCompteLitres: n("grosCompteLitres"),
    prixVenteGnflitre: n("prixVenteGnflitre"),
    modifiePar: currentPerson(), modifieLe: `${DATA.today} ${DATA.heure}`,
  };
  const resume = PARAM_FIELDS.map((p) => {
    const v = p.key === "seuilCredit" ? c.seuilCredit : p.key === "echeanceJours" ? c.echeanceJours : (extra as any)[p.key];
    return `${p.label}: ${v == null ? (p.key === "seuilEngagement" ? "non défini" : "défaut global") : v}`;
  }).join(" · ");
  closeModal();
  render();
  Promise.all([
    saveClientExtra(nom, extra),
    dbUpdate("clients", nom, { seuil_credit: c.seuilCredit, echeance_jours: c.echeanceJours }, "nom"),
  ]).then(([okExtra, okBase]) => {
    if (!okBase) { Object.assign(c, prev); render(); toast(`Échec — les paramètres de « ${nom} » n'ont pas été enregistrés.`); return; }
    if (!okExtra) toast("⚠ Seuils d'engagement / remise non enregistrés en base — réessaie.");
    else toast(`Paramètres du compte « ${nom} » enregistrés.`);
    logValidation({ dossier: nom, action: "Paramètres client modifiés", motif: resume });
  });
}
