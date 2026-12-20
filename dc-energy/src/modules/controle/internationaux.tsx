/* Achats internationaux, DC Energy: Achats saisit, le Contrôle Interne vise, Projets & Marchés valide les recherches de prix. */
import { useState } from "react";
import { DATA, commit, persistAchatsIntl, useData } from "@/store/data";
import { canPerformAs, currentPerson, currentRole } from "@/store/session";
import { dbInsert, nextRefFrais } from "@/lib/db";
import { closeModal, Modal, openModal, promptDialog, toast } from "@/lib/ui";
import { ACCEPT_DOCUMENTS, PJ, uploadAttachment } from "@/lib/documents";
import { fmtGNF, todayISOGuinee, uid } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { statutLabel } from "@/lib/statuts";
import { EmptyRow, MoneyInput, Panel, TableWrap } from "@/components/kit";
import { archiverSuppression, controleNePeutPasDecider, logValidation } from "@/modules/manuel/manuelViews";

type Intl = {
  fournisseurs: any[];
  recherches: any[];
  commandes: any[];
  basePrix: any[];
  suppressions: any[];
};

const ETAPES = [
  { key: "commandee", label: "Commandée" },
  { key: "expediee", label: "Expédiée" },
  { key: "dedouanee", label: "Dédouanée" },
  { key: "receptionnee", label: "Réceptionnée sur chantier" },
];

function intl(): Intl {
  const d: any = DATA;
  d.achatsIntl = d.achatsIntl || {};
  for (const k of ["fournisseurs", "recherches", "commandes", "basePrix", "suppressions"]) d.achatsIntl[k] = d.achatsIntl[k] || [];
  return d.achatsIntl;
}

async function save(): Promise<boolean> {
  commit();
  const ok = await persistAchatsIntl();
  if (!ok) toast("⚠ Échec d'enregistrement — réessaie.");
  return ok;
}

const isAdmin = () => currentRole()?.key === "administrateur";
const isControle = () => canPerformAs("controle") || isAdmin();
const isAchats = () => canPerformAs("achats") || isAdmin();
const isPM = () => canPerformAs("projets_marches") || isAdmin();

function num(v: string) {
  return parseFloat(String(v).replace(/\s/g, "").replace(",", ".")) || 0;
}

function enGNF(montant: number, taux: number) {
  return Math.round((Number(montant) || 0) * (Number(taux) || 0));
}

function Statut({ s }: { s: string }) {
  const map: Record<string, [string, string]> = {
    attente_controle: ["En attente Contrôle Interne", "tag-transport"],
    attente_dpm: ["En attente Projets & Marchés", "tag-transport"],
    valide: ["Visé", "tag-marchandises"],
    validee: ["Validée", "tag-marchandises"],
    refuse: ["Refusé", "tag-neutral"],
    refusee: ["Refusée", "tag-neutral"],
    bloquee: ["Bloquée", "tag-neutral"],
  };
  const [label, cls] = map[s] || [s, "tag-neutral"];
  return <span className={`tag ${cls}`}>{label}</span>;
}

async function motifRefus(ref: string) {
  const motif = await promptDialog({ title: `Refuser — ${ref}`, label: "Motif (visible par le service émetteur) :", multiline: true, confirmLabel: "Refuser", danger: true });
  if (motif === null) return null;
  if (!String(motif).trim()) { toast("Le refus exige un motif."); return null; }
  return String(motif).trim();
}

/* ---------------- Fournisseurs internationaux ---------------- */

