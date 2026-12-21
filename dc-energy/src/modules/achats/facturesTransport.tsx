import { useRef, useState } from "react";
import { DATA, commit, useData, scoped } from "@/store/data";
import { currentPerson } from "@/store/session";
import { sb } from "@/lib/db";
import { Modal, closeModal, openModal, toast } from "@/lib/ui";
import { printHtml } from "@/lib/documents";
import { escapeHtml, fmtGNF, fmtGNF2 } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { statutLabel } from "@/lib/statuts";
import { EmptyRow, FileDrop, Panel, TableWrap } from "@/components/kit";

export function imprimerFactureTransport(ref: string) {
  const f = (DATA.facturesTransport || []).find((x: any) => x.ref === ref);
  if (!f) return;
  const e = escapeHtml;
  printHtml(`
    <html><head><meta charset="utf-8"><title>${e(f.ref)}</title>
    <style>
      body{font-family:Arial,sans-serif;padding:50px;color:#111;}
      .entete{text-align:center;margin-bottom:30px;}
      h1{font-size:18px;text-transform:uppercase;}
      table{width:100%;border-collapse:collapse;margin-top:20px;}
      td,th{padding:8px;border:1px solid #ccc;font-size:13px;text-align:left;}
      .total{font-weight:bold;background:#f5f5f5;}
    </style></head>
    <body>
      <div class="entete"><h1>Facture Transport fournisseur — ${e(f.ref)}</h1><div>DC Energy</div><div>Facture fournisseur. Le transport n'est pas facturé au client.</div></div>
      <table>
        <tr><td><b>BL correspondant</b></td><td>${e(f.blRef)}</td></tr>
        <tr><td><b>Client</b></td><td>${e(f.client)}</td></tr>
        <tr><td><b>Transporteur</b></td><td>${e(f.transporteur)}</td></tr>
        <tr><td><b>Destination</b></td><td>${e(f.destination || "—")}</td></tr>
        <tr><td><b>Quantité</b></td><td>${f.quantite ? Number(f.quantite).toLocaleString("fr-FR") + " L" : "—"}</td></tr>
        <tr><td><b>Prix / litre</b></td><td>${f.prixLitre ? fmtGNF2(f.prixLitre) : "—"}</td></tr>
        <tr class="total"><td><b>Montant total</b></td><td>${fmtGNF(f.montant)}</td></tr>
      </table>
    </body></html>`);
}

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
  const transmissionLock = useRef(false);
  if (!f) return null;

  const transmettre = async () => {
    if (saving || transmissionLock.current) return;
    transmissionLock.current = true;
    setSaving(true);
    let closeAfterSubmit = false;

    try {
      if (!facturePhysique) {
        toast("La facture du transporteur est obligatoire.");
        return;
      }

      if (paiementDeFacture(f.ref)) {
        toast(`${f.ref} est déjà transmise pour paiement.`);
        closeAfterSubmit = true;
        return;
      }

      const piecesJointes = [
        { nom: "Facture transporteur", fichier: facturePhysique },
      ];
      const { data, error } = await sb.rpc(
        "creer_autorisation_paiement_transport_atomique",
        {
          p_autorisation: {
            dossier_ref: f.ref,
            fournisseur: f.transporteur || "Transporteur",
            filiale: f.filiale || FILIALE,
            categorie: f.categorie || "transport",
            montant: f.montant,
            motif: `Règlement facture transport ${f.ref} — BL ${f.blRef || "—"}`,
            pieces_jointes: piecesJointes,
            emis_par: currentPerson(),
          },
        }
      );

      if (error) {
        console.error("[transmettreFactureTransport]", error);
        toast(`Échec de la transmission de ${f.ref} pour paiement : ${error.message}`);
        return;
      }

      const saved = data?.autorisation;
      if (!saved?.id || !saved?.ref) {
        console.error("[transmettreFactureTransport] Invalid RPC response:", data);
        toast(`La transmission de ${f.ref} n'a pas été confirmée par la base.`);
        return;
      }

      const newAP: any = {
        id: saved.id,
        ref: saved.ref,
        dossierRef: saved.dossier_ref,
        fournisseur: saved.fournisseur,
        filiale: saved.filiale,
        categorie: saved.categorie,
        montant: Number(saved.montant),
        statut: saved.statut,
        jours: Number(saved.jours || 0),
        ecart: Number(saved.ecart || 0),
        motif: saved.motif,
        piecesJointes: saved.pieces_jointes || piecesJointes,
        emisPar: saved.emis_par,
      };

      DATA.paiements = DATA.paiements || [];
      const existingIndex = DATA.paiements.findIndex(
        (paiement: any) => paiement.id === newAP.id
      );
      if (existingIndex >= 0) DATA.paiements[existingIndex] = newAP;
      else DATA.paiements.push(newAP);

      commit();
      closeAfterSubmit = true;
      toast(
        data.created
          ? `${f.ref} transmise pour paiement — autorisation ${newAP.ref} envoyée au Contrôle Interne.`
          : `${f.ref} était déjà transmise — autorisation ${newAP.ref}.`
      );
    } catch (error) {
      console.error("[transmettreFactureTransport]", error);
      toast(`Échec de la transmission de ${f.ref} pour paiement.`);
    } finally {
      transmissionLock.current = false;
      setSaving(false);
      if (closeAfterSubmit) closeModal();
    }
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
                        ? <span className={`tag ${paiement.statut === "payee" ? "tag-complete" : "tag-neutral"}`}>{paiement.statut === "payee" ? "Payée" : statutLabel(paiement.statut)}</span>
                        : <span className="tag" style={{ color: "var(--gold2-dark)", background: "var(--gold2-bg)" }}>En attente de paiement</span>}
                    </td>
                    <td>
                      <button className="btn ghost sm" onClick={() => imprimerFactureTransport(f.ref)}>Imprimer</button>
                      {!paiement ? (
                        <button className="btn gold sm" onClick={() => openModal(<TransmettrePaiementTransportModal factureRef={f.ref} />)}>
                          Traiter le paiement
                        </button>
                      ) : paiement.statut === "payee" ? null : <span className="rowsub">{paiement.ref}</span>}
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
