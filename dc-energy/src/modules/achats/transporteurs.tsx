import { useState, type ReactNode } from "react";
import { DATA, commit, useData } from "@/store/data";
import { currentPerson } from "@/store/session";
import { dbInsert, dbUpdate } from "@/lib/db";
import { Modal, closeModal, confirmerSuppression, openModal, toast } from "@/lib/ui";
import { PJ, uploadAttachment } from "@/lib/documents";
import { todayISOGuinee, uid } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { Tag, TONES } from "@/lib/statuts";
import { EmptyRow, Field, FileDrop, Grid, Panel, StatRow, TableWrap } from "@/components/kit";
import { supprimerDeCollectionAchats } from "./helpers";
import { DelaiCI, controleNePeutPasDecider, logValidation } from "@/modules/manuel/manuelViews";

export function quitusExpire(t: any): boolean {
  return !t?.quitusDateExpiration || t.quitusDateExpiration < todayISOGuinee();
}
export function transporteurBloque(t: any): boolean {
  return quitusExpire(t);
}
export function transporteurEstActif(t: any): boolean {
  return t?.statut === "actif" && !transporteurBloque(t);
}
export function joursDepuisExpiration(t: any): number | null {
  if (!t?.quitusDateExpiration) return null;
  const d1 = new Date(todayISOGuinee()), d2 = new Date(t.quitusDateExpiration);
  return Math.round((d1.getTime() - d2.getTime()) / 86400000);
}

export const DOMAINES_ACHATS = [
  "Fournitures de bureau", "Matériel informatique", "Maintenance & équipements", "Pièces détachées", "Services généraux",
  "Communication & marketing", "Prestations intellectuelles", "Transport & logistique", "BTP & construction", "Carburant & lubrifiants",
  "Assurance", "Sécurité & gardiennage", "Nettoyage & hygiène", "Restauration & catering", "Textile & habillement",
  "Imprimerie & papeterie", "Électricité & énergie", "Plomberie", "Télécommunications", "Formation & consulting",
  "Location de véhicules", "Douane & transit", "Banque & finance", "Juridique", "Autre",
];
export function domainesAchatsComplets(): string[] {
  return [...DOMAINES_ACHATS, ...(DATA.domainesAchatsPersonnalises || []).map((d: any) => d.nom)];
}

export function findFournisseurTransport(id: any) {
  return (DATA.fournisseursTransport || []).find((x: any) => x.id === id);
}

export function fournisseurStatutBadge(t: any): ReactNode {
  const m: Record<string, { l: string; tone: keyof typeof TONES }> = {
    attente_controle: { l: "En attente Contrôle Interne", tone: "gold" },
    attente_comptable: { l: "En attente Comptabilité", tone: "blue" },
    actif: { l: "Actif — enregistré", tone: "green" },
    rejete: { l: "Rejeté — à corriger", tone: "red" },
  };
  const x = m[t?.statut];
  if (!x) return <Tag bg="var(--gray-100)" color="var(--text-2)">{t?.statut}</Tag>;
  return <Tag {...TONES[x.tone]}>{x.l}</Tag>;
}

function nomTransporteur(t: any) {
  return `${t?.nom || ""}${t?.prenom ? " " + t.prenom : ""}`.trim();
}
function piecesList(t: any): any[] {
  return Array.isArray(t?.pieces) ? t.pieces : [];
}

function QuitusTag({ t, compact }: { t: any; compact?: boolean }) {
  if (transporteurBloque(t)) {
    const j = joursDepuisExpiration(t);
    return <Tag {...TONES.red}>{compact ? "Expiré — bloqué" : `Expiré (${j}j) — bloqué`}</Tag>;
  }
  return <Tag {...TONES.green}>Valide jusqu'au {t.quitusDateExpiration}</Tag>;
}

