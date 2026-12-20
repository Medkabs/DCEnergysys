import { useEffect, useReducer, useState } from "react";
import { Check, Circle } from "lucide-react";
import { DATA, commit, useData } from "@/store/data";
import { currentPerson } from "@/store/session";
import { dbUpdate } from "@/lib/db";
import { Modal, closeModal, openModal, toast } from "@/lib/ui";
import { PJ, uploadAttachment, ACCEPT_DOCUMENTS } from "@/lib/documents";
import { fmtGNF } from "@/lib/format";
import { MoneyInput } from "@/components/kit";
import { CATEGORIES, paiementLiePourDemande } from "@/lib/statuts";
import { getAppConfig } from "@/store/appConfig";
import { currentIsDirector, requireDirector } from "@/store/positionAccess";
import { achatsConfirmerReception, achatsEmettreBC, achatsTransmettreFournisseurAuControle, poolFournisseursConsultation } from "./actions";

const findDemande = (id: any) => (DATA.demandes || []).find((x: any) => x.id === id);
const lbl11 = { fontSize: 11, color: "var(--text-2)", fontWeight: 600 } as const;
const lbl12 = { fontSize: 12, color: "var(--text-2)", fontWeight: 600 } as const;
const boxStyle = { border: "1px solid var(--gray-100)", borderRadius: 8, padding: 12, marginBottom: 12, background: "var(--gray-50)" } as const;

