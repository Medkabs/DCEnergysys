import { useState } from "react";
import { DATA, commit, scoped, useData } from "@/store/data";
import { dbUpdate } from "@/lib/db";
import { Modal, closeModal, openModal, toast } from "@/lib/ui";
import { PJ, uploadAttachment, ACCEPT_DOCUMENTS } from "@/lib/documents";
import { fmtGNF } from "@/lib/format";
import { Empty, Panel, TableWrap } from "@/components/kit";

const lbl12 = { fontSize: 12, color: "var(--text-2)", fontWeight: 600 } as const;

function DemanderJustificatifAchatsModal({ id, type }: { id: any; type?: string }) {
  const [txt, setTxt] = useState("");
  const confirm = () => {
    const commentaire = txt.trim();
    if (type === "decaissement") comptableDemanderJustificatifAchatsDecaissement(id, commentaire);
    else comptableDemanderJustificatifAchats(id, commentaire);
  };
  return (
    <Modal
      title="Demander la facture aux Achats"
      sub="Le dossier repart vers la Direction des Achats pour qu'ils joignent la pièce manquante, puis te le renvoient pour reprendre le circuit normal."
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" onClick={confirm}>Envoyer aux Achats</button></>}
    >
      <label style={lbl12}>Précision pour les Achats (optionnel)</label>
      <textarea className="field-input" rows={3} placeholder="Ex : il manque la facture définitive du fournisseur..." value={txt} onChange={(e) => setTxt(e.target.value)} />
    </Modal>
  );
}

export function openDemanderJustificatifAchatsModal(id: any, type?: string) {
  openModal(<DemanderJustificatifAchatsModal id={id} type={type} />);
}

export function comptableDemanderJustificatifAchats(id: any, commentaire?: string) {
  const p = (DATA.paiements || []).find((x: any) => x.id === id);
  if (!p) return;
  const prev = { statut: p.statut, commentaireComptable: p.commentaireComptable, jours: p.jours };
  p.commentaireComptable = commentaire || p.motif || null;
  p.statut = "attente_achats_justificatif"; p.jours = 0;
  closeModal();
  toast(`${p.ref} transmise aux Achats pour joindre la facture manquante.`);
  commit();
  dbUpdate("autorisations_paiement", p.ref, { statut: p.statut, jours: p.jours, commentaire_comptable: p.commentaireComptable }).then((ok) => {
    if (!ok) { Object.assign(p, prev); toast(`Échec — le renvoi de ${p.ref} aux Achats n'a pas été enregistré, réessaie.`); commit(); }
  });
}

export function comptableDemanderJustificatifAchatsDecaissement(id: any, commentaire?: string) {
  const d = (DATA.decaissements || []).find((x: any) => x.id === id);
  if (!d) return;
  const prev = { statut: d.statut, motif: d.motif, jours: d.jours };
  // The existing "motif" column carries the request to Achats; it is cleared when Achats send the file back.
  d.motif = commentaire || d.motif || "Facture manquante — transmis aux Achats pour complément.";
  d.statut = "attente_achats_justificatif"; d.jours = 0;
  closeModal();
  toast(`${d.ref} transmis aux Achats pour joindre la facture manquante.`);
  commit();
  dbUpdate("decaissements", d.ref, { statut: d.statut, jours: d.jours, motif: d.motif }).then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(`Échec — le renvoi de ${d.ref} aux Achats n'a pas été enregistré, réessaie.`); commit(); }
  });
}

function AchatsJoindreJustificatifModal({ id, type }: { id: any; type?: string }) {
  useData();
  const p = type === "decaissement" ? (DATA.decaissements || []).find((x: any) => x.id === id) : (DATA.paiements || []).find((x: any) => x.id === id);
  const [fichier, setFichier] = useState<any>(null);
  const [uploading, setUploading] = useState(false);
  const [txt, setTxt] = useState("");
  if (!p) return null;
  const confirm = () => {
    const commentaire = txt.trim();
    if (type === "decaissement") achatsJoindreJustificatifDecaissement(id, fichier, commentaire);
    else achatsJoindreJustificatif(id, fichier, commentaire);
  };
  return (
    <Modal
      title={`Joindre la facture — ${p.ref}`}
      sub={`${type === "decaissement" ? p.objet : p.fournisseur} · ${fmtGNF(p.montant)}`}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" disabled={uploading} onClick={confirm}>Renvoyer à la Comptabilité</button></>}
    >
      <div className="alert-item" style={{ border: "1px solid var(--gray-100)", borderRadius: 8, padding: 10, marginBottom: 12, background: "var(--gray-50)" }}>
        <div>
          <div className="tt">Demande de la Comptabilité</div>
          <div className="ds">{(type === "decaissement" ? p.motif : p.commentaireComptable) || "—"}</div>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "6px 0 16px", flexWrap: "wrap" }}>
        <label className="btn ghost sm" style={{ cursor: "pointer", margin: 0 }}>
          {uploading ? "Envoi..." : fichier ? "Remplacer le fichier" : "Joindre la facture"}
          <input type="file" accept={ACCEPT_DOCUMENTS} style={{ display: "none" }} disabled={uploading} onChange={async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            setUploading(true);
            setFichier(await uploadAttachment(file, "autorisations-paiement"));
            setUploading(false);
          }} />
        </label>
        {fichier ? <span className="rowsub"><PJ value={fichier} /></span> : <span className="rowsub" style={{ color: "var(--red-dark)" }}>Aucune pièce jointe</span>}
      </div>
      <label style={lbl12}>Commentaire pour la Comptabilité (optionnel)</label>
      <textarea className="field-input" rows={2} placeholder="Ex : facture définitive jointe." value={txt} onChange={(e) => setTxt(e.target.value)} />
    </Modal>
  );
}