/* ---------------------------------------------------------------------- */
/* Achats : SONAP (auto) + transporteurs (onboarding) + autres services     */
/* ---------------------------------------------------------------------- */
export function ViewAchats_fournisseurs() {
  const data = useData();
  const transporteurs = data.fournisseursTransport || [];
  const autres = (data.fournisseursAutres || []).filter((f: any) => f.filiale === FILIALE);
  const s = data.fournisseurSonap || {};
  return (
    <>
      <Panel title="Fournisseur produit">
        <div className="rowsub" style={{ marginBottom: 10 }}>DC Energy n'a qu'un seul fournisseur de produit — son ajout est automatique, sans dossier de conformité.</div>
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", border: "1px solid var(--gray-100)", borderRadius: 10, background: "var(--gray-50)" }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: "var(--gold-light)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, color: "var(--gold-dark)" }}>S</div>
          <div style={{ flex: 1 }}>
            <div className="rowtitle">{s.nom}</div>
            <div className="rowsub">{s.type} · Ajouté automatiquement le {s.dateAjout}</div>
          </div>
          <Tag {...TONES.green}>Actif — sans dossier</Tag>
        </div>
      </Panel>

      <Panel
        title="Fournisseurs transport"
        actions={<button className="btn gold sm" onClick={() => openFournisseurTransportModal()}>+ Nouveau fournisseur transport</button>}
      >
        <div className="rowsub" style={{ marginBottom: 10 }}>Chaque transporteur doit être enregistré avec un dossier complet (contrat signé DG/DGA, pièces jointes, quitus fiscal), validé par le Contrôle Interne puis enregistré par la Comptabilité. Un quitus fiscal expiré bloque le transporteur : il ne peut plus être assigné ni payé.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Transporteur</th><th>RCCM / NIF</th><th>Contact</th><th>Quitus fiscal</th><th>Statut dossier</th><th></th></tr></thead>
            <tbody>
              {transporteurs.length === 0 ? <EmptyRow cols={6}>Aucun fournisseur transport enregistré.</EmptyRow> : null}
              {transporteurs.map((t: any) => (
                <tr key={t.id}>
                  <td><div className="rowtitle">{nomTransporteur(t)}</div><div className="rowsub">{t.banque} · {t.numeroCompte}</div></td>
                  <td className="rowsub">{t.rccm}<br />{t.nif}</td>
                  <td className="rowsub">{t.email}<br />{t.contact}</td>
                  <td><QuitusTag t={t} /></td>
                  <td>{fournisseurStatutBadge(t)}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button className="btn ghost sm" onClick={() => openFournisseurTransportModal(t.id)}>Modifier</button>{" "}
                    <button className="btn danger sm" onClick={() => supprimerFournisseurTransport(t.id)}>Supprimer</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel
        title="Fournisseurs — autres services & produits"
        actions={<button className="btn gold sm" onClick={() => openFournisseurAutreModal()}>+ Nouveau fournisseur</button>}
      >
        <div className="rowsub" style={{ marginBottom: 10 }}>Fournisseurs enregistrés par domaine d'activité (fournitures, matériel, maintenance...). Dès l'expression de besoin, le service demandeur choisit la catégorie du produit, ce qui déclenche la consultation automatique des fournisseurs de ce domaine. Les fournisseurs sous accord-cadre sont sollicités par rotation pour les achats de faible montant.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Fournisseur</th><th>Domaine d'activité</th><th>Contact</th><th>Accord-cadre</th><th>Dernière consultation</th><th></th></tr></thead>
            <tbody>
              {autres.length === 0 ? <EmptyRow cols={6}>Aucun fournisseur enregistré dans cette catégorie.</EmptyRow> : null}
              {autres.map((f: any) => (
                <tr key={f.id}>
                  <td className="rowtitle">{f.nom}</td>
                  <td><span className="tag tag-neutral">{f.domaine}</span></td>
                  <td className="rowsub">{f.contact}<br />{f.telephone}</td>
                  <td>{f.accordCadre ? <Tag {...TONES.green}>Sous accord-cadre</Tag> : <span className="tag tag-neutral">Hors accord-cadre</span>}</td>
                  <td className="rowsub">{f.derniereConsultation || "—"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button className="btn ghost sm" onClick={() => openFournisseurAutreModal(f.id)}>Modifier</button>{" "}
                    <button className="btn danger sm" onClick={() => supprimerFournisseurAutre(f.id)}>Supprimer</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

/* ---------------------------------------------------------------------- */
/* Autres services & produits                                              */
/* ---------------------------------------------------------------------- */
function FournisseurAutreModal({ id }: { id?: string }) {
  useData();
  const existing = id ? (DATA.fournisseursAutres || []).find((x: any) => x.id === id) : null;
  const [nom, setNom] = useState(existing?.nom || "");
  const [domaine, setDomaine] = useState(existing?.domaine || domainesAchatsComplets()[0] || "");
  const [contact, setContact] = useState(existing?.contact || "");
  const [telephone, setTelephone] = useState(existing?.telephone || "");
  const [email, setEmail] = useState(existing && existing.email !== "—" ? existing.email : "");
  const [accordCadre, setAccordCadre] = useState(!!existing?.accordCadre);
  return (
    <Modal
      title={existing ? `Modifier le fournisseur — ${existing.nom}` : "Nouveau fournisseur — autres services & produits"}
      width={560}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <button className="btn gold" onClick={() => fournisseurAutreSubmit({ id, nom, domaine, contact, telephone, email, accordCadre })}>
            {existing ? "Enregistrer les modifications" : "Enregistrer"}
          </button>
        </>
      }
    >
      <Field label="Nom du fournisseur">
        <input type="text" className="field-input" placeholder="Ex : Bureau Plus Conakry" value={nom} onChange={(e) => setNom(e.target.value)} />
      </Field>
      <Field label="Domaine d'activité">
        <select className="field-input" value={domaine} onChange={(e) => setDomaine(e.target.value)}>
          {domainesAchatsComplets().map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      </Field>
      <Field label="Contact">
        <input type="text" className="field-input" placeholder="Nom du contact" value={contact} onChange={(e) => setContact(e.target.value)} />
      </Field>
      <Grid cols={2} style={{ marginBottom: 4 }}>
        <Field label="Téléphone">
          <input type="text" className="field-input" placeholder="+224 ..." value={telephone} onChange={(e) => setTelephone(e.target.value)} />
        </Field>
        <Field label="Email">
          <input type="text" className="field-input" placeholder="contact@fournisseur.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
      </Grid>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, marginTop: 12, cursor: "pointer" }}>
        <input type="checkbox" style={{ width: 16, height: 16 }} checked={accordCadre} onChange={(e) => setAccordCadre(e.target.checked)} />
        Fournisseur sous accord-cadre (éligible à la rotation automatique pour les achats de faible montant)
      </label>
    </Modal>
  );
}

export function openFournisseurAutreModal(id?: string) {
  openModal(<FournisseurAutreModal id={id || undefined} />);
}

export function fournisseurAutreSubmit(form: any) {
  const nom = (form.nom || "").trim();
  const domaine = form.domaine;
  const contact = (form.contact || "").trim();
  const telephone = (form.telephone || "").trim();
  const email = (form.email || "").trim();
  const accordCadre = !!form.accordCadre;
  if (!nom || !contact || !telephone) { toast("Merci de compléter au moins le nom, le contact et le téléphone."); return; }
  if (form.id) {
    const f = (DATA.fournisseursAutres || []).find((x: any) => x.id === form.id);
    if (!f) { closeModal(); return; }
    const prev = { nom: f.nom, domaine: f.domaine, contact: f.contact, telephone: f.telephone, email: f.email, accordCadre: f.accordCadre };
    f.nom = nom; f.domaine = domaine; f.contact = contact; f.telephone = telephone; f.email = email || "—"; f.accordCadre = accordCadre;
    closeModal();
    toast(`${nom} mis à jour.`);
    commit();
    dbUpdate("fournisseurs_autres", f.id, { nom, domaine, contact, telephone, email: f.email, accord_cadre: accordCadre }, "id").then((ok) => {
      if (!ok) { Object.assign(f, prev); toast(`Échec — la mise à jour de « ${prev.nom} » n'a pas été enregistrée, réessaie.`); commit(); }
    });
    return;
  }
  const newF: any = {
    id: uid("frn"), nom, domaine, contact, telephone, email: email || "—", accordCadre, derniereConsultation: null,
    filiale: FILIALE, creePar: currentPerson(), dateCreation: DATA.today,
  };
  DATA.fournisseursAutres = DATA.fournisseursAutres || [];
  DATA.fournisseursAutres.push(newF);
  closeModal();
  toast(`${nom} enregistré — domaine : ${domaine}.`);
  commit();
  dbInsert("fournisseurs_autres", {
    nom, domaine, contact, telephone, email: newF.email, accord_cadre: accordCadre, filiale: FILIALE, cree_par: newF.creePar, date_creation: newF.dateCreation,
  }).then((inserted) => {
    if (inserted) { newF.id = inserted.id; commit(); }
    else {
      DATA.fournisseursAutres = (DATA.fournisseursAutres || []).filter((x: any) => x !== newF);
      toast(`Échec de l'enregistrement de ${nom} — réessaie de l'enregistrer.`);
      commit();
    }
  });
}

export function supprimerFournisseurTransport(id: any) {
  const t = findFournisseurTransport(id);
  if (!t) return;
  confirmerSuppression(`Supprimer le transporteur « ${nomTransporteur(t)} » ?`, "Les factures transport déjà émises pour ce fournisseur resteront dans l'historique.", () => {
    supprimerDeCollectionAchats("fournisseursTransport", id, { label: `Transporteur ${t.nom}`, dbTable: "fournisseurs_transport", dbRefField: "id", dbRefCol: "id" });
  });
}

export function supprimerFournisseurAutre(id: any) {
  const f = (DATA.fournisseursAutres || []).find((x: any) => x.id === id);
  if (!f) return;
  confirmerSuppression(`Supprimer le fournisseur « ${f.nom} » ?`, "", () => {
    supprimerDeCollectionAchats("fournisseursAutres", id, { label: `Fournisseur ${f.nom}`, dbTable: "fournisseurs_autres", dbRefField: "id", dbRefCol: "id" });
  });
}

/* ---------------------------------------------------------------------- */
/* Transporteur — dossier d'onboarding                                     */
/* ---------------------------------------------------------------------- */
function FournisseurTransportModal({ id }: { id?: string }) {
  useData();
  const existing = id ? findFournisseurTransport(id) : null;
  const [f, setF] = useState(() => ({
    nom: existing?.nom || "",
    prenom: existing?.prenom || "",
    rccm: existing?.rccm || "",
    nif: existing?.nif || "",
    banque: existing?.banque || "",
    numeroCompte: existing?.numeroCompte || "",
    email: existing?.email || "",
    contact: existing?.contact || "",
    quitusDateExpiration: existing?.quitusDateExpiration || "",
  }));
  const [contratFichier, setContrat] = useState(existing?.contratFichier || "");
  const [quitusFichier, setQuitus] = useState(existing?.quitusFichier || "");
  const [pieces, setPieces] = useState<any[]>(() => piecesList(existing).slice());
  const [errors, setErrors] = useState<Record<string, boolean>>({});
  const set = (k: string) => (e: any) => {
    const v = e.target.value;
    setF((prev) => ({ ...prev, [k]: v }));
    if (errors[k]) setErrors((prev) => { const n = { ...prev }; delete n[k]; return n; });
  };
  const star = (k: string) => (errors[k] ? <span style={{ color: "var(--red)" }}>*</span> : null);
  const inp = (k: string, placeholder: string) => (
    <input type="text" className="field-input" placeholder={placeholder} value={(f as any)[k] || ""} onChange={set(k)} style={errors[k] ? { borderColor: "var(--red)" } : undefined} />
  );
  const submit = () => {
    const err = ftrSubmit({
      id, ...f, contratFichier, quitusFichier, pieces, quitusDateExpiration: f.quitusDateExpiration,
    });
    if (err) setErrors(err);
  };
  const submitLabel = existing
    ? (existing.statut === "rejete" ? "Enregistrer et retransmettre" : "Enregistrer les modifications")
    : "Enregistrer & transmettre au Contrôle Interne";
  return (
    <Modal
      title={existing ? `Modifier le fournisseur transport — ${existing.nom}` : "Nouveau fournisseur transport"}
      sub={existing && existing.statut === "rejete"
        ? "Corrige le dossier puis enregistre : il sera retransmis au Contrôle Interne pour validation."
        : "Le dossier sera transmis au Contrôle Interne puis à la Comptabilité avant activation."}
      width={600}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" onClick={submit}>{submitLabel}</button></>}
    >
      <Grid cols={2} style={{ marginBottom: 4 }}>
        <Field label={<>Nom {star("nom")}</>} error={!!errors.nom}>{inp("nom", "Ex : Trans-Guinée Logistique")}</Field>
        <Field label="Prénom (si personne physique)">{inp("prenom", "Optionnel")}</Field>
        <Field label={<>Numéro RCCM {star("rccm")}</>} error={!!errors.rccm}>{inp("rccm", "RCCM/GC/...")}</Field>
        <Field label={<>Numéro NIF {star("nif")}</>} error={!!errors.nif}>{inp("nif", "NIF-...")}</Field>
        <Field label={<>Banque {star("banque")}</>} error={!!errors.banque}>{inp("banque", "Ex : BICIGUI")}</Field>
        <Field label={<>Numéro de compte bancaire {star("numeroCompte")}</>} error={!!errors.numeroCompte}>{inp("numeroCompte", "Ex : 010203040506")}</Field>
        <Field label={<>Email {star("email")}</>} error={!!errors.email}>{inp("email", "contact@transporteur.gn")}</Field>
        <Field label={<>Contact {star("contact")}</>} error={!!errors.contact}>{inp("contact", "+224 ...")}</Field>
      </Grid>

      <Field label={<>Contrat signé (DG ou DGA) {star("contrat")}</>} error={!!errors.contrat}>
        <FileDrop
          folder="fournisseurs-transport"
          value={contratFichier}
          label={contratFichier ? "Remplacer le contrat signé" : "Cliquer pour joindre le contrat signé"}
          onChange={(stored) => { setContrat(stored); if (errors.contrat) setErrors((p) => { const n = { ...p }; delete n.contrat; return n; }); }}
        />
      </Field>

      <Field label="Pièces jointes au contrat">
        {pieces.map((p: any, i: number) => (
          <div key={i} className="rowsub" style={{ margin: "2px 0" }}>📎 {p.nom} — <PJ value={p.fichier} /></div>
        ))}
        <FileDrop
          folder="fournisseurs-transport"
          label="Ajouter une pièce jointe"
          onChange={(stored) => setPieces((arr) => [...arr, { nom: `Pièce jointe ${arr.length + 1}`, fichier: stored }])}
        />
      </Field>

      <Field label={<>Quitus fiscal à jour {star("quitus")}</>} error={!!errors.quitus}>
        <FileDrop
          folder="fournisseurs-transport"
          value={quitusFichier}
          label={quitusFichier ? "Remplacer le quitus fiscal" : "Cliquer pour joindre le quitus fiscal"}
          onChange={(stored) => { setQuitus(stored); if (errors.quitus) setErrors((p) => { const n = { ...p }; delete n.quitus; return n; }); }}
        />
      </Field>
      <Field
        label={<>Date d'expiration du quitus {star("quitusDate")}</>}
        error={!!errors.quitusDate}
        hint="⚠ Passé cette date, le transporteur sera automatiquement bloqué — ni transport, ni paiement possible — jusqu'à mise à jour du quitus."
      >
        <input
          type="date"
          className="field-input"
          value={f.quitusDateExpiration || ""}
          onChange={set("quitusDateExpiration")}
          style={errors.quitusDate ? { borderColor: "var(--red)", maxWidth: 220 } : { maxWidth: 220 }}
        />
      </Field>
    </Modal>
  );
}

export function openFournisseurTransportModal(id?: string) {
  const existing = id ? findFournisseurTransport(id) : null;
  openModal(<FournisseurTransportModal id={existing ? id : undefined} />);
}

/** Kept for the original file-input path; FileDrop is preferred in the modal. */
export async function ftrFileChange(kind: string, input: HTMLInputElement | File | null, draft: any) {
  const file = input instanceof File ? input : input && input.files && input.files[0];
  if (!file || !draft) return draft;
  draft.uploading = kind;
  commit();
  const stored = await uploadAttachment(file, "fournisseurs-transport");
  if (kind === "contrat") draft.contratFichier = stored;
  else if (kind === "quitus") draft.quitusFichier = stored;
  else if (kind === "piece") draft.pieces = [...(draft.pieces || []), { nom: `Pièce jointe ${(draft.pieces || []).length + 1}`, fichier: stored }];
  draft.uploading = null;
  commit();
  return draft;
}

export function ftrSubmit(form: any): Record<string, boolean> | null {
  const nom = (form.nom || "").trim();
  const prenom = (form.prenom || "").trim();
  const rccm = (form.rccm || "").trim();
  const nif = (form.nif || "").trim();
  const banque = (form.banque || "").trim();
  const numeroCompte = (form.numeroCompte || "").trim();
  const email = (form.email || "").trim();
  const contact = (form.contact || "").trim();
  const quitusDate = form.quitusDateExpiration || "";
  const errors: Record<string, boolean> = {};
  if (!nom) errors.nom = true;
  if (!rccm) errors.rccm = true;
  if (!nif) errors.nif = true;
  if (!banque) errors.banque = true;
  if (!numeroCompte) errors.numeroCompte = true;
  if (!email) errors.email = true;
  if (!contact) errors.contact = true;
  if (!form.contratFichier) errors.contrat = true;
  if (!form.quitusFichier) errors.quitus = true;
  if (!quitusDate) errors.quitusDate = true;
  if (Object.keys(errors).length) return errors;

  if (form.id) {
    const t = findFournisseurTransport(form.id);
    if (!t) { closeModal(); return null; }
    const etaitRejete = t.statut === "rejete";
    const prev = {
      nom: t.nom, prenom: t.prenom, rccm: t.rccm, nif: t.nif, banque: t.banque, numeroCompte: t.numeroCompte,
      email: t.email, contact: t.contact, contratFichier: t.contratFichier, pieces: t.pieces,
      quitusFichier: t.quitusFichier, quitusDateExpiration: t.quitusDateExpiration, statut: t.statut, controleMotif: t.controleMotif,
    };
    t.nom = nom; t.prenom = prenom; t.rccm = rccm; t.nif = nif; t.banque = banque; t.numeroCompte = numeroCompte;
    t.email = email; t.contact = contact; t.contratFichier = form.contratFichier; t.pieces = form.pieces || [];
    t.quitusFichier = form.quitusFichier; t.quitusDateExpiration = quitusDate;
    if (etaitRejete) { t.statut = "attente_controle"; t.controleMotif = null; }
    closeModal();
    toast(etaitRejete ? `Dossier ${nom} corrigé — retransmis au Contrôle Interne.` : `Dossier ${nom} mis à jour.`);
    commit();
    dbUpdate("fournisseurs_transport", t.id, {
      nom: t.nom, prenom: t.prenom, rccm: t.rccm, nif: t.nif, banque: t.banque, numero_compte: t.numeroCompte,
      email: t.email, contact: t.contact, contrat_fichier: t.contratFichier, pieces: t.pieces,
      quitus_fichier: t.quitusFichier, quitus_date_expiration: t.quitusDateExpiration,
      statut: t.statut, controle_motif: t.controleMotif,
    }, "id").then((ok) => {
      if (!ok) { Object.assign(t, prev); toast(`Échec — la mise à jour du dossier ${t.nom} n'a pas été enregistrée, réessaie.`); commit(); }
    });
    return null;
  }

  const newT: any = {
    id: uid("ftr"), nom, prenom, rccm, nif, banque, numeroCompte, email, contact,
    contratFichier: form.contratFichier, pieces: form.pieces || [],
    quitusFichier: form.quitusFichier, quitusDateExpiration: quitusDate,
    statut: "attente_controle", creePar: currentPerson(), dateCreation: DATA.today,
    controleValidePar: null, controleValideLe: null, controleMotif: null, comptableEnregistrePar: null, comptableEnregistreLe: null,
  };
  DATA.fournisseursTransport = DATA.fournisseursTransport || [];
  DATA.fournisseursTransport.push(newT);
  closeModal();
  toast(`Dossier ${nom} enregistré — transmis au Contrôle Interne pour validation.`);
  commit();
  dbInsert("fournisseurs_transport", {
    nom, prenom, rccm, nif, banque, numero_compte: numeroCompte, email, contact,
    contrat_fichier: newT.contratFichier, pieces: newT.pieces, quitus_fichier: newT.quitusFichier, quitus_date_expiration: quitusDate,
    statut: "attente_controle", cree_par: newT.creePar, date_creation: newT.dateCreation,
  }).then((inserted) => {
    if (inserted) { newT.id = inserted.id; commit(); }
    else {
      DATA.fournisseursTransport = (DATA.fournisseursTransport || []).filter((x: any) => x !== newT);
      toast(`Échec de l'enregistrement du dossier ${nom} — réessaie de le soumettre.`);
      commit();
    }
  });
  return null;
}

/* ---------------------------------------------------------------------- */
/* Contrôle Interne : validation du dossier fournisseur transport          */
/* ---------------------------------------------------------------------- */
export function ViewControle_fournisseursAValider() {
  const data = useData();
  const list = (data.fournisseursTransport || []).filter((t: any) => t.statut === "attente_controle");
  const traites = (data.fournisseursTransport || []).filter((t: any) => t.statut !== "attente_controle");
  const s = (n: number) => (n > 1 ? "s" : "");
  return (
    <>
      <Panel title="Fournisseurs transport à valider" count={`${list.length} dossier${s(list.length)} en attente`}>
        <TableWrap>
          <table>
            <thead><tr><th>Transporteur</th><th>RCCM</th><th>Pièces</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={4}>Aucun dossier en attente.</EmptyRow> : null}
              {list.map((t: any) => {
                const n = 2 + piecesList(t).length;
                return (
                  <tr key={t.id}>
                    <td className="rowtitle">{nomTransporteur(t)}<DelaiCI depuis={t.dateCreation} delai="5j" /></td>
                    <td className="rowsub">{t.rccm}</td>
                    <td>{n} pièce{n > 1 ? "s" : ""}</td>
                    <td><button className="btn gold sm" onClick={() => openFournisseurVerifModal(t.id)}>Vérifier la liasse</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Historique" count={`${traites.length} dossier${s(traites.length)}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Transporteur</th><th>Date</th><th>Statut</th></tr></thead>
            <tbody>
              {traites.length === 0 ? <EmptyRow cols={3}>Aucun historique.</EmptyRow> : null}
              {traites.map((t: any) => (
                <tr key={t.id}>
                  <td className="rowtitle">{nomTransporteur(t)}</td>
                  <td className="rowsub">{t.dateCreation || "—"}</td>
                  <td>{fournisseurStatutBadge(t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

function FournisseurVerifModal({ id }: { id: any }) {
  useData();
  const t = findFournisseurTransport(id);
  const [verif, setVerif] = useState<Record<number, boolean>>({});
  const [rejectMode, setRejectMode] = useState(false);
  const [motif, setMotif] = useState("");
  if (!t) return null;
  const piecesAVerifier = [
    { nom: "Contrat signé (DG/DGA)", fichier: t.contratFichier },
    ...piecesList(t),
    { nom: "Quitus fiscal", fichier: t.quitusFichier },
  ];
  const toutesVerifiees = piecesAVerifier.every((_, i) => verif[i]);
  const expire = quitusExpire(t);
  return (
    <Modal
      title={`Liasse fournisseur — ${nomTransporteur(t)}`}
      sub={`RCCM ${t.rccm} · NIF ${t.nif}`}
      width={580}
      footer={
        !rejectMode ? (
          <>
            <button className="btn danger" onClick={() => setRejectMode(true)}>Rejeter</button>
            <button className="btn gold" disabled={!toutesVerifiees} onClick={() => fournisseurValiderControle(id)}>Transmettre à la Comptabilité</button>
          </>
        ) : (
          <>
            <button className="btn ghost" onClick={closeModal}>Annuler</button>
            <button className="btn danger" onClick={() => {
              const m = motif.trim();
              if (!m) { toast("Merci d'indiquer un motif."); return; }
              fournisseurRejeterControle(id, m);
            }}>Confirmer le rejet</button>
          </>
        )
      }
    >
      <div style={{ border: "1px solid var(--gray-100)", borderRadius: 8, padding: "10px 12px", marginBottom: 12, background: "var(--gray-50)" }}>
        <StatRow label="Banque" value={`${t.banque} — ${t.numeroCompte}`} />
        <StatRow label="Contact" value={`${t.email} · ${t.contact}`} />
        <div className="stat-row">
          <span>Quitus valable jusqu'au</span>
          <span className="v" style={{ color: expire ? "var(--red)" : "var(--green-dark)" }}>{t.quitusDateExpiration}</span>
        </div>
      </div>
      <div className="rowsub" style={{ fontWeight: 700, marginBottom: 6 }}>Pièces jointes — à vérifier une par une</div>
      {piecesAVerifier.map((p: any, i: number) => {
        const ok = !!verif[i];
        return (
          <label
            key={`${i}-${p.nom}`}
            style={{
              display: "flex", alignItems: "center", gap: 9, padding: "8px 10px",
              border: `1px solid ${ok ? "var(--green)" : "var(--gray-200)"}`,
              borderRadius: 8, marginBottom: 6, cursor: "pointer", background: ok ? "var(--green-bg)" : "#fff",
            }}
          >
            <input type="checkbox" checked={ok} onChange={(e) => setVerif((prev) => ({ ...prev, [i]: e.target.checked }))} style={{ width: 16, height: 16 }} />
            <span style={{ flex: 1, fontSize: 12.5 }}>📎 {p.nom} — <span className="rowsub"><PJ value={p.fichier} /></span></span>
          </label>
        );
      })}
      {!rejectMode && !toutesVerifiees ? <div className="rowsub" style={{ marginTop: 6 }}>Cochez toutes les pièces avant de transmettre.</div> : null}
      {rejectMode ? (
        <>
          <label className="field-label" style={{ fontSize: 12, color: "var(--text-2)", fontWeight: 600 }}>Motif du rejet (retour aux Achats)</label>
          <textarea className="field-input" rows={3} placeholder="Précisez le motif..." value={motif} onChange={(e) => setMotif(e.target.value)} />
        </>
      ) : null}
    </Modal>
  );
}

export function openFournisseurVerifModal(id: any) {
  if (!findFournisseurTransport(id)) return;
  openModal(<FournisseurVerifModal id={id} />);
}

export function fournisseurValiderControle(id: any) {
  const t = findFournisseurTransport(id);
  if (!t) return;
  if (controleNePeutPasDecider(t.nom, t.creePar)) return;
  logValidation({ dossier: t.nom, action: "Transporteur validé — transmis à la Comptabilité" });
  const prev = { statut: t.statut, controleValidePar: t.controleValidePar, controleValideLe: t.controleValideLe };
  t.statut = "attente_comptable";
  t.controleValidePar = currentPerson();
  t.controleValideLe = DATA.today;
  closeModal();
  toast(`Dossier ${t.nom} validé — transmis à la Comptabilité pour enregistrement.`);
  commit();
  dbUpdate("fournisseurs_transport", t.id, { statut: t.statut, controle_valide_par: t.controleValidePar, controle_valide_le: t.controleValideLe }, "id").then((ok) => {
    if (!ok) { Object.assign(t, prev); toast(`Échec — la validation du dossier ${t.nom} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

export function fournisseurRejeterControle(id: any, motif: string) {
  const t = findFournisseurTransport(id);
  if (!t) return;
  if (!String(motif || "").trim()) { toast("Le rejet exige un motif."); return; }
  if (controleNePeutPasDecider(t.nom, t.creePar)) return;
  logValidation({ dossier: t.nom, action: "Transporteur rejeté", motif });
  const prev = { statut: t.statut, controleMotif: t.controleMotif };
  t.statut = "rejete";
  t.controleMotif = motif;
  closeModal();
  toast(`Dossier ${t.nom} rejeté — retour à la Direction des Achats.`);
  commit();
  dbUpdate("fournisseurs_transport", t.id, { statut: t.statut, controle_motif: motif }, "id").then((ok) => {
    if (!ok) { Object.assign(t, prev); toast(`Échec — le rejet du dossier ${t.nom} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

/* ---------------------------------------------------------------------- */
/* Comptabilité : enregistrement final du fournisseur transport            */
/* ---------------------------------------------------------------------- */
export function ViewComptable_fournisseursAEnregistrer() {
  const data = useData();
  const list = (data.fournisseursTransport || []).filter((t: any) => t.statut === "attente_comptable");
  const actifs = (data.fournisseursTransport || []).filter((t: any) => t.statut === "actif");
  const s = (n: number) => (n > 1 ? "s" : "");
  return (
    <>
      <Panel title="Fournisseurs transport à enregistrer" count={`${list.length} dossier${s(list.length)} validé${s(list.length)} par le Contrôle Interne`}>
        <TableWrap>
          <table>
            <thead><tr><th>Transporteur</th><th>Banque</th><th>Validé par</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={4}>Aucun dossier en attente d'enregistrement.</EmptyRow> : null}
              {list.map((t: any) => (
                <tr key={t.id}>
                  <td className="rowtitle">{nomTransporteur(t)}</td>
                  <td className="rowsub">{t.banque} — {t.numeroCompte}</td>
                  <td className="rowsub">{t.controleValidePar} — {t.controleValideLe}</td>
                  <td><button className="btn gold sm" onClick={() => fournisseurEnregistrerComptable(t.id)}>Enregistrer</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Fournisseurs actifs" count={`${actifs.length} transporteur${s(actifs.length)}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Transporteur</th><th>Quitus fiscal</th></tr></thead>
            <tbody>
              {actifs.length === 0 ? <EmptyRow cols={2}>Aucun fournisseur actif.</EmptyRow> : null}
              {actifs.map((t: any) => (
                <tr key={t.id}>
                  <td className="rowtitle">{nomTransporteur(t)}</td>
                  <td><QuitusTag t={t} compact /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

export function fournisseurEnregistrerComptable(id: any) {
  const t = findFournisseurTransport(id);
  if (!t) return;
  const prev = { statut: t.statut, comptableEnregistrePar: t.comptableEnregistrePar, comptableEnregistreLe: t.comptableEnregistreLe };
  t.statut = "actif";
  t.comptableEnregistrePar = currentPerson();
  t.comptableEnregistreLe = DATA.today;
  toast(`${t.nom} enregistré et activé.`);
  commit();
  dbUpdate("fournisseurs_transport", t.id, { statut: "actif", comptable_enregistre_par: t.comptableEnregistrePar, comptable_enregistre_le: t.comptableEnregistreLe }, "id").then((ok) => {
    if (!ok) { Object.assign(t, prev); toast(`Échec — l'enregistrement de ${t.nom} n'a pas été enregistré, réessaie.`); commit(); }
  });
}
