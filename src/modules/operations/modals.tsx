import { useState } from "react";
import { Paperclip } from "lucide-react";
import { useData } from "@/store/data";
import { openModal, closeModal, Modal } from "@/lib/ui";
import { parsePJ, ACCEPT_DOCUMENTS } from "@/lib/documents";
import { fmtLitres } from "@/lib/format";
import { Field } from "@/components/kit";
import { findGapdById, findIntention } from "./helpers";
import {
  saveRapprochementPhysique, miseADispositionSubmit, mouvementStockSubmit, resetIcDraft, intentionCommandeSubmit,
  reponseSonapFileChange, reponseSonapSubmit, intentionRejeterDGSubmit,
} from "./actions";

const cancelBtn = <button className="btn ghost" onClick={closeModal}>Annuler</button>;

function ProduitSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select className="field-input" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="Gasoil">Gasoil</option>
      <option value="Essence">Essence</option>
    </select>
  );
}

/* ---------------------------------------------------------------------- */
function RapprochementPhysiqueModal() {
  const [produit, setProduit] = useState("Gasoil");
  const [quantite, setQuantite] = useState("");
  const [commentaire, setCommentaire] = useState("");
  return (
    <Modal
      title="Déclarer un comptage physique du stock"
      sub="Le constat doit correspondre à une mesure réelle effectuée sur le dépôt, pas à une estimation."
      footer={<>{cancelBtn}<button className="btn gold" onClick={() => saveRapprochementPhysique({ produit, quantite, commentaire })}>Enregistrer</button></>}
    >
      <Field label="Produit"><ProduitSelect value={produit} onChange={setProduit} /></Field>
      <Field label="Quantité réellement constatée sur site (litres)">
        <input className="field-input" placeholder="Ex : 38500" value={quantite} onChange={(e) => setQuantite(e.target.value)} />
      </Field>
      <Field label="Commentaire (optionnel)">
        <input className="field-input" placeholder="Ex : comptage mensuel du 09/10/2026" value={commentaire} onChange={(e) => setCommentaire(e.target.value)} />
      </Field>
    </Modal>
  );
}
export function openRapprochementPhysiqueModal() {
  openModal(<RapprochementPhysiqueModal />);
}

/* ---------------------------------------------------------------------- */
function MiseADispositionModal({ idOrRef }: { idOrRef: any }) {
  useData();
  const g = findGapdById(idOrRef);
  const [quantite, setQuantite] = useState("");
  const [reference, setReference] = useState("");
  if (!g) return <Modal title="Mise à disposition">Dossier GAPD introuvable.</Modal>;
  const restant = (g.quantiteLitres || 0) - (g.quantiteMiseADispositionCumulee || 0);
  return (
    <Modal
      title={`Mise à disposition — ${g.ref}`}
      sub={`${g.typeProduit} · Facture SONAP ${g.factureSonapRef}`}
      footer={<>{cancelBtn}<button className="btn gold" onClick={() => miseADispositionSubmit(idOrRef, { quantite, reference })}>Enregistrer la mise à disposition</button></>}
    >
      <div className="stat-row"><span>Quantité garantie (GAPD)</span><span className="v">{fmtLitres(g.quantiteLitres || 0)}</span></div>
      <div className="stat-row"><span>Déjà mis à disposition</span><span className="v">{fmtLitres(g.quantiteMiseADispositionCumulee || 0)}</span></div>
      <div className="stat-row"><span>Restant garanti</span><span className="v" style={{ color: "var(--gold-dark)" }}>{fmtLitres(restant)}</span></div>
      <Field
        label="Quantité que SONAP a effectivement mise à disposition aujourd'hui (litres)"
        hint="Cette quantité peut être différente du restant garanti (écarts fréquents avec SONAP) — elle sera acceptée telle quelle et créditée au stock disponible."
        style={{ marginTop: 10 }}
      >
        <input className="field-input" placeholder="Ex : 40000" value={quantite} onChange={(e) => setQuantite(e.target.value)} />
      </Field>
      <Field label="Référence du bon de livraison / avis SONAP (optionnel)">
        <input className="field-input" placeholder="Ex : BL-SONAP-8827" value={reference} onChange={(e) => setReference(e.target.value)} />
      </Field>
    </Modal>
  );
}
export function openMiseADispositionModal(idOrRef: any) {
  openModal(<MiseADispositionModal idOrRef={idOrRef} />);
}