/* ---------------------------------------------------------------------- */
/* Sélection directe du fournisseur (consultation)                         */
/* ---------------------------------------------------------------------- */
function ConsultationModal({ demandeId }: { demandeId: any }) {
  useData();
  const d = findDemande(demandeId);
  const pool = poolFournisseursConsultation(d);
  const [draft, setDraft] = useState<any[]>(() => {
    const o = d?.offreRetenue;
    return o
      ? [{ fournisseur: o.fournisseur || "", montant: o.montant || "", delai: o.delai || "", modalites: o.modalites || "", garantie: o.garantie || "", infos: o.infos || "", factureFichier: o.factureFichier || null, factureNom: o.factureNom || "" }]
      : Array.from({ length: 1 }, () => ({ fournisseur: "", montant: "", delai: "", modalites: "", garantie: "", infos: "", factureFichier: null, factureNom: "" }));
  });
  const [uploading, setUploading] = useState<number | null>(null);
  if (!d) return null;
  const setSlot = (i: number, patch: any) => setDraft((arr) => arr.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  const save = () => {
    const s = draft[0];
    if (!s.fournisseur || !s.factureFichier || !String(s.montant).trim()) { toast("Renseigne le fournisseur, sa facture et le montant."); return; }
    const offresMin = Math.max(1, Number(getAppConfig().achatsOffresMin) || 2);
    const nbOffres = Math.max(draft.filter((x) => x.fournisseur && String(x.montant).trim()).length, Array.isArray(d.offres) ? d.offres.length : 0, 1);
    if (nbOffres < offresMin && !currentIsDirector()) {
      if (!requireDirector(`retenir un fournisseur avec moins de ${offresMin} offres`)) return;
    }
    d.offreRetenue = { fournisseur: s.fournisseur, montant: Number(s.montant) || 0, delai: s.delai || "—", modalites: s.modalites || "—", garantie: s.garantie || "—", infos: s.infos || "", factureFichier: s.factureFichier, factureNom: s.factureNom };
    const motif = "Fournisseur sélectionné directement par les Achats" + (s.infos ? ` — ${s.infos}` : "") + ".";
    if ((Number(s.montant) || 0) > getAppConfig().seuilValidationFournisseur) achatsTransmettreFournisseurAuControle(demandeId, motif);
    else achatsEmettreBC(demandeId, motif);
  };

  return (
    <Modal
      width={640}
      title={`Sélection du fournisseur — ${d.ref}`}
      sub={<>{d.titre}{d.montant ? ` · ${fmtGNF(d.montant)} estimé` : ""}{pool.length === 0 ? " — aucun fournisseur enregistré pour cette catégorie" : ""}</>}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" onClick={save}>Retenir ce fournisseur et émettre le BC</button></>}
    >
      <div className="rowsub" style={{ margin: "6px 0 14px" }}>Choisis le fournisseur retenu (base « Fournisseurs »), charge sa facture et indique le montant, le délai de livraison, les modalités de paiement et la durée de garantie. Le bon de commande est émis directement.</div>
      {draft.map((s, i) => {
        const otherChosen = draft.filter((_x, j) => j !== i).map((x) => x.fournisseur);
        const options = pool.filter((f: any) => f.nom === s.fournisseur || !otherChosen.includes(f.nom));
        const up = uploading === i;
        return (
          <div key={i} style={boxStyle}>
            <div className="rowsub" style={{ fontWeight: 700, marginBottom: 8 }}>Fournisseur sélectionné</div>
            <select className="field-input" style={{ marginBottom: 8 }} value={s.fournisseur} onChange={(e) => setSlot(i, { fournisseur: e.target.value })}>
              <option value="">Sélectionner un fournisseur (base « Fournisseurs »)...</option>
              {options.map((f: any) => <option key={f.id || f.nom} value={f.nom}>{f.nom}</option>)}
            </select>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
              <label className="btn ghost sm" style={{ cursor: "pointer", margin: 0 }}>
                {up ? "Envoi..." : s.factureFichier ? "Remplacer la facture" : "Joindre la facture"}
                <input type="file" accept={ACCEPT_DOCUMENTS} style={{ display: "none" }} disabled={up} onChange={async (e) => {
                  const file = e.target.files && e.target.files[0];
                  if (!file) return;
                  setUploading(i);
                  const stored = await uploadAttachment(file, "consultations-achats");
                  setSlot(i, { factureFichier: stored, factureNom: file.name });
                  setUploading(null);
                }} />
              </label>
              {s.factureFichier ? <span className="rowsub"><PJ value={s.factureFichier} /></span> : <span className="rowsub" style={{ color: "var(--text-2)" }}>Aucune facture jointe</span>}
            </div>
            <div className="r-grid" style={{ gap: 8, marginBottom: 8 }}>
              <div><label style={lbl11}>Montant (GNF)</label><MoneyInput className="field-input" value={s.montant || ""} placeholder="Ex : 4500000" onValueChange={(montant) => setSlot(i, { montant })} /></div>
              <div><label style={lbl11}>Délai de livraison</label><input type="text" className="field-input" value={s.delai || ""} placeholder="Ex : 7 jours" onChange={(e) => setSlot(i, { delai: e.target.value })} /></div>
            </div>
            <div className="r-grid" style={{ gap: 8, marginBottom: 8 }}>
              <div><label style={lbl11}>Modalités de paiement</label><input type="text" className="field-input" value={s.modalites || ""} placeholder="Ex : 30% à la commande, solde à livraison" onChange={(e) => setSlot(i, { modalites: e.target.value })} /></div>
              <div><label style={lbl11}>Durée de garantie</label><input type="text" className="field-input" value={s.garantie || ""} placeholder="Ex : 12 mois" onChange={(e) => setSlot(i, { garantie: e.target.value })} /></div>
            </div>
            <label style={lbl11}>Informations complémentaires</label>
            <textarea className="field-input" rows={2} placeholder="Toute autre information utile pour apprécier la facture jointe..." value={s.infos || ""} onChange={(e) => setSlot(i, { infos: e.target.value })} />
          </div>
        );
      })}
    </Modal>
  );
}

/** Achats choose the supplier directly, attach its invoice and issue the BC (or send it to Contrôle above the threshold). */
export function openConsultationModal(demandeId: any) {
  if (!findDemande(demandeId)) return;
  openModal(<ConsultationModal demandeId={demandeId} />);
}

/* ---------------------------------------------------------------------- */
/* Modification a posteriori d'une demande (facture / reçu, offre, lignes) */
/* ---------------------------------------------------------------------- */
let modifForm: any = null;
let modifFactureFichier = "";
let modifFactureNom = "";
let modifFactureUploading = false;
let modifRerender: (() => void) | null = null;
const modifDraw = () => { if (modifRerender) modifRerender(); };

export function modifSyncLignesFromDom() {
  /* lines are controlled inputs bound to modifForm.lignes: nothing to copy */
}
export function modifRefreshSubmitState() { modifDraw(); }
export function modifLigneRemove(i: number) {
  modifSyncLignesFromDom();
  modifForm.lignes.splice(i, 1);
  if (!modifForm.lignes.length) modifForm.lignes.push({ designation: "", quantite: "" });
  modifDraw();
}
export function modifLigneAdd() {
  modifSyncLignesFromDom();
  modifForm.lignes.push({ designation: "", quantite: "" });
  modifDraw();
}
export async function modifierFactureDemandePieceChange(input: HTMLInputElement | File | null) {
  const file = input instanceof File ? input : input && input.files && input.files[0];
  if (!file) return;
  modifSyncLignesFromDom();
  modifFactureUploading = true;
  modifDraw();
  const fichier = await uploadAttachment(file, "consultations-achats");
  modifFactureFichier = fichier || "";
  modifFactureNom = file.name;
  modifFactureUploading = false;
  modifDraw();
}

export function enregistrerFactureDemande(demandeId: any) {
  const d = findDemande(demandeId);
  if (!d) return;
  modifSyncLignesFromDom();
  const f = modifForm || {};
  const resume = (f.resume || "").trim();
  if (!resume) { toast("Merci de renseigner un résumé de la modification pour le Contrôle Interne."); return; }
  const titre = f.titre != null ? String(f.titre).trim() : d.titre;
  const categorie = f.categorie != null ? f.categorie : d.categorie;
  const montantRaw = f.montant != null ? String(f.montant) : "";
  const montant = montantRaw !== "" ? Number(montantRaw) : d.montant;
  const dateBesoin = f.dateBesoin != null ? f.dateBesoin : d.dateBesoin;
  const urgence = f.urgence || d.urgence;
  const lignes = (f.lignes || []).filter((l: any) => String(l.designation || "").trim() || String(l.quantite || "").trim());

  let offreRetenue = d.offreRetenue;
  if (f.offre) {
    const fournisseur = String(f.offre.fournisseur || "").trim();
    const offMontantRaw = f.offre.montant != null ? String(f.offre.montant) : "";
    offreRetenue = {
      ...(d.offreRetenue || {}), fournisseur,
      montant: offMontantRaw !== "" ? Number(offMontantRaw) : d.offreRetenue.montant,
      delai: String(f.offre.delai || "").trim(), modalites: String(f.offre.modalites || "").trim(),
      garantie: String(f.offre.garantie || "").trim(), infos: String(f.offre.infos || "").trim(),
      factureFichier: modifFactureFichier, factureNom: modifFactureNom,
    };
  } else {
    offreRetenue = { ...(d.offreRetenue || {}), factureFichier: modifFactureFichier, factureNom: modifFactureNom };
  }

  const prev = {
    titre: d.titre, categorie: d.categorie, montant: d.montant, dateBesoin: d.dateBesoin, urgence: d.urgence, lignes: d.lignes, offreRetenue: d.offreRetenue,
    modifieApresCoupPar: d.modifieApresCoupPar, modifieApresCoupLe: d.modifieApresCoupLe, modifieApresCoupDetail: d.modifieApresCoupDetail,
  };
  d.titre = titre; d.categorie = categorie; d.montant = montant; d.dateBesoin = dateBesoin; d.urgence = urgence;
  if (lignes.length) d.lignes = lignes;
  d.offreRetenue = offreRetenue;
  d.modifieApresCoupPar = currentPerson();
  d.modifieApresCoupLe = DATA.today;
  d.modifieApresCoupDetail = resume;

  closeModal();
  toast(`Demande ${d.ref} modifiée — le Contrôle Interne en sera informé.`);
  commit();
  dbUpdate("demandes_achat", d.ref, {
    titre: d.titre, categorie: d.categorie, montant: d.montant, date_besoin: d.dateBesoin, urgence: d.urgence,
    lignes: d.lignes, offre_retenue: d.offreRetenue,
    modifie_apres_coup_par: d.modifieApresCoupPar, modifie_apres_coup_le: d.modifieApresCoupLe, modifie_apres_coup_detail: d.modifieApresCoupDetail,
  }).then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(`Échec — les modifications de ${d.ref} n'ont pas été enregistrées, réessaie.`); commit(); }
  });
}

