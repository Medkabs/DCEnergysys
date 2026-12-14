import { scoped, useData } from "@/store/data";
import { PJ } from "@/lib/documents";
import { fmtGNF, fmtLitres, parseLitres } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { Late, TypeTag, statutCommandeLabel } from "@/lib/statuts";
import { EmptyRow, Panel, TableWrap } from "@/components/kit";
import { blReelsTexte } from "@/modules/shared";
import { toast } from "@/lib/ui";
import { controleSeuilsCommande } from "@/store/clientSettings";
import {
  commandeTransporteursBloques, commercialValiderCommande, comptableConfirmerCommandeClient,
  controleValiderCommandeClientVente, controleValiderSeuilDepasse,
  controleViserBC, dgValiderCommandeClient, supprimerCommandeClient,
} from "./actions";
import { openCommandeClientEditModal, openMigrerCommandeModal, openRejectCommandeModal, openSeuilModal } from "./modals";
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
                    <button className="btn gold" onClick={() => commercialValiderCommande(c.id)}>Valider</button>{" "}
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
                    <span className={`tag ${refusee(c.statut) ? "" : "tag-neutral"}`} style={refusee(c.statut) ? { color: "var(--red-dark)", background: "var(--red-bg)" } : undefined}>{statutCommandeLabel(c.statut)}</span>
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