function FournisseurModal({ id }: { id?: string }) {
  const existing = id ? intl().fournisseurs.find((f) => f.id === id) : null;
  const [f, setF] = useState<any>(existing ? { ...existing } : { nom: "", pays: "", devise: "USD", banque: "", compte: "", contact: "" });
  const submit = () => {
    if (!f.nom.trim() || !f.pays.trim() || !f.banque.trim() || !f.compte.trim()) { toast("Nom, pays, banque et compte sont obligatoires."); return; }
    const store = intl();
    if (existing) {
      const bancaireChange = existing.banque !== f.banque || existing.compte !== f.compte;
      const avant = { banque: existing.banque, compte: existing.compte };
      Object.assign(existing, f);
      if (bancaireChange) {
        existing.statut = "attente_controle";
        existing.changementBancaire = { avant, signaleLe: todayISOGuinee(), par: currentPerson() };
        toast("Coordonnées bancaires modifiées : le fournisseur retourne au Contrôle Interne.");
      }
    } else {
      store.fournisseurs.unshift({ ...f, id: uid("fi"), statut: "attente_controle", creePar: currentPerson(), creeLe: todayISOGuinee() });
      toast("Fournisseur transmis au Contrôle Interne.");
    }
    closeModal();
    save();
  };
  const field = (k: string, label: string) => (
    <div className="field" style={{ marginTop: 8 }}>
      <label className="field-label">{label}</label>
      <input className="field-input" value={f[k] || ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </div>
  );
  return (
    <Modal title={existing ? `Modifier — ${existing.nom}` : "Nouveau fournisseur international"} width={520}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" onClick={submit}>Enregistrer</button></>}>
      {field("nom", "Raison sociale")}
      {field("pays", "Pays")}
      {field("devise", "Devise")}
      {field("banque", "Banque")}
      {field("compte", "N° de compte / IBAN")}
      {field("contact", "Contact")}
    </Modal>
  );
}

export function ViewIntlFournisseurs() {
  useData();
  const list = intl().fournisseurs;
  const viser = async (f: any) => {
    if (controleNePeutPasDecider(f.nom, f.creePar)) return;
    const prev = { statut: f.statut, visePar: f.visePar, viseLe: f.viseLe, changementBancaire: f.changementBancaire ? { ...f.changementBancaire } : null };
    f.statut = "valide"; f.visePar = currentPerson(); f.viseLe = todayISOGuinee();
    if (f.changementBancaire) f.changementBancaire.confirmePar = currentPerson();
    if (!(await save())) {
      Object.assign(f, prev);
      commit();
      return;
    }
    logValidation({ dossier: f.nom, action: f.changementBancaire ? "Changement bancaire confirmé" : "Fournisseur international visé" });
    toast(`${f.nom} visé.`);
  };
  const refuser = async (f: any) => {
    const motif = await motifRefus(f.nom);
    if (!motif) return;
    const prev = { statut: f.statut, motif: f.motif };
    f.statut = "refuse"; f.motif = motif;
    if (!(await save())) {
      Object.assign(f, prev);
      commit();
      return;
    }
    logValidation({ dossier: f.nom, action: "Fournisseur international refusé", motif });
    toast(`${f.nom} refusé.`);
  };
  return (
    <Panel title="Fournisseurs internationaux" count={`${list.length}`}
      sub="Un fournisseur n'est utilisable qu'après le visa du Contrôle Interne. Un changement de coordonnées bancaires le renvoie au Contrôle Interne.">
      {isAchats() && <button className="btn gold sm" style={{ marginBottom: 10 }} onClick={() => openModal(<FournisseurModal />)}>Nouveau fournisseur</button>}
      <TableWrap>
        <table>
          <thead><tr><th>Fournisseur</th><th>Pays</th><th>Banque / compte</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={5}>Aucun fournisseur international.</EmptyRow> : null}
            {list.map((f) => (
              <tr key={f.id}>
                <td>
                  <div className="rowtitle">{f.nom}</div>
                  <div className="rowsub">{f.contact || "—"} · {f.devise}</div>
                  {f.changementBancaire && f.statut === "attente_controle" ? (
                    <div className="lateflag">Coordonnées bancaires modifiées — confirmer auprès du fournisseur par un autre canal</div>
                  ) : null}
                  {f.motif && f.statut === "refuse" ? <div className="rowsub">Motif : {f.motif}</div> : null}
                </td>
                <td>{f.pays}</td>
                <td className="rowsub">{f.banque} · {f.compte}</td>
                <td><Statut s={f.statut} /></td>
                <td>
                  {isControle() && f.statut === "attente_controle" ? (
                    <><button className="btn gold sm" onClick={() => void viser(f)}>Viser</button>{" "}<button className="btn danger sm" onClick={() => void refuser(f)}>Refuser</button></>
                  ) : null}
                  {isAchats() ? <button className="btn ghost sm" onClick={() => openModal(<FournisseurModal id={f.id} />)}>Modifier</button> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/* ---------------- Recherches de prix ---------------- */

function RechercheModal() {
  const fournisseurs = intl().fournisseurs.filter((f) => f.statut === "valide");
  const [objet, setObjet] = useState("");
  const [article, setArticle] = useState("");
  const [devise, setDevise] = useState("USD");
  const [incoterm, setIncoterm] = useState("FOB");
  const [taux, setTaux] = useState("");
  const [offres, setOffres] = useState<any[]>([{ fournisseur: "", montant: "", devise: "USD", incoterm: "FOB" }]);
  const [retenue, setRetenue] = useState(0);
  const submit = async () => {
    const ok = offres.filter((o) => o.fournisseur && num(o.montant) > 0);
    if (!objet.trim() || !article.trim() || num(taux) <= 0 || ok.length === 0) { toast("Objet, article, taux de change et au moins une offre complète sont obligatoires."); return; }
    const ref = `RP-${new Date().getFullYear()}-${String(intl().recherches.length + 1).padStart(4, "0")}`;
    intl().recherches.unshift({
      id: uid("rp"), ref, objet, article, devise, incoterm, tauxChange: num(taux),
      offres: ok.map((o) => ({ ...o, montant: num(o.montant) })), offreRetenue: Math.min(retenue, ok.length - 1),
      statut: "attente_controle", creePar: currentPerson(), creeLe: todayISOGuinee(),
    });
    closeModal();
    toast(`${ref} transmise au Contrôle Interne.`);
    save();
  };
  return (
    <Modal title="Nouvelle recherche de prix" width={640}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" onClick={() => void submit()}>Transmettre</button></>}>
      <div className="r-grid">
        <input className="field-input" placeholder="Objet" value={objet} onChange={(e) => setObjet(e.target.value)} />
        <input className="field-input" placeholder="Article (pour la base de prix)" value={article} onChange={(e) => setArticle(e.target.value)} />
        <input className="field-input" placeholder="Devise" value={devise} onChange={(e) => setDevise(e.target.value)} />
        <input className="field-input" placeholder="Incoterm" value={incoterm} onChange={(e) => setIncoterm(e.target.value)} />
        <MoneyInput className="field-input" inputMode="decimal" placeholder="Taux de change (GNF pour 1 unité)" value={taux} onValueChange={setTaux} />
      </div>
      <div className="rowsub" style={{ margin: "12px 0 6px", fontWeight: 700 }}>Offres reçues</div>
      {fournisseurs.length === 0 ? <div className="rowsub" style={{ color: "var(--red-dark)" }}>Aucun fournisseur international visé par le Contrôle Interne.</div> : null}
      {offres.map((o, i) => (
        <div className="row" key={i} style={{ gap: 8, marginBottom: 6, alignItems: "center" }}>
          <input type="radio" checked={retenue === i} onChange={() => setRetenue(i)} title="Offre retenue" />
          <select className="field-input" value={o.fournisseur} onChange={(e) => setOffres(offres.map((x, j) => (j === i ? { ...x, fournisseur: e.target.value } : x)))}>
            <option value="">Fournisseur</option>
            {fournisseurs.map((f) => <option key={f.id} value={f.nom}>{f.nom}</option>)}
          </select>
          <MoneyInput className="field-input" inputMode="decimal" placeholder="Montant" value={o.montant} onValueChange={(montant) => setOffres(offres.map((x, j) => (j === i ? { ...x, montant } : x)))} />
          <input className="field-input" style={{ maxWidth: 80 }} value={o.devise} onChange={(e) => setOffres(offres.map((x, j) => (j === i ? { ...x, devise: e.target.value } : x)))} />
          <input className="field-input" style={{ maxWidth: 80 }} value={o.incoterm} onChange={(e) => setOffres(offres.map((x, j) => (j === i ? { ...x, incoterm: e.target.value } : x)))} />
        </div>
      ))}
      <button className="btn ghost sm" onClick={() => setOffres([...offres, { fournisseur: "", montant: "", devise, incoterm }])}>Ajouter une offre</button>
    </Modal>
  );
}

function comparable(r: any) {
  const devises = new Set(r.offres.map((o: any) => o.devise));
  const incoterms = new Set(r.offres.map((o: any) => o.incoterm));
  return devises.size === 1 && incoterms.size === 1;
}

export function ViewIntlPrix() {
  useData();
  const list = intl().recherches;
  const viser = async (r: any) => {
    if (controleNePeutPasDecider(r.ref, r.creePar)) return;
    if (r.offres.length < 2) { toast("Une seule offre : mise en concurrence insuffisante. Refusez ou demandez d'autres offres."); return; }
    if (!comparable(r)) { toast("Les offres ne sont pas comparables (devise ou incoterm différents). Refusez avec ce motif."); return; }
    const prev = { statut: r.statut, visePar: r.visePar, viseLe: r.viseLe };
    r.statut = "attente_dpm"; r.visePar = currentPerson(); r.viseLe = todayISOGuinee();
    if (!(await save())) { Object.assign(r, prev); commit(); return; }
    logValidation({ dossier: r.ref, action: "Recherche de prix visée — transmise à Projets & Marchés", montant: enGNF(r.offres[r.offreRetenue]?.montant, r.tauxChange) });
    toast(`${r.ref} visée — transmise à Projets & Marchés.`);
  };
  const valider = async (r: any) => {
    const o = r.offres[r.offreRetenue];
    const prev = { statut: r.statut, validePar: r.validePar, valideLe: r.valideLe };
    const bpLen = intl().basePrix.length;
    r.statut = "validee"; r.validePar = currentPerson(); r.valideLe = todayISOGuinee();
    intl().basePrix.unshift({ id: uid("bp"), article: r.article, fournisseur: o.fournisseur, prix: o.montant, devise: o.devise, incoterm: o.incoterm, source: r.ref, date: todayISOGuinee() });
    if (!(await save())) {
      Object.assign(r, prev);
      intl().basePrix.splice(0, intl().basePrix.length - bpLen);
      commit();
      return;
    }
    logValidation({ dossier: r.ref, action: "Recherche de prix validée", montant: enGNF(o.montant, r.tauxChange) });
    toast(`${r.ref} validée.`);
  };
  const refuser = async (r: any) => {
    const motif = await motifRefus(r.ref);
    if (!motif) return;
    const prev = { statut: r.statut, motif: r.motif };
    r.statut = "refusee"; r.motif = motif;
    if (!(await save())) { Object.assign(r, prev); commit(); return; }
    logValidation({ dossier: r.ref, action: "Recherche de prix refusée", motif });
    toast(`${r.ref} refusée.`);
  };
  return (
    <Panel title="Recherches de prix" count={`${list.length}`} sub="Acheteur → Contrôle Interne → Projets & Marchés. Le Contrôle Interne vérifie le nombre d'offres, leur comparabilité et le taux de change.">
      {isAchats() && <button className="btn gold sm" style={{ marginBottom: 10 }} onClick={() => openModal(<RechercheModal />)}>Nouvelle recherche de prix</button>}
      <TableWrap>
        <table>
          <thead><tr><th>Réf.</th><th>Objet</th><th>Offres</th><th>Retenue</th><th>Taux</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={7}>Aucune recherche de prix.</EmptyRow> : null}
            {list.map((r) => {
              const o = r.offres[r.offreRetenue] || {};
              return (
                <tr key={r.id}>
                  <td className="ref">{r.ref}</td>
                  <td><div className="rowtitle">{r.objet}</div><div className="rowsub">{r.article} · {r.creePar}</div>{r.motif ? <div className="rowsub">Motif : {r.motif}</div> : null}</td>
                  <td>
                    {r.offres.map((x: any, i: number) => <div key={i} className="rowsub">{x.fournisseur} · {x.montant.toLocaleString("fr-FR")} {x.devise} {x.incoterm}</div>)}
                    {!comparable(r) ? <div className="lateflag">Offres non comparables</div> : null}
                    {r.offres.length < 2 ? <div className="lateflag">Une seule offre</div> : null}
                  </td>
                  <td>{o.fournisseur}<div className="rowsub">{fmtGNF(enGNF(o.montant, r.tauxChange))}</div></td>
                  <td>{r.tauxChange}</td>
                  <td><Statut s={r.statut} /></td>
                  <td>
                    {isControle() && r.statut === "attente_controle" ? <><button className="btn gold sm" onClick={() => void viser(r)}>Viser</button>{" "}<button className="btn danger sm" onClick={() => void refuser(r)}>Refuser</button></> : null}
                    {isPM() && r.statut === "attente_dpm" ? <><button className="btn gold sm validate-action" onClick={() => void valider(r)}>Valider</button>{" "}<button className="btn danger sm" onClick={() => void refuser(r)}>Refuser</button></> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/* ---------------- Commandes & expéditions ---------------- */

function CommandeModal() {
  const recherches = intl().recherches.filter((r) => r.statut === "validee" && !intl().commandes.some((c) => c.rechercheRef === r.ref));
  const [ref, setRef] = useState(recherches[0]?.ref || "");
  const submit = () => {
    const r = intl().recherches.find((x) => x.ref === ref);
    if (!r) { toast("Choisissez une recherche de prix validée."); return; }
    const o = r.offres[r.offreRetenue];
    const cRef = `CMD-INT-${new Date().getFullYear()}-${String(intl().commandes.length + 1).padStart(4, "0")}`;
    intl().commandes.unshift({
      id: uid("ci"), ref: cRef, rechercheRef: r.ref, objet: r.objet, fournisseur: o.fournisseur,
      montant: o.montant, devise: o.devise, tauxChange: r.tauxChange, etape: "commandee", factures: [],
      creePar: currentPerson(), creeLe: todayISOGuinee(),
    });
    closeModal();
    toast(`${cRef} enregistrée.`);
    save();
  };
  return (
    <Modal title="Nouvelle commande internationale" width={480}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" onClick={submit}>Enregistrer</button></>}>
      {recherches.length === 0 ? <div className="rowsub">Aucune recherche de prix validée sans commande.</div> : (
        <select className="field-input" value={ref} onChange={(e) => setRef(e.target.value)}>
          {recherches.map((r) => <option key={r.id} value={r.ref}>{r.ref} · {r.objet}</option>)}
        </select>
      )}
    </Modal>
  );
}

function FactureModal({ commandeId }: { commandeId: string }) {
  const c = intl().commandes.find((x) => x.id === commandeId);
  const [numero, setNumero] = useState("");
  const [montant, setMontant] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  if (!c) return null;
  const submit = async () => {
    if (!numero.trim() || num(montant) <= 0 || !file) { toast("N° de facture, montant et fichier sont obligatoires."); return; }
    setBusy(true);
    const fichier = await uploadAttachment(file, "achats_internationaux");
    const montantDevise = num(montant);
    const montantGNF = enGNF(montantDevise, c.tauxChange);
    const montantBC = enGNF(c.montant, c.tauxChange);
    const ref = await nextRefFrais("autorisations_paiement", "FAI-2026-", DATA.paiements);
    const pieces = [{ nom: `Facture ${numero}`, fichier }];
    const ecart = Math.max(0, montantGNF - montantBC);
    const row = await dbInsert("autorisations_paiement", {
      ref, dossier_ref: c.ref, fournisseur: c.fournisseur, filiale: FILIALE, categorie: "marchandises",
      montant: montantGNF, montant_bc: montantBC, statut: "attente_controle_interne", jours: 0, ecart,
      motif: `Facture ${numero} · ${montantDevise} ${c.devise} au taux ${c.tauxChange}`, pieces_jointes: pieces,
      numero_facture: numero, emis_par: currentPerson(),
    });
    setBusy(false);
    if (!row) { toast("La facture n'a pas pu être transmise. Réessayez."); return; }
    DATA.paiements.push({
      id: row.id, ref, dossierRef: c.ref, fournisseur: c.fournisseur, filiale: FILIALE, categorie: "marchandises",
      montant: montantGNF, montantBC, statut: "attente_controle_interne", jours: 0, ecart, piecesJointes: pieces,
      numeroFacture: numero, emisPar: currentPerson(), motif: row.motif,
    });
    c.factures.push({ numero, montant: montantDevise, fichier, apRef: ref, recueLe: todayISOGuinee() });
    closeModal();
    toast(ecart ? `${ref} transmise au Contrôle Interne avec une alerte d'écart.` : `${ref} transmise au Contrôle Interne.`);
    save();
  };
  return (
    <Modal title={`Facture reçue — ${c.ref}`} sub={`${c.fournisseur} · commande ${c.montant.toLocaleString("fr-FR")} ${c.devise}`} width={480}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" disabled={busy} onClick={() => void submit()}>Transmettre</button></>}>
      <input className="field-input" placeholder="N° de facture" value={numero} onChange={(e) => setNumero(e.target.value)} style={{ marginBottom: 8 }} />
      <MoneyInput className="field-input" inputMode="decimal" placeholder={`Montant (${c.devise})`} value={montant} onValueChange={setMontant} style={{ marginBottom: 8 }} />
      <input type="file" accept={ACCEPT_DOCUMENTS} onChange={(e) => setFile(e.target.files?.[0] || null)} />
    </Modal>
  );
}

export function ViewIntlCommandes() {
  useData();
  const list = intl().commandes;
  const avancer = (c: any) => {
    const i = ETAPES.findIndex((e) => e.key === c.etape);
    if (i < 0 || i >= ETAPES.length - 1) return;
    c.etape = ETAPES[i + 1].key;
    c.historique = [...(c.historique || []), { etape: c.etape, le: todayISOGuinee(), par: currentPerson() }];
    save();
  };
  const bloquer = async (c: any) => {
    const motif = await motifRefus(c.ref);
    if (!motif) return;
    c.bloquee = true; c.motifBlocage = motif;
    logValidation({ dossier: c.ref, action: "Commande internationale bloquée", motif });
    save();
  };
  return (
    <Panel title="Commandes & expéditions" count={`${list.length}`} sub="Suivi par étape, de la commande à la réception sur chantier.">
      {isAchats() && <button className="btn gold sm" style={{ marginBottom: 10 }} onClick={() => openModal(<CommandeModal />)}>Nouvelle commande</button>}
      <TableWrap>
        <table>
          <thead><tr><th>Réf.</th><th>Fournisseur</th><th>Montant</th><th>Étape</th><th>Prix de référence</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={6}>Aucune commande internationale.</EmptyRow> : null}
            {list.map((c) => {
              const ref = intl().basePrix.find((b) => b.source === c.rechercheRef);
              const auDessus = ref && c.montant > ref.prix;
              return (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td><div className="rowtitle">{c.fournisseur}</div><div className="rowsub">{c.objet} · {c.rechercheRef}</div>{c.bloquee ? <div className="lateflag">Bloquée : {c.motifBlocage}</div> : null}</td>
                  <td className="amount">{c.montant.toLocaleString("fr-FR")} {c.devise}<div className="rowsub">{fmtGNF(enGNF(c.montant, c.tauxChange))}</div></td>
                  <td>{ETAPES.find((e) => e.key === c.etape)?.label}</td>
                  <td>{ref ? `${ref.prix.toLocaleString("fr-FR")} ${ref.devise}` : "—"}{auDessus ? <div className="lateflag">Prix payé au-dessus de la référence</div> : null}</td>
                  <td>
                    {isAchats() && !c.bloquee && c.etape !== "receptionnee" ? <button className="btn ghost sm" onClick={() => avancer(c)}>Étape suivante</button> : null}{" "}
                    {isAchats() && !c.bloquee ? <button className="btn gold sm" onClick={() => openModal(<FactureModal commandeId={c.id} />)}>Facture reçue</button> : null}
                    {isControle() && !c.bloquee ? <button className="btn danger sm" onClick={() => void bloquer(c)}>Bloquer</button> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/* ---------------- Factures reçues ---------------- */

export function ViewIntlFactures() {
  const data = useData();
  const commandes = intl().commandes;
  const aps = (data.paiements || []).filter((p: any) => String(p.ref || "").startsWith("FAI-"));
  return (
    <Panel title="Factures reçues" count={`${aps.length}`} sub="Chaque facture devient une autorisation de paiement FAI, contrôlée comme les autres (facture comparée à la proforma, montant converti au taux de la recherche de prix).">
      <TableWrap>
        <table>
          <thead><tr><th>AP</th><th>Commande</th><th>Fournisseur</th><th>Facture</th><th>Montant</th><th>Statut</th></tr></thead>
          <tbody>
            {aps.length === 0 ? <EmptyRow cols={6}>Aucune facture internationale.</EmptyRow> : null}
            {aps.map((p: any) => {
              const c = commandes.find((x) => x.ref === p.dossierRef);
              const f = c?.factures.find((x: any) => x.apRef === p.ref);
              return (
                <tr key={p.id}>
                  <td className="ref">{p.ref}</td>
                  <td>{p.dossierRef}</td>
                  <td>{p.fournisseur}</td>
                  <td>{p.numeroFacture}{f?.fichier ? <div><PJ value={f.fichier} /></div> : null}</td>
                  <td className="amount">{fmtGNF(p.montant)}{p.ecart ? <div className="lateflag">Dépasse la commande ({fmtGNF(p.montantBC)})</div> : null}</td>
                  <td className="rowsub">{statutLabel(p.statut)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/* ---------------- Base de prix ---------------- */

export function ViewIntlBasePrix() {
  useData();
  const list = intl().basePrix;
  return (
    <Panel title="Base de prix" count={`${list.length}`} sub="Prix de référence issus des recherches de prix validées.">
      <TableWrap>
        <table>
          <thead><tr><th>Article</th><th>Fournisseur</th><th>Prix</th><th>Incoterm</th><th>Source</th><th>Date</th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={6}>Aucun prix de référence.</EmptyRow> : null}
            {list.map((b) => (
              <tr key={b.id}><td className="rowtitle">{b.article}</td><td>{b.fournisseur}</td><td className="amount">{b.prix.toLocaleString("fr-FR")} {b.devise}</td><td>{b.incoterm}</td><td className="ref">{b.source}</td><td>{b.date}</td></tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/* ---------------- Suppressions ---------------- */

export async function supprimerDossierIntl(type: "recherche" | "commande", id: string) {
  const store = intl();
  const list = type === "recherche" ? store.recherches : store.commandes;
  const row = list.find((x) => x.id === id);
  if (!row) return;
  const motif = await promptDialog({ title: `Supprimer — ${row.ref}`, label: "Motif de la suppression :", multiline: true, confirmLabel: "Supprimer", danger: true });
  if (motif === null || !String(motif).trim()) return;
  store.suppressions.unshift({ ref: row.ref, type, motif: String(motif).trim(), par: currentPerson(), le: todayISOGuinee(), etape: row.statut || row.etape });
  archiverSuppression({ ref: row.ref, titre: row.objet, motif: String(motif).trim(), etape: row.statut || row.etape, typeAchat: "international" });
  if (type === "recherche") store.recherches = store.recherches.filter((x) => x.id !== id);
  else store.commandes = store.commandes.filter((x) => x.id !== id);
  save();
}

export function ViewIntlSuppressions() {
  useData();
  const list = intl().suppressions;
  return (
    <Panel title="Suppressions — achats internationaux" count={`${list.length}`} sub="Consultation : dossier, étape, motif, auteur.">
      <TableWrap>
        <table>
          <thead><tr><th>Réf.</th><th>Type</th><th>Étape</th><th>Motif</th><th>Par</th><th>Le</th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={6}>Aucune suppression.</EmptyRow> : null}
            {list.map((s, i) => <tr key={i}><td className="ref">{s.ref}</td><td>{s.type}</td><td>{s.etape}</td><td>{s.motif}</td><td>{s.par}</td><td>{s.le}</td></tr>)}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/* ---------------- À vérifier / à valider ---------------- */

export function ViewIntlAVerifier() {
  const data = useData();
  const store = intl();
  const fournisseurs = store.fournisseurs.filter((f) => f.statut === "attente_controle");
  const recherches = store.recherches.filter((r) => r.statut === "attente_controle");
  const factures = (data.paiements || []).filter((p: any) => String(p.ref || "").startsWith("FAI-") && p.statut === "attente_controle_interne");
  const total = fournisseurs.length + recherches.length + factures.length;
  return (
    <>
      <Panel title="Achats internationaux — à vérifier / à valider" count={`${total} dossier${total > 1 ? "s" : ""}`}
        sub="Tout passe par le Contrôle Interne : fournisseurs, recherches de prix, factures.">
        <div className="stat-row"><span>Fournisseurs internationaux à viser</span><span className="v">{fournisseurs.length}</span></div>
        <div className="stat-row"><span>Recherches de prix à viser</span><span className="v">{recherches.length}</span></div>
        <div className="stat-row"><span>Factures FAI à contrôler (autorisations de paiement)</span><span className="v">{factures.length}</span></div>
      </Panel>
      {fournisseurs.length ? <ViewIntlFournisseurs /> : null}
      {recherches.length ? <ViewIntlPrix /> : null}
      {factures.length ? <ViewIntlFactures /> : null}
    </>
  );
}

export function intlEnAttenteControle(): number {
  const store = intl();
  return store.fournisseurs.filter((f) => f.statut === "attente_controle").length
    + store.recherches.filter((r) => r.statut === "attente_controle").length;
}