function ModifierFactureDemandeModal({ demandeId }: { demandeId: any }) {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => { modifRerender = force; return () => { if (modifRerender === force) modifRerender = null; }; }, []);
  const d = findDemande(demandeId);
  const f = modifForm;
  if (!d || !f) return null;
  const set = (k: string, v: any) => { f[k] = v; force(); };
  const setOffre = (k: string, v: any) => { f.offre[k] = v; force(); };
  return (
    <Modal
      width={640}
      title={`Modifier la demande — ${d.ref}`}
      sub="Toutes les informations de la demande sont modifiables ici. Le Contrôle Interne sera informé automatiquement de la modification."
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" disabled={!String(f.resume || "").trim()} onClick={() => enregistrerFactureDemande(demandeId)}>Enregistrer</button></>}
    >
      <div className="field-label">Titre / objet</div>
      <input className="field-input" value={f.titre} style={{ marginBottom: 10 }} onChange={(e) => set("titre", e.target.value)} />

      <div className="field-label">Catégorie de charge</div>
      <select className="field-input" value={f.categorie} style={{ marginBottom: 10 }} onChange={(e) => set("categorie", e.target.value)}>
        {Object.entries(CATEGORIES).map(([k, c]) => <option key={k} value={k}>{c.label}</option>)}
      </select>

      <div className="form-row-2">
        <div style={{ flex: 1 }}>
          <div className="field-label">Montant (GNF)</div>
          <MoneyInput className="field-input" value={f.montant} style={{ marginBottom: 10 }} onValueChange={(montant) => set("montant", montant)} />
        </div>
        <div style={{ flex: 1 }}>
          <div className="field-label">Date de besoin</div>
          <input className="field-input" type="date" value={f.dateBesoin} style={{ marginBottom: 10 }} onChange={(e) => set("dateBesoin", e.target.value)} />
        </div>
      </div>

      <div className="field-label">Niveau d'urgence</div>
      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        {["normal", "urgent", "critique"].map((u) => (
          <button key={u} type="button" className={`btn ${f.urgence === u ? "gold" : "ghost"} sm`} onClick={() => set("urgence", u)}>{u.charAt(0).toUpperCase() + u.slice(1)}</button>
        ))}
      </div>

      <div className="field-label">Lignes de la demande</div>
      <div style={{ marginBottom: 10 }}>
        {f.lignes.map((l: any, i: number) => (
          <div key={i} style={{ display: "flex", gap: 8, marginBottom: 6 }}>
            <input className="field-input" placeholder="Désignation" value={l.designation || ""} style={{ flex: 3 }} onChange={(e) => { l.designation = e.target.value; force(); }} />
            <input className="field-input" placeholder="Quantité" value={l.quantite || ""} style={{ flex: 1 }} onChange={(e) => { l.quantite = e.target.value; force(); }} />
            <button type="button" className="btn ghost sm" onClick={() => modifLigneRemove(i)}>✕</button>
          </div>
        ))}
      </div>
      <button type="button" className="btn ghost sm" style={{ marginBottom: 14 }} onClick={modifLigneAdd}>+ Ajouter une ligne</button>

      {f.offre ? (
        <div style={{ border: "1px solid var(--gray-100)", borderRadius: 8, padding: "10px 12px", marginBottom: 12 }}>
          <div className="rowsub" style={{ fontWeight: 700, marginBottom: 6 }}>Offre retenue / fournisseur</div>
          <div className="field-label">Fournisseur</div>
          <input className="field-input" value={f.offre.fournisseur} style={{ marginBottom: 8 }} onChange={(e) => setOffre("fournisseur", e.target.value)} />
          <div className="form-row-2">
            <div style={{ flex: 1 }}><div className="field-label">Montant retenu (GNF)</div><MoneyInput className="field-input" value={f.offre.montant} style={{ marginBottom: 8 }} onValueChange={(montant) => setOffre("montant", montant)} /></div>
            <div style={{ flex: 1 }}><div className="field-label">Délai</div><input className="field-input" value={f.offre.delai} style={{ marginBottom: 8 }} onChange={(e) => setOffre("delai", e.target.value)} /></div>
          </div>
          <div className="field-label">Modalités de paiement</div>
          <input className="field-input" value={f.offre.modalites} style={{ marginBottom: 8 }} onChange={(e) => setOffre("modalites", e.target.value)} />
          <div className="field-label">Garantie</div>
          <input className="field-input" value={f.offre.garantie} style={{ marginBottom: 8 }} onChange={(e) => setOffre("garantie", e.target.value)} />
          <div className="field-label">Informations complémentaires</div>
          <textarea className="field-input" value={f.offre.infos} style={{ marginBottom: 0 }} onChange={(e) => setOffre("infos", e.target.value)} />
        </div>
      ) : null}

      {modifFactureFichier
        ? <div className="rowsub" style={{ marginBottom: 6 }}>Pièce actuelle : <PJ value={modifFactureFichier} /></div>
        : <div className="rowsub" style={{ marginBottom: 6, color: "var(--gold2-dark)" }}>Aucune facture/reçu joint pour l'instant.</div>}
      <label className="file-drop" style={{ marginBottom: 12 }}>
        <span>📎</span><span>{modifFactureUploading ? "Envoi..." : "Cliquer pour joindre / remplacer la facture ou le reçu"}</span>
        <input type="file" accept={ACCEPT_DOCUMENTS} disabled={modifFactureUploading} onChange={(e) => modifierFactureDemandePieceChange(e.target)} />
      </label>

      <div className="field-label">Résumé de la modification (obligatoire — visible par le Contrôle Interne)</div>
      <textarea className="field-input" placeholder="Ex : correction du montant retenu suite à la facture définitive du fournisseur" value={f.resume} style={{ marginBottom: 14 }} onChange={(e) => { f.resume = e.target.value; modifRefreshSubmitState(); }} />
    </Modal>
  );
}