/* ---- Comptable : seuil de créance des commandes clients ---- */
export function ViewComptable_commandesClientsSeuil() {
  const data = useData();
  const list = data.commandesClients.filter((c: any) => c.statut === "attente_comptable_seuil");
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
            <button type="button" className="btn gold sm" onClick={validerTousSousSeuil}>
              Valider d’un coup les {sousSeuil.length} sous seuil
            </button>
            <span className="rowsub">Les dépassements restent à examiner un par un (transmission CI).</span>
          </div>
        ) : null}
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Commande</th><th>Encours</th><th>Reste crédit</th><th>Montant</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={6}>Aucune commande en attente de vérification.</EmptyRow> : null}
              {list.map((c: any) => {
                const cl = data.clients[c.client] || CLIENT_DEFAUT;
                const ctl = controleSeuilsCommande(c);
                const depasse = ctl.depasse;
                const reste = ctl.reste;
                return (
                  <tr key={c.id} style={depasse ? { background: "var(--red-bg)" } : undefined}>
                    <td className="ref">{c.ref}</td>
                    <td><div className="rowtitle">{c.objet}</div><div className="rowsub">{c.client}</div>{ctl.creanceDepassee ? <div className="lateflag">Seuil de créance dépassé</div> : null}{ctl.engagementDepasse ? <div className="lateflag">Seuil d'engagement du client dépassé ({fmtGNF(ctl.seuilEngagement)})</div> : null}</td>
                    <td>{fmtGNF(cl.encours)}</td>
                    <td className="rowsub">{fmtGNF(reste)}</td>
                    <td className="amount">{fmtGNF(c.montant)}</td>
                    <td>
                      {depasse ? (
                        <button className="btn gold sm" onClick={() => openSeuilModal(c.id)}>Transmettre CI</button>
                      ) : (
                        <button className="btn gold sm" onClick={() => comptableConfirmerCommandeClient(c.id)}>OK sous seuil</button>
                      )}
                    </td>
                  </tr>
                );
              })}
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
                  <td className="rowsub">{c.comptableSeuilValidePar}</td>
                  <td className="rowsub">{c.comptableSeuilValideLe || "—"}</td>
                  <td><span className="tag tag-neutral">{statutCommandeLabel(c.statut)}</span></td>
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
        <div className="rowsub" style={{ marginBottom: 10 }}>La Comptabilité ne peut plus confirmer seule une commande qui dépasse le seuil de créance du client — elle doit être validée ici avant de repartir vers les Opérations.</div>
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
                      <button className="btn gold sm" onClick={() => controleValiderSeuilDepasse(c.id)}>Valider</button>{" "}
                      <button className="btn danger sm" onClick={() => openRejectCommandeModal(c.id, "controle_seuil")}>Rejeter</button>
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

/* ---- Contrôle Interne : visa des bons de commande carburant (anti-fraude) ---- */
export function ViewControle_bcAValider() {
  const data = useData();
  const list = scoped<any>(data.commandesClients).filter((c: any) => c.statut === "attente_controle_bc");
  const traitees = scoped<any>(data.commandesClients).filter((c: any) => c.bcVisePar)
    .sort((a: any, b: any) => new Date(b.bcViseLe || 0).getTime() - new Date(a.bcViseLe || 0).getTime()).slice(0, 30);
  return (
    <>
      <Panel title="Bons de commande à viser — carburant (DC Energy)" count={`${list.length} en attente`}>
        <div className="rowsub" style={{ marginBottom: 10 }}>Avant toute prise en charge par les Opérations (et donc toute émission de BL), le Contrôle Interne doit ouvrir le bon de commande joint, vérifier son authenticité et sa cohérence avec la commande saisie, puis le viser. Tant qu'il n'est pas visé, la commande reste bloquée ici et aucun BL ne peut être créé.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Commande</th><th>Client</th><th>Montant</th><th>Bon de commande joint</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={6}>Aucun bon de commande en attente de visa.</EmptyRow> : null}
              {list.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td><div className="rowtitle">{c.objet}</div><div className="rowsub">{c.quantite || ""}{c.destination ? ` · ${c.destination}` : ""}{c.numeroBlBc ? ` · N° BC client ${c.numeroBlBc}` : ""}</div></td>
                  <td className="rowtitle">{c.client}<DelaiCI depuis={c.dateCreation} delai="24h" /></td>
                  <td className="amount">{fmtGNF(c.montant)}</td>
                  <td>{c.pieceJointe ? <Chip value={c.pieceJointe} /> : <AucunDocument />}</td>
                  <td>
                    <button className="btn gold sm" onClick={() => void controleViserBC(c.id)}>Viser</button>{" "}
                    <button className="btn danger sm" onClick={() => openRejectCommandeModal(c.id, "controle_bc")}>Rejeter</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Historique" count={`${traitees.length} bon${pl(traitees.length)} de commande visé${pl(traitees.length)}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Date</th><th>Client</th><th>Bon de commande joint</th><th>Visé par</th></tr></thead>
            <tbody>
              {traitees.length === 0 ? <EmptyRow cols={5}>Aucun historique.</EmptyRow> : null}
              {traitees.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td><td className="rowsub">{c.bcViseLe || "—"}</td><td>{c.client}</td>
                  <td>{c.pieceJointe ? <Chip value={c.pieceJointe} /> : <AucunDocument />}</td>
                  <td className="rowsub">{c.bcVisePar || "—"}</td>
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
                  : c.transporteur === "kourako" ? "Interne (à organiser)" : "—";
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
                        : <button className="btn gold sm" onClick={() => controleValiderCommandeClientVente(c.id)}>Valider</button>}{" "}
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
                  <td><span className="tag tag-neutral">{statutCommandeLabel(c.statut)}</span></td>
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
  const traitees = data.commandesClients.filter((c: any) => c.filiale === FILIALE && (c.statut === "en_cours" || c.statut === "livree") && c.valideParDgDga);
  return (
    <>
      <Panel title="Commandes clients à valider — DC Energy" count={`${list.length} en attente`}>
        <div className="rowsub" style={{ marginBottom: 10 }}>Validées par la Direction Commerciale, la Comptabilité (seuil de créance) puis les Opérations — dernière étape avant livraison. La validation vérifie le stock disponible : si le stock est insuffisant, la commande ne peut pas être validée.</div>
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
                  <td><span className="tag tag-neutral">{statutCommandeLabel(c.statut)}</span></td>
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
                <td><span className="tag tag-neutral">{statutCommandeLabel(c.statut)}</span></td>
                <td>
                  {c.statut === "attente_controle_interne_vente" ? <button className="btn gold sm" onClick={() => openMigrerCommandeModal(c.id)}>Migrer vers le nouveau circuit</button>
                    : c.statut === "attente_dg_final" ? <button className="btn gold sm" onClick={() => dgValiderCommandeClient(c.id)}>Valider</button> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}
