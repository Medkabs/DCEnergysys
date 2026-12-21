import { useState } from "react";
import { scoped, useData } from "@/store/data";
import { PJ } from "@/lib/documents";
import { fmtGNF, fmtLitres, parseLitres } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { Late, TypeTag, statutCommandeLabel, statutTagClass } from "@/lib/statuts";
import { EmptyRow, Panel, TableWrap } from "@/components/kit";
import { blReelsTexte } from "@/modules/shared";
import { toast } from "@/lib/ui";
import { controleSeuilsCommande } from "@/store/clientSettings";
import {
  avancementLivraison,
  commandeTransporteursBloques, commercialValiderCommande, comptableConfirmerCommandeClient,
  controleValiderCommandeClientVente,
  dgValiderCommandeClient, supprimerCommandeClient,
} from "./actions";
import { openSignalerPaiementModal } from "@/modules/comptable/creances";
import { openCommandeClientEditModal, openMigrerCommandeModal, openRejectCommandeModal } from "./modals";
import { VisaLigne } from "@/modules/dg/decisionAck";
import { DelaiCI } from "@/modules/manuel/manuelViews";
import { openCommandeDecisionModal } from "@/modules/dg/dgViews";

const pl = (n: number, s = "s") => (n > 1 ? s : "");
const CLIENT_DEFAUT = { seuilCredit: 100000000, encours: 0 };

function Chip({ value }: { value: any }) {
  return <span className="attachment-chip"><PJ value={value} /></span>;
}
function AucunDocument() {
  return <span className="rowsub" style={{ color: "var(--red-dark)" }}>⚠ Aucun document joint</span>;
}