/** Lets Achats attach/replace the invoice and edit every field of a request, even after DG validation. */
export function openModifierFactureDemandeModal(demandeId: any) {
  const d = findDemande(demandeId);
  if (!d) return;
  modifFactureUploading = false;
  modifFactureFichier = (d.offreRetenue && d.offreRetenue.factureFichier) || "";
  modifFactureNom = (d.offreRetenue && d.offreRetenue.factureNom) || "";
  modifForm = {
    titre: d.titre || "", categorie: d.categorie || "", montant: d.montant != null ? String(d.montant) : "",
    dateBesoin: d.dateBesoin || "", urgence: d.urgence || "normal",
    lignes: (d.lignes && d.lignes.length ? d.lignes : [{ designation: "", quantite: "" }]).map((l: any) => ({ designation: l.designation || "", quantite: l.quantite || "" })),
    offre: d.offreRetenue ? {
      fournisseur: d.offreRetenue.fournisseur || "", montant: d.offreRetenue.montant != null ? String(d.offreRetenue.montant) : "",
      delai: d.offreRetenue.delai || "", modalites: d.offreRetenue.modalites || "", garantie: d.offreRetenue.garantie || "", infos: d.offreRetenue.infos || "",
    } : null,
    resume: "",
  };
  openModal(<ModifierFactureDemandeModal demandeId={demandeId} />);
}

