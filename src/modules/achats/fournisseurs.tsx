import type { ReactNode } from "react";
import { DATA, commit } from "@/store/data";
import { dbInsert, dbUpdate, nextRefFrais } from "@/lib/db";
import { confirmerSuppression, toast } from "@/lib/ui";
import { uploadAttachment } from "@/lib/documents";
import { todayISOGuinee, uid } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { supprimerDeCollectionAchats } from "./helpers";

/*
 * Supplier base (table `fournisseurs`). The generic multi-company screen is not part of the DC Energy app
 * (DC Energy uses ViewAchats_fournisseurs = SONAP + transporteurs + autres fournisseurs); these actions are
 * kept so the data rules (documents, expiry, informal suppliers) stay available.
 */
export let fournisseurDraft: any = null;
export let fournisseurFormOpen = false;
export let fournisseurEditId: any = null;
export const FOURNISSEUR_DOCS_TYPES = ["RCCM", "NIF", "Attestation fiscale"];

export function fournisseurToggleForm() {
  fournisseurFormOpen = !fournisseurFormOpen;
  fournisseurEditId = null;
  if (fournisseurFormOpen) fournisseurDraft = { nom: "", categorie: "consommations", secteur: "", adresse: "", contact: "", telephone: "", email: "", informel: false, pieces: {}, dateExpirationDocs: "", uploading: null, errors: {} };
  commit();
}

export function fournisseurOuvrirEdition(id: any) {
  const f = (DATA.fournisseurs || []).find((x: any) => x.id === id);
  if (!f) return;
  fournisseurEditId = id;
  fournisseurFormOpen = true;
  const piecesMap: Record<string, any> = {};
  (f.pieces || []).forEach((p: any) => { if (p && p.nom) piecesMap[p.nom] = p.fichier; });
  fournisseurDraft = {
    nom: f.nom || "", categorie: f.categorie || "consommations", secteur: f.secteur || "", adresse: f.adresse || "", contact: f.contact || "", telephone: f.telephone || "", email: f.email || "",
    informel: !!f.informel, pieces: piecesMap, dateExpirationDocs: f.dateExpirationDocs || "", uploading: null, errors: {},
  };
  commit();
}

export function fournisseurCaptureFields() {
  /* form inputs are controlled and write straight into fournisseurDraft */
}

export function fournisseurSetField(k: string, v: any) {
  if (!fournisseurDraft) return;
  fournisseurCaptureFields();
  fournisseurDraft[k] = v;
  if (fournisseurDraft.errors[k]) delete fournisseurDraft.errors[k];
  commit();
}

export async function fournisseurFileChange(pieceName: string, input: HTMLInputElement | File | null) {
  if (!fournisseurDraft) return;
  fournisseurCaptureFields();
  const file = input instanceof File ? input : input && input.files && input.files[0];
  if (!file) return;
  fournisseurDraft.uploading = pieceName;
  commit();
  fournisseurDraft.pieces[pieceName] = await uploadAttachment(file, "fournisseurs");
  fournisseurDraft.uploading = null;
  if (fournisseurDraft.errors.documents) delete fournisseurDraft.errors.documents;
  commit();
}

export function fournisseurHasDocs(d: any): boolean {
  return Object.values(d.pieces || {}).some(Boolean);
}

export function fournisseurDocsAJour(f: any): boolean | null {
  if (!fournisseurHasDocs({ pieces: Array.isArray(f.pieces) ? Object.fromEntries(f.pieces.map((p: any) => [p.nom, p.fichier])) : f.pieces || {} })) return null;
  if (!f.dateExpirationDocs) return null;
  return f.dateExpirationDocs >= todayISOGuinee();
}