/* ---- Commercial : commandes clients ---- */
export function ViewCommercial_commandesClients() {
  const data = useData();
  const list = data.commandesClients.filter((c: any) => c.statut === "attente_commercial");
  const traitees = data.commandesClients.filter((c: any) => c.statut !== "attente_commercial");
  const refusee = (s: string) => s === "refusee_bc" || s === "refusee_seuil" || s === "refusee_dg";
  return (
    <>
      <Panel title="Anciennes commandes à valider" count={`${list.length} commande${pl(list.length)}`}>
        <div className="rowsub" style={{ marginBottom: 10 }}>Toute nouvelle commande créée via « Nouvelle commande client » part désormais directement à la Comptabilité — cette liste ne concerne que d'anciens dossiers non encore traités.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Commande</th><th>Type</th><th>Montant</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={5}>Aucune commande en attente de validation.</EmptyRow> : null}
              {list.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td>
                    <div className="rowtitle">{c.objet}</div>
                    <div className="rowsub">{c.client}{c.destination ? ` · ${c.destination}` : ""}{c.numeroBlBc ? ` · N° BL/BC : ${c.numeroBlBc}` : ""}</div>
                    {c.pieceJointe ? <span className="attachment-chip" style={{ marginTop: 4 }}><PJ value={c.pieceJointe} /></span> : null}
                    <Late jours={c.jours} seuil={3} />
                  </td>
                  <td><TypeTag type={c.type} /></td>
                  <td className="amount">{fmtGNF(c.montant)}</td>
                  <td>
                    <button className="btn gold validate-action" onClick={() => commercialValiderCommande(c.id)}>Valider</button>{" "}
                    <button className="btn ghost sm" onClick={() => openCommandeClientEditModal(c.id)}>Modifier</button>{" "}
                    <button className="btn danger sm" onClick={() => openRejectCommandeModal(c.id, "commercial")}>Rejeter</button>{" "}
                    <button className="btn danger sm" onClick={() => supprimerCommandeClient(c.id)}>Supprimer</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Mes commandes clients" count={`${traitees.length} commande${pl(traitees.length)} transmises`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Date</th><th>Client</th><th>N° BC client</th><th>Type</th><th>Montant</th><th>Pièce jointe</th><th>Statut</th><th></th></tr></thead>
            <tbody>
              {traitees.length === 0 ? <EmptyRow cols={9}>Aucune commande transmise pour l'instant.</EmptyRow> : null}
              {traitees.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td className="rowsub">{c.dateCreation || "—"}</td>
                  <td className="rowtitle">{c.client}</td>
                  <td className="rowsub">{c.numeroBlBc || "—"}</td>
                  <td><TypeTag type={c.type} /></td>
                  <td className="amount">{fmtGNF(c.montant)}</td>
                  <td>{c.pieceJointe ? <Chip value={c.pieceJointe} /> : <span className="rowsub">—</span>}</td>
                  <td>
                    <span className={`tag ${statutTagClass(c.statut)}`} style={refusee(c.statut) ? { color: "var(--red-dark)", background: "var(--red-bg)" } : undefined}>{statutCommandeLabel(c.statut)}</span>
                    {(c.statut === "rupture_stock" || refusee(c.statut)) && c.motif ? <div className="rowsub" style={{ color: "var(--red-dark)" }}>{c.motif}</div> : null}
                  </td>
                  <td>
                    {c.statut === "refusee_bc"
                      ? <button className="btn gold sm" onClick={() => openCommandeClientEditModal(c.id)}>Corriger &amp; renvoyer</button>
                      : <button className="btn ghost sm" onClick={() => openCommandeClientEditModal(c.id)}>Modifier</button>}{" "}
                    <button className="btn danger sm" onClick={() => supprimerCommandeClient(c.id)}>Supprimer</button>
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

function LigneSeuilComptable({ commande, client }: { commande: any; client: any }) {
  const ctl = controleSeuilsCommande(commande);
  const depasse = ctl.depasse;
  const [justification, setJustification] = useState(commande.justificationSeuil || "");
  const [saving, setSaving] = useState(false);
  const texte = justification.trim();
  const valider = async () => {
    if (depasse && texte.length < 10) {
      toast("Une justification d'au moins 10 caractères est obligatoire pour valider un dépassement de seuil.");
      return;
    }
    setSaving(true);
    try {
      await comptableConfirmerCommandeClient(commande.id, depasse ? texte : undefined);
    } finally {
      setSaving(false);
    }
  };
  return (
    <tr style={depasse ? { background: "var(--red-bg)" } : undefined}>
      <td className="ref">{commande.ref}</td>
      <td>
        <div className="rowtitle">{commande.objet}</div>
        <div className="rowsub">{commande.client}</div>
        {ctl.creanceDepassee ? <div className="lateflag">Seuil de créance dépassé</div> : null}
        {ctl.engagementDepasse ? <div className="lateflag">Seuil d'engagement du client dépassé ({fmtGNF(ctl.seuilEngagement)})</div> : null}
        {depasse ? (
          <label style={{ display: "block", marginTop: 8 }}>
            <span className="rowsub">Justification du dépassement *</span>
            <textarea
              className="field-input"
              rows={2}
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              placeholder="Obligatoire — 10 caractères minimum"
              required
            />
          </label>
        ) : null}
      </td>
      <td>{fmtGNF(client.encours)}</td>
      <td className="rowsub">{fmtGNF(ctl.reste)}</td>
      <td className="amount">{fmtGNF(commande.montant)}</td>
      <td>
        <div className="flex gap-2">
          <button className="btn gold sm" disabled={saving || (depasse && texte.length < 10)} onClick={() => void valider()}>
            {saving ? "Enregistrement..." : "Valider"}
          </button>
          <button className="btn danger sm" disabled={saving} onClick={() => openRejectCommandeModal(commande.id, "comptable")}>
            Rejeter
          </button>
        </div>
      </td>
    </tr>
  );
}

/* ---- Comptable : seuil de créance des commandes clients ---- */
export function ViewComptable_commandesClientsSeuil() {
  const data = useData();
  const list = data.commandesClients.filter((c: any) => c.statut === "attente_comptable_seuil" || c.statut === "attente_controle_seuil");
  const historique = data.commandesClients.filter((c: any) => c.comptableSeuilValidePar).slice()
    .sort((a: any, b: any) => new Date(b.comptableSeuilValideLe || 0).getTime() - new Date(a.comptableSeuilValideLe || 0).getTime());
  const sousSeuil = list.filter((c: any) => {
    return !controleSeuilsCommande(c).depasse;
  });
  const validerTousSousSeuil = () => {
    if (!sousSeuil.length) { toast("Aucune commande sous le seuil de créance."); return; }
    sousSeuil.forEach((c: any) => comptableConfirmerCommandeClient(c.id));
  };
  return (
    <>
      <Panel title="Commandes clients — vérification du seuil de créance" count={`${list.length} commande${pl(list.length)} validées par le Commercial`}>
        {sousSeuil.length > 0 ? (
          <div className="row wrap" style={{ gap: 8, marginBottom: 12 }}>
            <button type="button" className="btn gold sm validate-action" onClick={validerTousSousSeuil}>
              Valider d’un coup les {sousSeuil.length} sous seuil
            </button>
            <span className="rowsub">Les dépassements restent à examiner un par un, avec justification, puis validation DG/DGA.</span>
          </div>
        ) : null}
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Commande</th><th>Encours</th><th>Reste crédit</th><th>Montant</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={6}>Aucune commande en attente de vérification.</EmptyRow> : null}
              {list.map((c: any) => (
                <LigneSeuilComptable key={c.id} commande={c} client={data.clients[c.client] || CLIENT_DEFAUT} />
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Historique — commandes traitées par la Comptabilité" count={historique.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Commande</th><th>Montant</th><th>Traité par</th><th>Le</th><th>Statut actuel</th></tr></thead>
            <tbody>
              {historique.length === 0 ? <EmptyRow cols={6}>Aucun historique pour l'instant.</EmptyRow> : null}
              {historique.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td><div className="rowtitle">{c.objet}</div><div className="rowsub">{c.client}</div></td>
                  <td className="amount">{fmtGNF(c.montant)}</td>
                  <td className="rowsub">{c.comptableSeuilValidePar}{c.justificationSeuil ? <div>Justification : {c.justificationSeuil}</div> : null}</td>
                  <td className="rowsub">{c.comptableSeuilValideLe || "—"}</td>
                  <td><span className={`tag ${statutTagClass(c.statut)}`}>{statutCommandeLabel(c.statut)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

/* ---- Contrôle Interne : dépassements de seuil ---- */
export function ViewControle_seuilsAValider() {
  const data = useData();
  const list = scoped<any>(data.commandesClients).filter((c: any) => c.statut === "attente_controle_seuil");
  const traitees = scoped<any>(data.commandesClients).filter((c: any) => c.controleSeuilValidePar);
  return (
    <>
      <Panel title="Dépassements de seuil de créance à valider" count={`${list.length} en attente`}>
        <div className="rowsub" style={{ marginBottom: 10 }}>Le Contrôle Interne ne valide plus les dépassements de seuil. La Comptabilité justifie le dépassement, puis le DG/DGA valide.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Commande</th><th>Client</th><th>Encours</th><th>Montant</th><th>Seuil</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={7}>Aucun dépassement en attente.</EmptyRow> : null}
              {list.map((c: any) => {
                const cl = data.clients[c.client] || CLIENT_DEFAUT;
                return (
                  <tr key={c.id}>
                    <td className="ref">{c.ref}</td>
                    <td><div className="rowtitle">{c.objet}</div>{c.pieceJointe ? <span className="attachment-chip" style={{ marginTop: 4 }}><PJ value={c.pieceJointe} /></span> : null}</td>
                    <td className="rowtitle">{c.client}<DelaiCI depuis={c.comptableSeuilValideLe || c.dateCreation} delai="24h" /></td>
                    <td className="amount">{fmtGNF(cl.encours)}</td>
                    <td className="amount">{fmtGNF(c.montant)}</td>
                    <td className="amount">{fmtGNF(cl.seuilCredit)}</td>
                    <td>
                      <span className="rowsub">En attente de justification Comptabilité</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Historique" count={`${traitees.length} dépassement${pl(traitees.length)} validé${pl(traitees.length)}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Date</th><th>Client</th><th>Validé par</th></tr></thead>
            <tbody>
              {traitees.length === 0 ? <EmptyRow cols={4}>Aucun historique.</EmptyRow> : null}
              {traitees.map((c: any) => (
                <tr key={c.id}><td className="ref">{c.ref}</td><td className="rowsub">{c.controleSeuilValideLe || "—"}</td><td>{c.client}</td><td className="rowsub">{c.controleSeuilValidePar || "—"}</td></tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

/* ---- Contrôle Interne : consultation des bons de commande ---- */
export function ViewControle_bcAValider() {
  const data = useData();
  const commandes = scoped<any>(data.commandesClients)
    .sort(
      (a: any, b: any) =>
        new Date(b.dateCreation || 0).getTime() -
        new Date(a.dateCreation || 0).getTime()
    );

  return (
    <>
      <Panel
        title="Consultation des commandes — DC Energy"
        count={`${commandes.length} commande${pl(commandes.length)}`}
      >
        <div className="rowsub" style={{ marginBottom: 10 }}>
          Consultation uniquement : le Contrôle Interne peut examiner les
          commandes de sa filiale, leurs pièces jointes et les informations associées.
          Aucun visa, rejet ou blocage n'est effectué depuis cette section.
        </div>

        <TableWrap>
          <table>
            <thead>
              <tr>
                <th>Référence</th>
                <th>Commande</th>
                <th>Client</th>
                <th>Montant</th>
                <th>Date</th>
                <th>Bon de commande joint</th>
                <th>Statut</th>
                <th>Visa historique</th>
              </tr>
            </thead>

            <tbody>
              {commandes.length === 0 ? (
                <EmptyRow cols={8}>
                  Aucun bon de commande disponible.
                </EmptyRow>
              ) : null}

              {commandes.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>

                  <td>
                    <div className="rowtitle">{c.objet}</div>
                    <div className="rowsub">
                      {c.quantite || ""}
                      {c.destination ? ` · ${c.destination}` : ""}
                      {c.numeroBlBc
                        ? ` · N° BC client ${c.numeroBlBc}`
                        : ""}
                    </div>
                  </td>

                  <td className="rowtitle">{c.client}</td>

                  <td className="amount">{fmtGNF(c.montant)}</td>

                  <td className="rowsub">
                    {c.dateCreation || "—"}
                  </td>

                  <td>
                    {c.pieceJointe ? (
                      <Chip value={c.pieceJointe} />
                    ) : (
                      <AucunDocument />
                    )}
                  </td>

                  <td className="rowsub">{c.statut || "—"}</td>

                  <td className="rowsub">
                    {c.bcVisePar
                      ? `${c.bcVisePar} · ${c.bcViseLe || "—"}`
                      : "Aucun visa enregistré"}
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

/* ---- Contrôle Interne : commandes clients (vente) — anciens dossiers ---- */
export function ViewControle_commandesClientsAValider() {
  const data = useData();
  const list = data.commandesClients.filter((c: any) => c.filiale === FILIALE && c.statut === "attente_controle_interne_vente");
  const traitees = data.commandesClients.filter((c: any) => c.filiale === FILIALE && ["attente_dg_final", "en_cours", "livree"].includes(c.statut) && c.controleValidePar);
  return (
    <>
      <Panel title="Commandes clients à contrôler — DC Energy" count={`${list.length} en attente`}>
        <div className="rowsub" style={{ marginBottom: 10 }}>Prises en charge par les Opérations — à vérifier avant transmission au DG/DGA pour validation finale : conformité du bon de commande joint, cohérence de la destination/du régime, et quitus fiscal des transporteurs assignés.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Commande</th><th>Équipe</th><th>Bon de commande</th><th>Transport</th><th>Montant</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={7}>Aucune commande en attente de contrôle.</EmptyRow> : null}
              {list.map((c: any) => {
                const bloques = commandeTransporteursBloques(c);
                const transport = c.transporteur === "enregistre" ? (c.transporteursNoms || []).join(", ")
                  : c.transporteur === "client" ? `${c.chauffeur || "—"} (client)`
                  : c.transporteur === "interne" ? "Interne (à organiser)" : "—";
                return (
                  <tr key={c.id}>
                    <td className="ref">{c.ref}</td>
                    <td><div className="rowtitle">{c.objet}</div><div className="rowsub">{c.client}{c.destination ? ` · ${c.destination}` : ""}{c.regime ? ` · régime ${c.regime}` : ""}</div></td>
                    <td>{c.equipe || "—"}</td>
                    <td>{c.pieceJointe ? <Chip value={c.pieceJointe} /> : <span style={{ color: "var(--red-dark)", fontWeight: 700 }}>Manquant</span>}</td>
                    <td>{transport}{bloques.length > 0 ? <div className="lateflag">Quitus fiscal expiré : {bloques.join(", ")}</div> : null}</td>
                    <td className="amount">{fmtGNF(c.montant)}</td>
                    <td>
                      {bloques.length > 0
                        ? <button className="btn ghost sm" disabled title="Transporteur bloqué — quitus fiscal expiré">Bloqué</button>
                        : <button className="btn gold sm validate-action" onClick={() => controleValiderCommandeClientVente(c.id)}>Valider</button>}{" "}
                      <button className="btn danger sm" onClick={() => openRejectCommandeModal(c.id, "controle")}>Rejeter</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Historique" count={`${traitees.length} commande${pl(traitees.length)} vérifiées`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Date</th><th>Client</th><th>Vérifiée par</th><th>Statut</th></tr></thead>
            <tbody>
              {traitees.length === 0 ? <EmptyRow cols={5}>Aucun historique pour l'instant.</EmptyRow> : null}
              {traitees.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td><td className="rowsub">{c.dateCreation || "—"}</td><td>{c.client}</td>
                  <td className="rowsub">{c.controleValidePar || "—"}</td>
                  <td><span className={`tag ${statutTagClass(c.statut)}`}>{statutCommandeLabel(c.statut)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

/* ---- DG : validation finale des commandes clients ---- */
export function ViewDG_commandesAValider() {
  const data = useData();
  const list = data.commandesClients.filter((c: any) => c.filiale === FILIALE && c.statut === "attente_dg_final");
  const traitees = data.commandesClients.filter((c: any) => c.filiale === FILIALE && (c.statut === "attente_operations" || c.statut === "en_cours" || c.statut === "livree") && c.valideParDgDga);
  return (
    <>
      <Panel title="Commandes clients à valider — DC Energy" count={`${list.length} en attente`}>
        <div className="rowsub" style={{ marginBottom: 10 }}>Bon de commande saisi par le Commercial et seuil vérifié par la Comptabilité. La validation d’un seul DG suffit. Elle est bloquée si le stock est insuffisant. La commande part ensuite aux Opérations.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Commande</th><th>Équipe</th><th>Quantité demandée</th><th>Stock disponible</th><th>Montant</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={7}>Aucune commande en attente de validation.</EmptyRow> : null}
              {list.map((c: any) => {
                const estCarburant = c.type === "produit" && c.produitCarburant;
                const demande = estCarburant ? parseLitres(c.quantite) : 0;
                const dispo = estCarburant ? data.stockCarburant[c.produitCarburant] || 0 : 0;
                const stockSuffisant = !estCarburant || dispo >= demande;
                return (
                  <tr key={c.id}>
                    <td className="ref">{c.ref}</td>
                    <td>
                      <div className="rowtitle">{c.objet}</div>
                      <div className="rowsub">{c.client}{c.destination ? ` · ${c.destination}` : ""}{c.numeroBlBc ? ` · N° BC client : ${c.numeroBlBc}` : ""}</div>
                      <div className="rowsub">N° BL réel : {blReelsTexte(c) || "—"}</div>
                      <div className="rowsub">{c.dateCreation || "—"}</div>
                      {c.justificationSeuil ? <div className="rowsub">Justification du dépassement : {c.justificationSeuil}</div> : null}
                      <VisaLigne row={c} />
                    </td>
                    <td>{c.equipe || "—"}</td>
                    <td className="amount">{estCarburant ? fmtLitres(demande) : "—"}</td>
                    <td>{estCarburant ? <span style={{ color: stockSuffisant ? "var(--green-dark)" : "var(--red-dark)", fontWeight: 700 }}>{fmtLitres(dispo)} {c.produitCarburant}</span> : "—"}</td>
                    <td className="amount">{fmtGNF(c.montant)}</td>
                    <td>
                      <div className="decision-actions">
                        <button type="button" className="btn gold sm" onClick={() => openCommandeDecisionModal(c.id)}>Examiner</button>
                        <button type="button" className="btn danger sm" onClick={() => openRejectCommandeModal(c.id, "dg")}>Rejeter</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Historique" count={`${traitees.length} commande${pl(traitees.length)} validées`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Date</th><th>N° BL réel</th><th>N° BC client</th><th>Client</th><th>Validée par</th><th>Statut</th></tr></thead>
            <tbody>
              {traitees.length === 0 ? <EmptyRow cols={7}>Aucun historique pour l'instant.</EmptyRow> : null}
              {traitees.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td><td className="rowsub">{c.dateCreation || "—"}</td><td className="rowsub">{blReelsTexte(c) || "—"}</td>
                  <td className="rowsub">{c.numeroBlBc || "—"}</td><td>{c.client}</td><td className="rowsub">{c.valideParDgDga || "—"}</td>
                  <td><span className={`tag ${statutTagClass(c.statut)}`}>{statutCommandeLabel(c.statut)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

/* ---- DG : vue d'ensemble des commandes clients ---- */
export function ViewDG_commandesVueEnsemble() {
  const data = useData();
  const list = data.commandesClients.filter((c: any) => c.filiale === FILIALE).slice().reverse();
  return (
    <Panel title="Vue d'ensemble — Commandes clients DC Energy" count={`${list.length} commande${pl(list.length)}, toutes étapes confondues`}>
      <div className="rowsub" style={{ marginBottom: 12 }}>Toutes les commandes carburant DC Energy, quel que soit leur statut — pour repérer un dossier bloqué sans avoir besoin de sa référence.</div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Date</th><th>N° BL réel</th><th>Client</th><th>Objet</th><th>N° BC client</th><th>Équipe</th><th>Montant</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={10}>Aucune commande enregistrée pour DC Energy.</EmptyRow> : null}
            {list.map((c: any) => (
              <tr key={c.id}>
                <td className="ref">{c.ref}</td>
                <td className="rowsub">{c.dateCreation || "—"}</td>
                <td className="rowsub">{blReelsTexte(c) || "—"}</td>
                <td className="rowtitle">{c.client}</td>
                <td className="rowsub">{c.objet}</td>
                <td className="rowsub">{c.numeroBlBc || "—"}</td>
                <td className="rowsub">{c.equipe || "—"}</td>
                <td className="amount">{fmtGNF(c.montant)}</td>
                <td><span className={`tag ${statutTagClass(c.statut)}`}>{statutCommandeLabel(c.statut)}</span></td>
                <td>
                  {c.statut === "attente_controle_interne_vente" ? <button className="btn gold sm" onClick={() => openMigrerCommandeModal(c.id)}>Migrer vers le nouveau circuit</button>
                    : c.statut === "attente_dg_final" ? <button className="btn gold sm validate-action" onClick={() => dgValiderCommandeClient(c.id)}>Valider</button> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/* ---- Commercial : commandes livrées, saisie des paiements ---- */
export function ViewCommercial_commandesEnCours() {
  const data = useData();
  const list = data.commandesClients.filter((c: any) => {
    const av = avancementLivraison(c);
    return c.statut === "livree" || av.citernesLivrees > 0;
  });
  return (
    <Panel title="Commandes en cours" count={`${list.length} commande${pl(list.length)} livrée${pl(list.length)} ou partiellement livrée${pl(list.length)}`}>
      <div className="rowsub" style={{ marginBottom: 10 }}>Une fois la livraison déclarée par les Opérations, la commande apparaît ici. Le responsable commercial enregistre le ou les chèques reçus et joint la preuve physique. Le paiement peut être partiel. La Comptabilité valide ensuite l’encaissement après rapprochement bancaire.</div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Client</th><th>Livré</th><th>Factures</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={5}>Aucune commande livrée en attente de paiement.</EmptyRow> : null}
            {list.map((c: any) => {
              const av = avancementLivraison(c);
              const refsBl = new Set((c.citernes || []).flatMap((ct: any) => [ct.ref, ct.numeroBLReel, ct.factureClientRef].filter(Boolean)));
              if (c.factureClientRef) refsBl.add(c.factureClientRef);
              const factures = (data.creances || []).filter((cr: any) => cr.produit !== "Transport" && (refsBl.has(cr.ref) || refsBl.has(cr.blRef) || cr.blRef === c.ref));
              return (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td>
                    <div className="rowtitle">{c.client}</div>
                    <div className="rowsub">{c.objet}</div>
                  </td>
                  <td className="rowsub">
                    {av.commandee > 0 ? `${av.livree.toLocaleString("fr-FR")} / ${av.commandee.toLocaleString("fr-FR")} L` : "—"}
                    <div>{av.citernesLivrees} citerne{pl(av.citernesLivrees)} livrée{pl(av.citernesLivrees)}</div>
                  </td>
                  <td>
                    {factures.length === 0 ? <span className="rowsub">Facture en cours de génération</span> : factures.map((cr: any) => {
                      const reste = Math.max(0, (Number(cr.montant) || 0) - (Number(cr.montantEncaisse) || 0));
                      const encaissee = cr.statut === "encaissee";
                      return (
                        <div key={cr.ref} style={{ marginBottom: 6 }}>
                          <div className="rowtitle">Facture client {cr.ref} · {fmtGNF(cr.montant)}</div>
                          <div className="rowsub">{encaissee ? "Encaissée" : cr.paiementSignaleAt ? `Chèques enregistrés · ${fmtGNF(cr.montantPaiementSignale || 0)} — en attente Comptable` : `Reste ${fmtGNF(reste)}`}</div>
                        </div>
                      );
                    })}
                  </td>
                  <td>
                    {factures.filter((cr: any) => cr.statut !== "encaissee" && !cr.paiementSignaleAt && (Number(cr.montant) || 0) > (Number(cr.montantEncaisse) || 0)).map((cr: any) => (
                      <button key={cr.ref} className="btn gold sm" style={{ marginBottom: 4 }} onClick={() => openSignalerPaiementModal(cr.ref)}>
                        Enregistrer les chèques
                      </button>
                    ))}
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