/* ---------------------------------------------------------------------- */
/* Traçabilité                                                              */
/* ---------------------------------------------------------------------- */
function DemandeTracabiliteModal({ id }: { id: any }) {
  useData();
  const d = findDemande(id);
  if (!d) return null;
  const p = paiementLiePourDemande(d);
  const etapes: { fait: boolean; label: string; par: any; le: any }[] = [];
  etapes.push({ fait: true, label: "Expression de besoin créée", par: d.creePar, le: d.dateCreation });
  etapes.push({ fait: !!d.achatsValidePar, label: "Validée par les Achats — transmise au DG", par: d.achatsValidePar, le: d.achatsValideLe });
  etapes.push({ fait: !!d.dgConfirmePar, label: "Confirmée par la DG — consultation fournisseurs lancée", par: d.dgConfirmePar, le: d.dgConfirmeLe });
  etapes.push({ fait: !!d.bcEmisPar, label: `Bon de commande émis${d.offreRetenue ? ` — ${d.offreRetenue.fournisseur} (${fmtGNF(d.offreRetenue.montant)})` : ""}`, par: d.bcEmisPar, le: d.bcEmisLe });
  etapes.push({ fait: !!d.cloturePar, label: "Facture définitive reçue — dossier clôturé, autorisation de paiement créée", par: d.cloturePar, le: d.clotureLe });
  if (p) {
    etapes.push({ fait: p.statut === "attente_controle_interne" || p.statut === "autorisee" || p.statut === "payee", label: "Autorisation de paiement transmise au Contrôle Interne", par: null, le: null });
    if (p.statut === "autorisee" || p.statut === "payee") etapes.push({ fait: true, label: "Autorisée par le DG/DGA — prête à payer", par: null, le: null });
    if (p.statut === "payee") etapes.push({ fait: true, label: "Payée", par: null, le: null });
  }
  return (
    <Modal width={560} title={`Traçabilité — ${d.ref}`} sub={`${d.titre} · ${d.filiale || "—"}`} footer={<button className="btn ghost" onClick={closeModal}>Fermer</button>}>
      <div style={{ marginTop: 14 }}>
        {etapes.map((e, i) => (
          <div key={i} className="ligne-row" style={{ padding: "8px 0", borderBottom: "1px solid var(--gray-100)" }}>
            <div style={{ width: 20, flexShrink: 0, color: e.fait ? "var(--green-dark)" : "var(--gray-300)", fontWeight: 700 }}>{e.fait ? <Check size={14} /> : <Circle size={12} />}</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 12.5, fontWeight: e.fait ? 600 : 400, color: e.fait ? "var(--text-1)" : "var(--text-3)" }}>{e.label}</div>
              {e.fait && (e.par || e.le) ? <div className="rowsub">{e.par ? e.par : ""}{e.par && e.le ? " — " : ""}{e.le ? e.le : ""}</div> : null}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function openDemandeTracabilite(id: any) {
  if (!findDemande(id)) return;
  openModal(<DemandeTracabiliteModal id={id} />);
}

/* ---------------------------------------------------------------------- */
/* Réception de la marchandise                                              */
/* ---------------------------------------------------------------------- */
function ReceptionModal({ id, isLitigeResolution }: { id: any; isLitigeResolution?: boolean }) {
  const d = findDemande(id);
  const [choix, setChoix] = useState("conforme");
  const [blFichier, setBlFichier] = useState<any>(d?.receptionBlFichier || null);
  const [uploading, setUploading] = useState(false);
  const [txt, setTxt] = useState("");
  if (!d) return null;
  const confirm = () => {
    if (!blFichier) { toast("Joins le bon de livraison avant de confirmer la réception."); return; }
    achatsConfirmerReception(id, choix, txt.trim(), blFichier);
  };
  const opt = (value: string, label: string, pickedCls: string) => (
    <label className={choix === value ? pickedCls : ""}>
      <input type="radio" name="recep" value={value} checked={choix === value} onChange={() => setChoix(value)} /> {label}
    </label>
  );
  return (
    <Modal
      title={`${isLitigeResolution ? "Résoudre le litige" : "Confirmer la réception"} — ${d.ref}`}
      sub={`${d.titre} · Fournisseur : ${d.offreRetenue ? d.offreRetenue.fournisseur : "—"}`}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" disabled={!blFichier} onClick={confirm}>Enregistrer</button></>}
    >
      <div className="radio2" style={{ margin: "12px 0" }}>
        {opt("conforme", "Conforme", "picked-ok")}
        {opt("partielle", "Partielle", "picked-ok")}
        {opt("non_conforme", "Non conforme", "picked-bad")}
      </div>
      <label style={lbl12}>Bon de livraison (chargé par le responsable du service demandeur)</label>
      <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "6px 0 12px", flexWrap: "wrap" }}>
        <label className="btn ghost sm" style={{ cursor: "pointer", margin: 0 }}>
          {uploading ? "Envoi..." : blFichier ? "Remplacer le BL" : "Joindre le bon de livraison"}
          <input type="file" accept={ACCEPT_DOCUMENTS} style={{ display: "none" }} disabled={uploading} onChange={async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            setUploading(true);
            setBlFichier(await uploadAttachment(file, "bons-de-livraison"));
            setUploading(false);
          }} />
        </label>
        {blFichier ? <span className="rowsub"><PJ value={blFichier} /></span> : <span className="rowsub" style={{ color: "var(--text-2)" }}>Aucun bon de livraison joint</span>}
      </div>
      <label style={lbl12}>Commentaire{isLitigeResolution ? " de résolution" : ""}</label>
      <textarea className="field-input" rows={2} value={txt} onChange={(e) => setTxt(e.target.value)}
        placeholder={isLitigeResolution ? "Ex : marchandise complétée le..., avoir obtenu du fournisseur..." : "Ex : quantité manquante, article endommagé..."} />
    </Modal>
  );
}

export function openReceptionModal(id: any, isLitigeResolution?: boolean) {
  if (!findDemande(id)) return;
  openModal(<ReceptionModal id={id} isLitigeResolution={isLitigeResolution} />);
}