export async function fournisseurSubmit() {
  if (!fournisseurDraft) return;
  fournisseurCaptureFields();
  const today = todayISOGuinee();
  const nom = (fournisseurDraft.nom || "").trim();
  const errors: Record<string, boolean> = {};
  if (!nom) errors.nom = true;
  if (!fournisseurDraft.categorie) errors.categorie = true;
  const isDivers = fournisseurDraft.categorie === "divers";
  const isInformel = !!fournisseurDraft.informel;
  const docsRequis = !isDivers && !isInformel;
  const hasDocs = fournisseurHasDocs(fournisseurDraft);
  if (docsRequis && !hasDocs) errors.documents = true;
  if (docsRequis && hasDocs && !fournisseurDraft.dateExpirationDocs) errors.dateExpirationDocs = true;
  if (docsRequis && fournisseurDraft.dateExpirationDocs && fournisseurDraft.dateExpirationDocs < today) errors.dateExpirationDocsExpire = true;
  if (Object.keys(errors).length) { fournisseurDraft.errors = errors; commit(); return; }
  const pieces = Object.entries(fournisseurDraft.pieces || {}).filter(([, f]) => f).map(([piece, fichier]) => ({ nom: piece, fichier }));
  const clean = (k: string) => (fournisseurDraft[k] || "").trim() || null;

  if (fournisseurEditId) {
    const f = (DATA.fournisseurs || []).find((x: any) => x.id === fournisseurEditId);
    if (!f) { fournisseurFormOpen = false; fournisseurDraft = null; fournisseurEditId = null; commit(); return; }
    const prev = {
      nom: f.nom, categorie: f.categorie, secteur: f.secteur, adresse: f.adresse, contact: f.contact, telephone: f.telephone, email: f.email,
      informel: f.informel, pieces: f.pieces, dateExpirationDocs: f.dateExpirationDocs,
    };
    f.nom = nom; f.categorie = fournisseurDraft.categorie;
    f.secteur = clean("secteur"); f.adresse = clean("adresse"); f.contact = clean("contact"); f.telephone = clean("telephone"); f.email = clean("email");
    f.informel = isInformel; f.pieces = pieces; f.dateExpirationDocs = fournisseurDraft.dateExpirationDocs || null;
    fournisseurFormOpen = false; fournisseurDraft = null; fournisseurEditId = null;
    toast(`Fournisseur « ${nom} » mis à jour.`);
    commit();
    dbUpdate("fournisseurs", f.ref, {
      nom: f.nom, categorie: f.categorie, secteur: f.secteur, adresse: f.adresse, contact: f.contact, telephone: f.telephone, email: f.email,
      informel: f.informel, pieces: f.pieces, date_expiration_docs: f.dateExpirationDocs,
    }).then((ok) => {
      if (!ok) { Object.assign(f, prev); toast(`Échec — la mise à jour du fournisseur « ${prev.nom} » n'a pas été enregistrée, réessaie.`); commit(); }
    });
    return;
  }

  const ref = await nextRefFrais("fournisseurs", "FRN-", DATA.fournisseurs);
  const nf: any = {
    id: uid("frn"), ref, nom, categorie: fournisseurDraft.categorie, secteur: clean("secteur"), adresse: clean("adresse"),
    contact: clean("contact"), telephone: clean("telephone"), email: clean("email"), filiale: FILIALE,
    informel: isInformel, pieces, dateExpirationDocs: fournisseurDraft.dateExpirationDocs || null,
  };
  DATA.fournisseurs = DATA.fournisseurs || [];
  DATA.fournisseurs.push(nf);
  fournisseurFormOpen = false; fournisseurDraft = null;
  toast(`Fournisseur « ${nom} » enregistré${isInformel ? " (informel)" : ""}.`);
  commit();
  dbInsert("fournisseurs", {
    ref, nom: nf.nom, categorie: nf.categorie, secteur: nf.secteur, adresse: nf.adresse, contact: nf.contact, telephone: nf.telephone, email: nf.email, filiale: nf.filiale,
    informel: nf.informel, pieces: nf.pieces, date_expiration_docs: nf.dateExpirationDocs,
  }).then((inserted) => {
    if (inserted) { nf.id = inserted.id; commit(); }
    else {
      DATA.fournisseurs = (DATA.fournisseurs || []).filter((x: any) => x !== nf);
      toast(`Échec de l'enregistrement du fournisseur « ${nom} » — réessaie de l'enregistrer.`);
      commit();
    }
  });
}

export function supprimerFournisseur(id: any) {
  const f = (DATA.fournisseurs || []).find((x: any) => x.id === id);
  if (!f) return;
  confirmerSuppression(`Supprimer le fournisseur « ${f.nom} » ?`, "Il ne sera plus proposé dans les consultations ni les petits achats.", () => {
    supprimerDeCollectionAchats("fournisseurs", id, { label: `Fournisseur ${f.nom}`, dbTable: "fournisseurs", dbRefField: "ref", dbRefCol: "ref" });
  });
}

export function fournisseurDocsTag(f: any): ReactNode {
  const red = { background: "var(--red-bg)", color: "var(--red-dark)" };
  if (f.informel) return <span className="tag tag-neutral">Informel — sans documents</span>;
  if (f.categorie === "divers" && !(f.pieces && f.pieces.length)) return <span className="tag tag-neutral">Sans documents — Autres fournisseurs</span>;
  if (!f.pieces || f.pieces.length === 0) return <span className="tag" style={red}>⚠ Aucun document</span>;
  const ajour = fournisseurDocsAJour(f);
  if (ajour === false) return <span className="tag" style={red}>⚠ Expiré le {f.dateExpirationDocs}</span>;
  if (ajour === true) return <span className="tag tag-marchandises">✓ À jour ({f.dateExpirationDocs})</span>;
  return <span className="tag tag-neutral">{f.pieces.length} document{f.pieces.length > 1 ? "s" : ""}</span>;
}
