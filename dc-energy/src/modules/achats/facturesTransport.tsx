import { useState } from "react";
import { DATA, commit, useData, scoped } from "@/store/data";
import { currentPerson } from "@/store/session";
import { dbInsert, nextRefFrais } from "@/lib/db";
import { Modal, closeModal, openModal, toast } from "@/lib/ui";
import { PJ } from "@/lib/documents";
import { fmtGNF, uid } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { statutLabel } from "@/lib/statuts";
import { EmptyRow, FileDrop, Panel, TableWrap } from "@/components/kit";

function paiementDeFacture(ref: string) {
  return (DATA.paiements || []).find((p: any) => p.dossierRef === ref);
}

function facturesTransportAchats() {
  return scoped(DATA.facturesTransport || []);
}

export function facturesTransportEnAttenteAchats(): any[] {
  return facturesTransportAchats().filter((f: any) => !paiementDeFacture(f.ref));
}

function TransmettrePaiementTransportModal({ factureRef }: { factureRef: string }) {
  useData();
  const f = (DATA.facturesTransport || []).find((x: any) => x.ref === factureRef);
  const [facturePhysique, setFacturePhysique] = useState("");
  const [saving, setSaving] = useState(false);
  if (!f) return null;

  const transmettre = async () => {
    if (!facturePhysique) { toast("La facture du transporteur est obligatoire."); return; }
    if (paiementDeFacture(f.ref)) { toast(`${f.ref} est déjà transmise pour paiement.`); closeModal(); return; }
    setSaving(true);
    const apRef = await nextRefFrais("autorisations_paiement", "AP-2026-", DATA.paiements);
    const piecesJointes = [{ nom: "Facture transporteur", fichier: facturePhysique }];
    const newAP: any = {
      id: uid("p"), ref: apRef, dossierRef: f.ref, fournisseur: f.transporteur || "Transporteur", filiale: f.filiale || FILIALE,
      categorie: f.categorie || "transport", montant: f.montant, statut: "attente_controle_interne", jours: 0, ecart: false,
      motif: `Règlement facture transport ${f.ref} — BL ${f.blRef || "—"}`, piecesJointes, emisPar: currentPerson(),
    };
    const inserted = await dbInsert("autorisations_paiement", {
      ref: apRef, dossier_ref: f.ref, fournisseur: newAP.fournisseur, filiale: newAP.filiale, categorie: newAP.categorie,
      montant: newAP.montant, statut: "attente_controle_interne", jours: 0, ecart: false, motif: newAP.motif,
      pieces_jointes: piecesJointes, emis_par: newAP.emisPar,
    });
    setSaving(false);
    if (!inserted) {
      toast(`Échec de la transmission de ${f.ref} pour paiement.`);
      return;
    }
    newAP.id = inserted.id;
    DATA.paiements = DATA.paiements || [];
    DATA.paiements.push(newAP);
    closeModal();
    commit();
    toast(`${f.ref} transmise pour paiement — autorisation ${apRef} envoyée au Contrôle Interne.`);
  };

  return (
    <Modal
      title={`Facture transport fournisseur — ${f.ref}`}
      sub={`${f.transporteur || "Transporteur"} · ${fmtGNF(f.montant)} · BL ${f.blRef || "—"}`}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={saving || !facturePhysique} onClick={() => void transmettre()}>
          {saving ? "Transmission..." : "Transmettre pour paiement"}
        </button>
      </>}
    >
      <div className="rowsub" style={{ marginBottom: 12 }}>
        Cette facture fournisseur attend son paiement chez les Achats. Le transport n'est pas facturé au client. Joignez la facture du transporteur, puis transmettez-la au circuit de paiement.
      </div>
      <div className="field-label">Facture du transporteur <span style={{ color: "var(--red)" }}>*</span></div>
      <FileDrop
        folder="pieces-facture-transport"
        value={facturePhysique}
        label={facturePhysique ? "Remplacer la facture du transporteur" : "Joindre la facture du transporteur"}
        onChange={(stored) => setFacturePhysique(stored)}
      />
      {facturePhysique ? <div className="rowsub" style={{ marginTop: 8 }}><PJ value={facturePhysique} /></div> : null}
    </Modal>
  );
}

export function ViewAchats_facturesTransport() {
  const data = useData();
  const list = scoped(data.facturesTransport || []);
  const attente = list.filter((f: any) => !paiementDeFacture(f.ref));
  return (
    <>
      <Panel
        title="Factures transport fournisseurs"
        count={`${attente.length} en attente de paiement`}
        sub="Générées à la livraison. Chaque facture transport est une facture fournisseur : elle attend ici d’être payée, et reste visible par le Comptable. Le transport n’est pas facturé au client. Joignez la facture du transporteur, puis transmettez-la pour paiement."
      >
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>BL</th><th>Client</th><th>Transporteur</th><th>Destination</th><th>Montant</th><th>État</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={8}>Aucune facture transport fournisseur.</EmptyRow> : null}
              {list.map((f: any) => {
                const paiement = paiementDeFacture(f.ref);
                return (
                  <tr key={f.id || f.ref}>
                    <td className="ref">{f.ref}</td>
                    <td className="rowsub">{f.blRef || "—"}</td>
                    <td className="rowtitle">{f.client || "—"}</td>
                    <td>{f.transporteur || "—"}</td>
                    <td className="rowsub">{f.destination || "—"}</td>
                    <td className="amount">{fmtGNF(f.montant)}</td>
                    <td>
                      {paiement
                        ? <span className="tag tag-neutral">{paiement.statut === "payee" ? "Payée" : statutLabel(paiement.statut)}</span>
                        : <span className="tag" style={{ color: "var(--gold2-dark)", background: "var(--gold2-bg)" }}>En attente de paiement</span>}
                    </td>
                    <td>
                      {!paiement ? (
                        <button className="btn gold sm" onClick={() => openModal(<TransmettrePaiementTransportModal factureRef={f.ref} />)}>
                          Traiter le paiement
                        </button>
                      ) : paiement.statut === "payee" ? "—" : <span className="rowsub">{paiement.ref}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}