export function openAchatsJoindreJustificatifModal(id: any, type?: string) {
  const p = type === "decaissement" ? (DATA.decaissements || []).find((x: any) => x.id === id) : (DATA.paiements || []).find((x: any) => x.id === id);
  if (!p) return;
  openModal(<AchatsJoindreJustificatifModal id={id} type={type} />);
}

export function achatsJoindreJustificatif(id: any, nouvellePiece: any, commentaire?: string) {
  const p = (DATA.paiements || []).find((x: any) => x.id === id);
  if (!p) return;
  const prev = { piecesJointes: p.piecesJointes, commentaireComptable: p.commentaireComptable, statut: p.statut, jours: p.jours, motif: p.motif };
  if (nouvellePiece) p.piecesJointes = [...(p.piecesJointes || []), { nom: "Facture (Achats)", fichier: nouvellePiece }];
  p.commentaireComptable = commentaire || null;
  p.statut = "attente_comptable"; p.motif = null; p.jours = 0;
  closeModal();
  toast(`${p.ref} — facture jointe, renvoyée à la Comptabilité.`);
  commit();
  dbUpdate("autorisations_paiement", p.ref, { statut: p.statut, jours: p.jours, motif: p.motif, pieces_jointes: p.piecesJointes, commentaire_comptable: p.commentaireComptable }).then((ok) => {
    if (!ok) { Object.assign(p, prev); toast(`Échec — l'envoi de la facture pour ${p.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

export function achatsJoindreJustificatifDecaissement(id: any, nouvellePiece: any, commentaire?: string) {
  const d = (DATA.decaissements || []).find((x: any) => x.id === id);
  if (!d) return;
  const prev = { pieceJointe: d.pieceJointe, statut: d.statut, jours: d.jours, motif: d.motif };
  if (nouvellePiece) d.pieceJointe = nouvellePiece;
  d.statut = "attente_comptable"; d.motif = commentaire || null; d.jours = 0;
  closeModal();
  toast(`${d.ref} — facture jointe, renvoyé à la Comptabilité.`);
  commit();
  dbUpdate("decaissements", d.ref, { statut: d.statut, jours: d.jours, motif: d.motif, piece_jointe: d.pieceJointe }).then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(`Échec — l'envoi de la facture pour ${d.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
}

export function ViewAchats_paiementsJustificatif() {
  const data = useData();
  const paiements = scoped(data.paiements || []).filter((p: any) => p.statut === "attente_achats_justificatif");
  const decaissements = scoped(data.decaissements || []).filter((d: any) => d.statut === "attente_achats_justificatif");
  return (
    <>
      <Panel title="Autorisations de paiement — facture à joindre" count={`${paiements.length} en attente`}>
        <div className="rowsub" style={{ marginBottom: 12 }}>Renvoyées par la Comptabilité : la pièce justificative manquante (souvent la facture définitive) doit être fournie par les Achats avant que le dossier ne reprenne son circuit normal.</div>
        {paiements.length === 0 ? <Empty>Aucune autorisation de paiement en attente de facture.</Empty> : null}
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Dossier</th><th>Fournisseur</th><th>Montant</th><th>Demande de la Comptabilité</th><th></th></tr></thead>
            <tbody>
              {paiements.map((p: any) => (
                <tr key={p.id}>
                  <td className="ref">{p.ref}</td>
                  <td className="rowsub">{p.dossierRef || "—"}</td>
                  <td className="rowtitle">{p.fournisseur}</td>
                  <td className="amount">{fmtGNF(p.montant)}</td>
                  <td className="rowsub">{p.commentaireComptable || "—"}</td>
                  <td><button className="btn gold sm" onClick={() => openAchatsJoindreJustificatifModal(p.id, "paiement")}>Joindre la facture</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Décaissements — facture à joindre" count={`${decaissements.length} en attente`}>
        {decaissements.length === 0 ? <Empty>Aucun décaissement en attente de facture.</Empty> : null}
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Objet</th><th>Montant</th><th>Demande de la Comptabilité</th><th></th></tr></thead>
            <tbody>
              {decaissements.map((d: any) => (
                <tr key={d.id}>
                  <td className="ref">{d.ref}</td>
                  <td className="rowtitle">{d.objet}</td>
                  <td className="amount">{fmtGNF(d.montant)}</td>
                  <td className="rowsub">{d.motif || "—"}</td>
                  <td><button className="btn gold sm" onClick={() => openAchatsJoindreJustificatifModal(d.id, "decaissement")}>Joindre la facture</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}
