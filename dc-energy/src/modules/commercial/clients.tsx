import { useState } from "react";
import { Plus, RefreshCw, X } from "lucide-react";
import { getAppConfig } from "@/store/appConfig";
import { DATA, render, useData, currentFiliale } from "@/store/data";
import { dbInsert, dbUpdate, dbDelete } from "@/lib/db";
import { toast, openModal, closeModal, Modal, confirmerSuppression, openErrorBanner } from "@/lib/ui";
import { fmtGNF } from "@/lib/format";
import { Panel, EmptyRow, Field, Grid, TableWrap } from "@/components/kit";
import { recalculerEncoursClients } from "@/modules/comptable";

function emptyCpDraft(): any {
  return {
    nom: "", categorie: "", secteur: "", contact: "", telephone: "", email: "", adresse: "", filiale: currentFiliale() || "",
    seuilCredit: "", echeanceJours: String(getAppConfig().echeanceClientJours || 30), rccm: "", nif: "", errors: {},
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
        <Field label={<>Seuil de créance (GNF) {star("seuilCredit")}</>} error={!!err.seuilCredit}>{input("seuilCredit", "0", { numeric: true })}</Field>
      </Grid>
      <Grid cols={2} style={{ marginBottom: 14 }}>
        <Field label="Échéance de paiement (jours)">{input("echeanceJours", "Ex : 30", { numeric: true })}</Field>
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
            <thead><tr><th>Client</th><th>Contact</th><th>Activité</th><th>Seuil de créance</th><th>Échéance</th><th>Encours</th><th></th></tr></thead>
            <tbody>
              {entries.length === 0 ? <EmptyRow cols={7}>Aucun profil client pour cette activité.</EmptyRow> : null}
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
                    <td>{c.echeanceJours || 30} jours</td>
                    <td>
                      <div className="amount" style={{ marginBottom: 4 }}>{fmtGNF(c.encours)}</div>
                      <div className="seuilbar" style={{ margin: 0, width: 110 }}>
                        <div className="fill" style={{ width: `${pct}%`, background: pct >= 90 ? "var(--red)" : "var(--green)" }} />
                      </div>
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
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