/* ---------------------------------------------------------------------- */
function MouvementStockModal({ type }: { type: "entree" | "sortie" }) {
  const [produit, setProduit] = useState("Gasoil");
  const [quantite, setQuantite] = useState("");
  const [reference, setReference] = useState("");
  return (
    <Modal
      title={`${type === "entree" ? "Enregistrer une entrée" : "Enregistrer une sortie"} de stock`}
      footer={<>{cancelBtn}<button className="btn gold" onClick={() => mouvementStockSubmit(type, { produit, quantite, reference })}>Enregistrer</button></>}
    >
      <Field label="Produit"><ProduitSelect value={produit} onChange={setProduit} /></Field>
      <Field label="Quantité (litres)">
        <input className="field-input" placeholder="Ex : 40000" value={quantite} onChange={(e) => setQuantite(e.target.value)} />
      </Field>
      <Field label="Référence / motif">
        <input className="field-input" placeholder="Ex : Écart d'inventaire constaté le ..." value={reference} onChange={(e) => setReference(e.target.value)} />
      </Field>
    </Modal>
  );
}
export function openMouvementStockModal(type: "entree" | "sortie") {
  openModal(<MouvementStockModal type={type} />);
}

/* ---------------------------------------------------------------------- */
function IntentionCommandeModal() {
  const [draft, setDraft] = useState(resetIcDraft);
  const set = (k: string, v: string) => setDraft((d) => ({ ...d, [k]: v }));
  return (
    <Modal
      title="Nouvelle intention de commande — SONAP"
      footer={<>{cancelBtn}<button className="btn gold" onClick={() => intentionCommandeSubmit(draft)}>Soumettre au DG/DGA</button></>}
    >
      <Field label="Produit"><ProduitSelect value={draft.produit} onChange={(v) => set("produit", v)} /></Field>
      <Field label="Quantité souhaitée (litres)">
        <input className="field-input" placeholder="Ex : 150000" value={draft.quantite} onChange={(e) => set("quantite", e.target.value)} />
      </Field>
      <Field label="Justification">
        <textarea className="field-input" rows={3} placeholder="Ex : Stock actuel proche du seuil critique, commandes clients en attente..." value={draft.justification} onChange={(e) => set("justification", e.target.value)} />
      </Field>
    </Modal>
  );
}
export function openIntentionCommandeModal() {
  openModal(<IntentionCommandeModal />);
}

/* ---------------------------------------------------------------------- */
function ReponseSonapModal({ id }: { id: any }) {
  useData();
  const it = findIntention(id);
  const [quantite, setQuantite] = useState(it ? String(it.quantite) : "");
  const [date, setDate] = useState("");
  const [document_, setDocument] = useState("");
  const [pjLabel, setPjLabel] = useState("Cliquer pour joindre le document SONAP");
  if (!it) return <Modal title="Réponse SONAP">Intention introuvable.</Modal>;
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setPjLabel("Téléversement en cours...");
    const stored = await reponseSonapFileChange(file);
    setDocument(stored);
    setPjLabel(parsePJ(stored)?.name || stored);
  };
  return (
    <Modal
      title={`Réponse SONAP — ${it.ref}`}
      sub={`Quantité demandée : ${fmtLitres(it.quantite)}`}
      footer={<>{cancelBtn}<button className="btn gold" onClick={() => reponseSonapSubmit(id, { quantite, date, document: document_ })}>Enregistrer</button></>}
    >
      <Field label="Quantité validée par SONAP (litres)">
        <input className="field-input" placeholder="Ex : 140000 (si ajustée par SONAP)" value={quantite} onChange={(e) => setQuantite(e.target.value)} />
      </Field>
      <Field label="Date de la réponse">
        <input type="date" className="field-input" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Document officiel SONAP (déclaration d'intention de commande validée)">
        <label className="file-drop" style={{ marginBottom: 6 }}>
          <Paperclip size={16} /><span>{pjLabel}</span>
          <input type="file" accept={ACCEPT_DOCUMENTS} onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
      </Field>
    </Modal>
  );
}
export function openReponseSonapModal(id: any) {
  openModal(<ReponseSonapModal id={id} />);
}

/* ---------------------------------------------------------------------- */
function IntentionRejetModal({ id }: { id: any }) {
  const it = findIntention(id);
  const [motif, setMotif] = useState("");
  if (!it) return <Modal title="Rejeter l'intention de commande">Intention introuvable.</Modal>;
  return (
    <Modal
      title={`Rejeter l'intention de commande — ${it.ref}`}
      footer={<>{cancelBtn}<button className="btn danger" onClick={() => intentionRejeterDGSubmit(id, motif)}>Confirmer le rejet</button></>}
    >
      <Field label="Motif du rejet">
        <textarea className="field-input" rows={3} placeholder="Précisez le motif..." value={motif} onChange={(e) => setMotif(e.target.value)} />
      </Field>
    </Modal>
  );
}
export function intentionRejeterDG(id: any) {
  openModal(<IntentionRejetModal id={id} />);
}
