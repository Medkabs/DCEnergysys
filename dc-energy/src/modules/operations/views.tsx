import { useEffect, useRef, type ReactNode } from "react";
import { useData, scoped } from "@/store/data";
import { useSession } from "@/store/session";
import { mouvementStockPourOrdre } from "@/store/ordresDG";
import { getAppConfig } from "@/store/appConfig";
import { currentPerson } from "@/store/session";
import { PJ } from "@/lib/documents";
import { fmtGNF, fmtLitres } from "@/lib/format";
import { TypeTag, ctStatutLabel, ctStatutColor, statutTagClass } from "@/lib/statuts";
import { Panel, KpiGrid, Kpi, EmptyRow, Empty, Greet, Distrib, TableWrap } from "@/components/kit";
import {
  openAssignerModal, openBLModal, operationsLivrer, blMarquerLiquidee, blMarquerChargee, blAnnulerLiquidation,
  blMarquerEnLivraison, blToggleLivreClick, blRevenirLiquidee, blRevenirChargee, avancementLivraison,
} from "@/modules/ventes";
import { stockEnAttentePar, auditCarburantData, docJoinLabel, intentionStatutBadge, blReelsLabel } from "./helpers";
import { intentionEnvoyerSonap, intentionValiderDG } from "./actions";
import {
  openMiseADispositionModal, openMouvementStockModal, openRapprochementPhysiqueModal, openIntentionCommandeModal,
  openReponseSonapModal, intentionRejeterDG,
} from "./modals";

const pad2 = (n: number) => String(n).padStart(2, "0");
const plural = (n: number, s = "s") => (n > 1 ? s : "");
const isCarburant = (c: any) =>
  String(c.objet || "").toLowerCase().includes("carburant") ||
  ["gasoil", "essence"].includes(String(c.produitCarburant || "").toLowerCase());
const ctQte = (ct: any) => parseInt(ct.quantite, 10) || 0;

function referenceMouvementStockAffichee(reference: any, commandes: any[]): string {
  const value = String(reference || "");
  const prefix = "Liquidation ";
  const separator = " — ";
  const separatorIndex = value.indexOf(separator, prefix.length);
  if (!value.startsWith(prefix) || separatorIndex < 0) return value;

  const internalRef = value.slice(prefix.length, separatorIndex);
  const client = value.slice(separatorIndex + separator.length);
  const matches = commandes.flatMap((commande) =>
    (commande.citernes || [])
      .filter((citerne: any) => commande.client === client && citerne.ref === internalRef && citerne.numeroBLReel)
      .map((citerne: any) => citerne.numeroBLReel)
  );
  if (matches.length !== 1) return value;
  return `${prefix}${matches[0]}${value.slice(separatorIndex)}`;
}

function AlertItem({ ok, title, desc }: { ok?: boolean; title: ReactNode; desc?: ReactNode }) {
  return (
    <div className="alert-item">
      <span className={`ic ${ok ? "ok" : "info"}`}>{ok ? "✓" : "i"}</span>
      <div><div className="tt">{title}</div>{desc ? <div className="ds">{desc}</div> : null}</div>
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* Tableau de bord Opérations                                               */
/* ---------------------------------------------------------------------- */
export function ViewOperations_dashboard() {
  const data = useData();
  const commandesClients = scoped<any>(data.commandesClients);
  const aTraiter = commandesClients.filter((c) => c.statut === "attente_operations");
  const enCours = commandesClients.filter((c) => c.statut === "en_cours");
  const livrees = commandesClients.filter((c) => c.statut === "livree");
  const attenteControle = commandesClients.filter((c) => c.statut === "attente_controle_interne_vente");
  const attenteDgDga = commandesClients.filter((c) => c.statut === "attente_dg_final");
  const rep = (() => {
    const totals: Record<string, number> = { produit: 0, service: 0 };
    commandesClients.forEach((c) => { if (totals[c.type] != null) totals[c.type] += c.montant || 0; });
    const total = totals.produit + totals.service || 1;
    return [
      { label: "Produits", pct: Math.round(totals.produit / total * 100), color: "var(--blue)" },
      { label: "Services", pct: Math.round(totals.service / total * 100), color: "var(--purple)" },
    ];
  })();

  const carburantEnCours = enCours.filter(isCarburant);
  const alerts: ReactNode[] = [
    ...carburantEnCours.map((c) => <AlertItem key={"bl" + c.id} title={`${c.ref} — BL à paramétrer`} desc={`${c.client} — ${c.quantite}`} />),
    ...attenteControle.map((c) => <AlertItem key={"ci" + c.id} title={`${c.ref} — en attente de vérification Contrôle Interne`} desc={`${c.client} — transmise, en attente de retour`} />),
    ...attenteDgDga.map((c) => <AlertItem key={"dg" + c.id} title={`${c.ref} — en attente de validation DG/DGA`} desc={`${c.client} — transmise, en attente de retour`} />),
  ];

  return (
    <>
      <Greet
        title={`Bonjour, ${currentPerson().split(" ")[0]}`}
        sub={`${data.today}, ${data.heure} — ${aTraiter.length} commande${plural(aTraiter.length)} attendent une prise en charge`}
      />
      <KpiGrid>
        <Kpi label="À prendre en charge" value={pad2(aTraiter.length)} tone={aTraiter.length > 0 ? "danger" : undefined} />
        <Kpi label="En attente Contrôle Interne" value={pad2(attenteControle.length)} />
        <Kpi label="En attente DG/DGA" value={pad2(attenteDgDga.length)} />
        <Kpi label="En cours de traitement" value={pad2(enCours.length)} />
        <Kpi label="Livrées / réalisées" value={pad2(livrees.length)} />
      </KpiGrid>
      <div className="layout2">
        <div>
          <Panel title="Commandes à prendre en charge" count={`${aTraiter.length} commandes — validées par le DG/DGA`}>
            <TableWrap>
              <table>
                <thead><tr><th>Référence</th><th>Date</th><th>Commande</th><th>Type</th><th>Montant</th><th></th></tr></thead>
                <tbody>
                  {aTraiter.length === 0 ? <EmptyRow cols={6}>Aucune commande en attente.</EmptyRow> : null}
                  {aTraiter.map((c) => (
                    <tr key={c.id}>
                      <td className="ref">{c.ref}</td>
                      <td className="rowsub">{c.dateCreation || "—"}</td>
                      <td>
                        <div className="rowtitle">{c.objet}</div>
                        <div className="rowsub">{c.client} · {c.destination}{c.numeroBlBc ? ` · N° BC client : ${c.numeroBlBc}` : ""}</div>
                      </td>
                      <td><TypeTag type={c.type} /></td>
                      <td className="amount">{fmtGNF(c.montant)}</td>
                      <td><button className="btn gold" onClick={() => openAssignerModal(c.id)}>Prendre en charge</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </Panel>
        </div>
        <div>
          <Panel title="Répartition produits / services"><Distrib items={rep} /></Panel>
          <Panel title="Alertes">
            {alerts.length ? alerts : <AlertItem ok title="Aucune action urgente" />}
          </Panel>
        </div>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------------- */
/* Commandes en cours                                                       */
/* ---------------------------------------------------------------------- */
export function ViewOperations_encours() {
  const data = useData();
  const list = scoped<any>(data.commandesClients).filter((c) => c.statut === "en_cours");
  return (
    <Panel title="Commandes en cours" count={`${list.length} commande${plural(list.length)}`}>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Date</th><th>Commande</th><th>Avancement</th><th>Équipe assignée</th><th>Montant</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={7}>Aucune commande en cours.</EmptyRow> : null}
            {list.map((c) => {
              const av = avancementLivraison(c);
              return (
              <tr key={c.id}>
                <td className="ref">{c.ref}</td>
                <td className="rowsub">{c.dateCreation || "—"}</td>
                <td>
                  <div className="rowtitle">{c.objet}</div>
                  <div className="rowsub">{c.client}{c.numeroBlBc ? ` · N° BC client : ${c.numeroBlBc}` : ""}</div>
                  {isCarburant(c) ? <div className="rowsub">N° BL : {blReelsLabel(c)}</div> : null}
                  {c.pieceJointe ? <span className="attachment-chip" style={{ marginTop: 4 }}><PJ value={c.pieceJointe} /></span> : null}
                </td>
                <td className="rowsub">
                  {av.commandee > 0 ? `${av.livree.toLocaleString("fr-FR")} / ${av.commandee.toLocaleString("fr-FR")} L` : "—"}
                  <div>{av.citernesLivrees} citerne{av.citernesLivrees > 1 ? "s" : ""} livrée{av.citernesLivrees > 1 ? "s" : ""}{av.citernes ? ` / ${av.citernes}` : ""}</div>
                </td>
                <td>{c.equipe || "—"}</td>
                <td className="amount">{fmtGNF(c.montant)}</td>
                <td>
                  {isCarburant(c) ? (
                    <button
                      className="btn ghost sm"
                      onClick={() => openBLModal(c.id)}
                    >
                      Gérer les BL
                    </button>
                  ) : (
                    <button
                      className="btn gold sm"
                      onClick={() => operationsLivrer(c.id)}
                    >
                      Marquer livrée
                    </button>
                  )}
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

/* ---------------------------------------------------------------------- */
/* Bons de livraison — carburant                                            */
/* ---------------------------------------------------------------------- */
export function ViewOperations_bl() {
  const data = useData();
  const list = scoped<any>(data.commandesClients).filter((c) => c.type === "produit" && isCarburant(c) && (c.statut === "en_cours" || c.statut === "livree"));
  return (
    <Panel title="Bons de livraison — carburant" count={`${list.length} dossier${plural(list.length)} concerné${plural(list.length)}`}>
      {list.length === 0 ? <Empty>Aucune commande de carburant en cours nécessitant un BL.</Empty> : list.map((c) => (
        <div className="stat-row" key={c.id}>
          <span>
            N° BL : {blReelsLabel(c)} — {c.client}{" "}
            <span className="rowsub">({c.quantite}, régime {c.regime || "—"} · dossier {c.ref}{c.numeroBlBc ? ` · N° BC client ${c.numeroBlBc}` : ""} · {c.dateCreation || "—"})</span>
          </span>
          <span><button type="button" className="btn ghost sm" onClick={() => openBLModal(c.id)}>Paramétrer</button></span>
        </div>
      ))}
    </Panel>
  );
}

/* ---------------------------------------------------------------------- */
/* Suivi des BL                                                              */
/* ---------------------------------------------------------------------- */
export function ViewOperations_suiviBL() {
  const data = useData();
  const commandes = scoped<any>(data.commandesClients).filter((c) => c.citernes && c.citernes.length > 0);
  const rows: { c: any; ct: any; idx: number }[] = [];
  commandes.forEach((c) => {
    c.citernes.forEach((ct: any, idx: number) => {
      if (!ct.quantite) return;
      rows.push({ c, ct, idx });
    });
  });
  const nLivres = rows.filter((r) => (r.ct.statut || (r.ct.livre ? "livree" : "en_attente")) === "livree").length;
  return (
    <Panel
      title="Suivi des bons de livraison"
      count={`${rows.length} BL au total — ${nLivres} livré${plural(nLivres)}`}
      sub={<>Un BL par citerne (40 000 L max). Statuts : <b>Liquidé</b> → <b>Chargé</b> → <b>En cours de livraison</b> → <b>Livré</b>. La facture client est générée à la livraison; les BL livrés sont transmis à la Comptabilité pour la facture transport consolidée et l'autorisation de paiement directe en Contrôle Interne.</>}
    >
      <TableWrap>
        <table>
          <thead><tr><th>Statut</th><th>N° BL</th><th>Commande</th><th>Client</th><th>Quantité</th><th>Transport</th><th>Action</th></tr></thead>
          <tbody>
            {rows.length === 0 ? <EmptyRow cols={7}>Aucun BL paramétré pour le moment.</EmptyRow> : null}
            {rows.map(({ c, ct, idx }) => {
              const statut = ct.statut || (ct.livre ? "livree" : "en_attente");
              let action: ReactNode;
              if (statut === "en_attente") action = <button className="btn gold sm" onClick={() => blMarquerLiquidee(c.id, idx)}>Marquer liquidée</button>;
              else if (statut === "liquidee") action = <><button className="btn gold sm" onClick={() => blMarquerChargee(c.id, idx)}>Marquer chargé</button>{" "}<button className="btn ghost sm" onClick={() => blAnnulerLiquidation(c.id, idx)}>Annuler</button></>;
              else if (statut === "chargee") action = <><button className="btn gold sm" onClick={() => blMarquerEnLivraison(c.id, idx)}>En cours de livraison</button>{" "}<button className="btn ghost sm" onClick={() => blRevenirLiquidee(c.id, idx)}>Revenir</button></>;
              else if (statut === "en_livraison") action = <><button className="btn gold sm" onClick={() => blToggleLivreClick(c.id, idx)}>Marquer livré</button>{" "}<button className="btn ghost sm" onClick={() => blRevenirChargee(c.id, idx)}>Revenir</button></>;
              else action = <span className="rowsub">{ct.dateLivraison}</span>;
              return (
                <tr key={c.id + "-" + idx}>
                  <td><span className={`tag ${statutTagClass(ct.statut || (ct.livre ? "livree" : "en_attente"))}`} style={{ color: ctStatutColor(ct), background: "var(--gray-50)" }}>{ctStatutLabel(ct)}</span></td>
                  <td className="ref">
                    {ct.numeroBLReel ? ct.numeroBLReel : <span style={{ color: "var(--gold-dark)" }}>⚠ n° BL réel non renseigné</span>}
                    {ct.blSigneUrl ? <div className="rowsub" style={{ marginTop: 2 }}><PJ value={ct.blSigneUrl} /></div> : null}
                  </td>
                  <td className="rowsub">{c.ref}</td>
                  <td className="rowtitle">{c.client}</td>
                  <td className="amount">{Number(ct.quantite).toLocaleString("fr-FR")} L</td>
                  <td>
                    {c.transporteur === "client"
                      ? <span className="rowsub">{c.chauffeur} — {c.camion}</span>
                      : c.transporteur === "enregistre"
                        ? <span className="tag tag-neutral">{(c.transporteursNoms || []).join(", ")}</span>
                        : <span className="tag tag-neutral">Interne</span>}
                  </td>
                  <td>{action}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/* ---------------------------------------------------------------------- */
/* Gestion du stock carburant                                               */
/* ---------------------------------------------------------------------- */
export function ViewOperations_gestionStock() {
  const data = useData();
  const { params } = useSession();
  const commandesClients = scoped<any>(data.commandesClients || []);
  const mouvementPanelRef = useRef<HTMLDivElement>(null);
  const mouvementSelectionneRef = useRef<HTMLTableRowElement>(null);
  const notificationTarget = params?.notificationTarget;
  const ordreSelectionne = notificationTarget?.sourceTable === "dce_ordres_dg"
    ? (data.ordresDG || []).find((ordre: any) => ordre.id === notificationTarget.sourceId)
    : null;
  const mouvementSelectionne = ordreSelectionne?.table === "mouvements_stock"
    ? mouvementStockPourOrdre(ordreSelectionne)
    : null;
  useEffect(() => {
    if (!ordreSelectionne) return;
    (mouvementSelectionneRef.current || mouvementPanelRef.current)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [ordreSelectionne?.id, mouvementSelectionne?.id]);
  const stock = data.stockCarburant;
  const enAttente = stockEnAttentePar();
  const cfg = getAppConfig();
  const alerteGasoil = (stock.Gasoil || 0) < cfg.stockAlerteGasoil;
  const alerteEssence = (stock.Essence || 0) < cfg.stockAlerteEssence;
  const gapdOuverts = (data.gapd || []).filter(
    (g: any) =>
      g.lettreStatut === "signee" &&
      (Number(g.quantiteLitres || 0) -
        Number(g.quantiteMiseADispositionCumulee || 0)) > 0,
  );
  const mouvements = (data.mouvementsStock || []).slice().reverse();
  return (
    <>
      <Panel title="Stock disponible">
        <KpiGrid>
          <Kpi label="Gasoil — disponible" value={<span style={alerteGasoil ? { color: "var(--red-dark)" } : undefined}>{fmtLitres(stock.Gasoil)}</span>} />
          <Kpi label="Essence — disponible" value={<span style={alerteEssence ? { color: "var(--red-dark)" } : undefined}>{fmtLitres(stock.Essence)}</span>} />
          <Kpi label="Gasoil — en attente SONAP" value={<span style={{ color: "var(--gold-dark)" }}>{fmtLitres(enAttente.Gasoil)}</span>} />
          <Kpi label="Essence — en attente SONAP" value={<span style={{ color: "var(--gold-dark)" }}>{fmtLitres(enAttente.Essence)}</span>} />
        </KpiGrid>
        {(alerteGasoil || alerteEssence) && (
          <div className="alert-box danger" style={{ marginTop: 12 }}>
            Stock sous le seuil d’alerte
            {alerteGasoil ? ` — Gasoil < ${cfg.stockAlerteGasoil.toLocaleString("fr-FR")} L` : ""}
            {alerteEssence ? ` — Essence < ${cfg.stockAlerteEssence.toLocaleString("fr-FR")} L` : ""}.
            Seuils définis par l’Administrateur.
          </div>
        )}
        <div className="rowsub" style={{ marginTop: 12 }}>
          Chaque dossier GAPD enregistré place sa quantité garantie « en attente de mise à disposition ». SONAP livre rarement en une seule fois — le Responsable des Opérations déclare, dossier par dossier, la quantité effectivement mise à disposition, qui devient alors le stock réellement disponible. Les sorties sont enregistrées automatiquement quand un BL est déclaré livré dans <b>Suivi BL</b>.
        </div>
      </Panel>

      <Panel title="Dossiers GAPD en attente de mise à disposition" count={`${gapdOuverts.length} dossier${plural(gapdOuverts.length)}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence GAPD</th><th>Produit</th><th>Quantité garantie</th><th>Déjà mis à disposition</th><th>Restant garanti</th><th></th></tr></thead>
            <tbody>
              {gapdOuverts.length === 0 ? <EmptyRow cols={6}>Aucun dossier GAPD avec un solde garanti restant.</EmptyRow> : null}
              {gapdOuverts.map((g: any) => {
                const restant = (g.quantiteLitres || 0) - (g.quantiteMiseADispositionCumulee || 0);
                return (
                  <tr key={g.id || g.ref}>
                    <td className="ref">{g.ref}</td>
                    <td>{g.typeProduit}</td>
                    <td className="amount">{fmtLitres(g.quantiteLitres || 0)}</td>
                    <td className="amount">{fmtLitres(g.quantiteMiseADispositionCumulee || 0)}</td>
                    <td className="amount" style={{ color: "var(--gold-dark)", fontWeight: 700 }}>{fmtLitres(restant)}</td>
                    <td><button className="btn gold sm" onClick={() => openMiseADispositionModal(g.id || g.ref)}>Déclarer une mise à disposition</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <div ref={mouvementPanelRef}>
        <Panel
          title="Mouvements de stock"
          count={`${mouvements.length} mouvement${plural(mouvements.length)}`}
          sub="Les entrées ci-dessous proviennent des mises à disposition SONAP déclarées ; les sorties, des BL déclarés livrés. En cas d'écart constaté (inventaire), un ajustement manuel reste possible."
        >
          <div className="toolbar-row">
            <button className="btn ghost sm" onClick={() => openMouvementStockModal("entree")}>+ Ajustement — entrée exceptionnelle</button>
            <button className="btn ghost sm" onClick={() => openMouvementStockModal("sortie")}>− Ajustement — sortie exceptionnelle</button>
          </div>
          <TableWrap>
            <table>
              <thead><tr><th>Date</th><th>Type</th><th>Produit</th><th>Quantité</th><th>Référence</th></tr></thead>
              <tbody>
                {mouvements.length === 0 ? <EmptyRow cols={5}>Aucun mouvement enregistré.</EmptyRow> : null}
                {mouvements.map((m: any, i: number) => {
                  const selected = mouvementSelectionne?.id === m.id;
                  return (
                    <tr
                      key={m.id || i}
                      ref={selected ? mouvementSelectionneRef : undefined}
                      style={selected ? { background: "var(--blue-bg)", outline: "2px solid var(--blue)" } : undefined}
                    >
                      <td className="rowsub">{m.date}</td>
                      <td>
                        {m.type === "entree"
                          ? <span className="tag" style={{ color: "var(--green-dark)", background: "var(--green-bg)" }}>Entrée</span>
                          : <span className="tag" style={{ color: "var(--red-dark)", background: "var(--red-bg)" }}>Sortie</span>}
                      </td>
                      <td>{m.produit}</td>
                      <td className="amount">{fmtLitres(m.quantite)}</td>
                      <td className="rowsub">{referenceMouvementStockAffichee(m.reference, commandesClients)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        </Panel>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------------- */
/* Audit anti-fraude — ventes carburant (Contrôle Interne)                  */
/* ---------------------------------------------------------------------- */
const dangerPanel = { border: "1.5px solid var(--red-dark)" };
const redTitle = (t: string) => <span style={{ color: "var(--red-dark)" }}>{t}</span>;
const volColor = (v: number, bad: string) => (v > 0 ? bad : "var(--green-dark)");

export function ViewControle_auditFraudeCarburant() {
  const data = useData();
  const a = auditCarburantData();
  const rapprochements = (data.rapprochementsStock || []).slice().sort((x: any, y: any) => new Date(y.date).getTime() - new Date(x.date).getTime());
  const nMvt = a.mouvementsOrphelins.length + a.ajustementsManuels.length;
  return (
    <>
      <Panel
        title="Audit anti-fraude — Ventes carburant (DC Energy)"
        sub="Cette vue recoupe automatiquement chaque sortie de stock carburant avec la commande et la citerne qui l'ont déclenchée, pour faire remonter toute vente qui aurait contourné le visa du bon de commande ou l'obligation de BL signé. Un volume resté à zéro partout ci-dessous ne garantit pas l'absence de fraude : une sortie physique de carburant réalisée entièrement en dehors de l'application (aucune commande, aucun mouvement de stock saisi) n'y laissera aucune trace — c'est pourquoi le rapprochement physique en bas de page reste indispensable."
      >
        <KpiGrid>
          <Kpi label="Volume total sorti du stock (historique)" value={fmtLitres(a.volumeTotalSorti)} />
          <Kpi label="Volume sorti SANS AUCUN bon de commande joint" value={<span style={{ color: volColor(a.volumeSansAucunBC, "var(--red-dark)") }}>{fmtLitres(a.volumeSansAucunBC)}</span>} />
          <Kpi label="Volume sorti avec BC joint mais non visé" value={<span style={{ color: volColor(a.volumeSansVisa, "var(--gold-dark)") }}>{fmtLitres(a.volumeSansVisa)}</span>} />
          <Kpi label="Mouvements de stock non rattachés à une citerne" value={<span style={{ color: volColor(a.volumeOrphelin, "var(--red-dark)") }}>{fmtLitres(a.volumeOrphelin)}</span>} />
        </KpiGrid>
      </Panel>

      <Panel
        style={dangerPanel}
        title={redTitle("Documents joints après l'opération — à vérifier en priorité")}
        count={`${a.documentsJointsApresCoup.length} document${plural(a.documentsJointsApresCoup.length)}`}
        sub="Comparaison automatique, pour chaque bon de commande et chaque BL signé, entre sa date réelle de jonction (journal d'archivage) et la date de l'opération qu'il est censé couvrir (liquidation pour un BC, livraison pour un BL). Classées par écart décroissant : la ligne en tête est le document ajouté le plus longtemps après coup — c'est le candidat le plus probable à une régularisation a posteriori d'une vente déjà faite."
      >
        <TableWrap>
          <table>
            <thead><tr><th>Citerne</th><th>Commande</th><th>Client</th><th>Document</th><th>Date de l'opération</th><th>Document joint le</th><th>Joint par</th><th>Écart</th><th></th></tr></thead>
            <tbody>
              {a.documentsJointsApresCoup.length === 0 ? <EmptyRow cols={9}>Aucun document détecté comme joint après l'opération qu'il couvre.</EmptyRow> : null}
              {a.documentsJointsApresCoup.map((x: any, i: number) => (
                <tr key={i}>
                  <td className="ref">{x.ct.numeroBLReel || x.ct.ref}</td>
                  <td className="ref">{x.c.ref}</td>
                  <td>{x.c.client}</td>
                  <td>{x.type}</td>
                  <td className="rowsub">{x.dateOperation} ({x.operationLabel})</td>
                  <td className="rowsub">{x.dateJoint}</td>
                  <td className="rowsub">{x.par || "—"}</td>
                  <td style={{ color: "var(--red-dark)", fontWeight: 700 }}>+{x.ecart} jour{plural(x.ecart)}</td>
                  <td>
                    <button type="button" className="btn ghost sm" onClick={() => void import("@/modules/controle/ciHub").then((m) => m.creerAnomalieDepuis({
                      type: "Conformité documentaire",
                      description: `${x.type} joint ${x.ecart} j après ${x.operationLabel} — commande ${x.c.ref}`,
                      source: x.c.ref,
                    }))}>Anomalie</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel
        style={dangerPanel}
        title={redTitle("Candidats les plus proches du scénario décrit — vente livrée sans AUCUN bon de commande")}
        count={`${a.citernesSansAucunBC.length} citerne${plural(a.citernesSansAucunBC.length)}`}
        sub={<>Cette liste isole les citernes dont le stock a déjà été débité alors que la commande correspondante n'a <b>jamais eu le moindre bon de commande joint</b> — pas seulement « non visé », mais aucun document du tout. C'est la signature exacte d'une vente livrée sans bon de commande. Les lignes marquées <b>« + sans BL signé »</b> cumulent les deux anomalies (ni BC, ni preuve de livraison) et sont classées en tête : ce sont elles qu'il faut ouvrir en premier et rapprocher de ce que tu te souviens de l'incident (client, date, destination).</>}
      >
        <TableWrap>
          <table>
            <thead><tr><th>Citerne</th><th>Commande</th><th>Client</th><th>Quantité</th><th>Statut citerne</th><th>Date de liquidation</th><th>BL signé ?</th><th>BL signé joint le</th></tr></thead>
            <tbody>
              {a.citernesSansAucunBC.length === 0 ? <EmptyRow cols={8}>Aucune — chaque sortie de stock est au moins couverte par un bon de commande joint (même si pas encore tous visés).</EmptyRow> : null}
              {a.citernesSansAucunBC.map(({ c, ct }, i) => (
                <tr key={i} style={a.blManquantRefs.has(ct.ref) ? { background: "var(--red-bg)" } : undefined}>
                  <td className="ref">{ct.numeroBLReel || ct.ref}</td>
                  <td className="ref">{c.ref}</td>
                  <td>{c.client}</td>
                  <td className="amount">{fmtLitres(ctQte(ct))}</td>
                  <td style={{ color: "var(--red-dark)", fontWeight: 600 }}>{ctStatutLabel(ct)}</td>
                  <td className="rowsub">{ct.dateLiquidation || "—"}</td>
                  <td style={{ color: "var(--red-dark)", fontWeight: 700 }}>{a.blManquantRefs.has(ct.ref) ? "Non — + sans BL signé" : (ct.blSigneUrl ? "Oui" : "—")}</td>
                  <td>{ct.blSigneUrl ? docJoinLabel(ct.blSigneUrl, ct.dateLivraison) : <span className="rowsub">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel
        title="Autres sorties sans visa (bon de commande joint, non vérifié)"
        count={`${a.citernesSansVisa.length} citerne${plural(a.citernesSansVisa.length)}`}
        sub="Le stock a déjà été débité pour ces citernes ; un bon de commande a bien été joint par le Commercial mais la commande correspondante n'a jamais reçu le visa du Contrôle Interne — probablement des dossiers antérieurs à la mise en place du visa obligatoire. Priorité plus basse que la liste ci-dessus, mais à régulariser."
      >
        <TableWrap>
          <table>
            <thead><tr><th>Citerne</th><th>Commande</th><th>Client</th><th>Quantité</th><th>Statut citerne</th><th>Date de liquidation</th><th>BC joint le</th></tr></thead>
            <tbody>
              {a.citernesSansVisa.length === 0 ? <EmptyRow cols={7}>Aucune — toutes les sorties de stock sont couvertes par un bon de commande visé.</EmptyRow> : null}
              {a.citernesSansVisa.map(({ c, ct }, i) => (
                <tr key={i}>
                  <td className="ref">{ct.numeroBLReel || ct.ref}</td>
                  <td className="ref">{c.ref}</td>
                  <td>{c.client}</td>
                  <td className="amount">{fmtLitres(ctQte(ct))}</td>
                  <td style={{ color: "var(--red-dark)", fontWeight: 600 }}>{ctStatutLabel(ct)}</td>
                  <td className="rowsub">{ct.dateLiquidation || "—"}</td>
                  <td>{docJoinLabel(c.pieceJointe, ct.dateLiquidation)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel
        title="Citernes livrées sans BL signé joint"
        count={`${a.citernesSansBL.length} citerne${plural(a.citernesSansBL.length)}`}
        sub="Ces citernes ont été déclarées livrées sans qu'aucun scan de bon de livraison signé n'ait été joint. Depuis la mise en place du contrôle, ceci ne devrait plus se produire pour une nouvelle livraison — une occurrence ici concerne donc un dossier antérieur, à faire régulariser ou à investiguer."
      >
        <TableWrap>
          <table>
            <thead><tr><th>Citerne</th><th>Commande</th><th>Client</th><th>Quantité</th><th>Date de livraison déclarée</th></tr></thead>
            <tbody>
              {a.citernesSansBL.length === 0 ? <EmptyRow cols={5}>Aucune — toutes les citernes livrées ont un BL signé joint.</EmptyRow> : null}
              {a.citernesSansBL.map(({ c, ct }, i) => (
                <tr key={i}>
                  <td className="ref">{ct.numeroBLReel || ct.ref}</td>
                  <td className="ref">{c.ref}</td>
                  <td>{c.client}</td>
                  <td className="amount">{fmtLitres(ctQte(ct))}</td>
                  <td className="rowsub">{ct.dateLivraison || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel
        title="Mouvements de stock non rattachés à une citerne"
        count={`${nMvt} mouvement${plural(nMvt)}`}
        sub={`Un mouvement "orphelin" référence une citerne qui n'existe dans aucune commande de l'application — signe le plus probable d'une modification de la base en dehors de l'application. Un "ajustement manuel" est une correction de stock saisie directement par les Opérations (hors circuit commande/citerne) : légitime pour corriger un inventaire, mais à vérifier systématiquement car c'est aussi un moyen de faire disparaître une sortie de stock sans laisser de trace dans une commande.`}
      >
        <TableWrap>
          <table>
            <thead><tr><th>Date</th><th>Nature</th><th>Produit</th><th>Quantité</th><th>Référence</th></tr></thead>
            <tbody>
              {nMvt === 0 ? <EmptyRow cols={5}>Aucun — chaque sortie de stock est rattachée à une citerne connue.</EmptyRow> : null}
              {a.mouvementsOrphelins.map((m: any, i: number) => (
                <tr key={"o" + i}>
                  <td className="rowsub">{m.date}</td>
                  <td style={{ color: "var(--red-dark)", fontWeight: 600 }}>Orphelin (citerne inconnue)</td>
                  <td>{m.produit}</td>
                  <td className="amount">{fmtLitres(m.quantite)}</td>
                  <td className="rowsub">{m.reference}</td>
                </tr>
              ))}
              {a.ajustementsManuels.map((m: any, i: number) => (
                <tr key={"a" + i}>
                  <td className="rowsub">{m.date}</td>
                  <td style={{ color: "var(--gold-dark)", fontWeight: 600 }}>Ajustement manuel</td>
                  <td>{m.produit}</td>
                  <td className="amount">{fmtLitres(m.quantite)}</td>
                  <td className="rowsub">{m.reference}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel
        title="Registre complet — bons de commande joints pour chaque BL"
        count={`${a.registreComplet.length} citerne${plural(a.registreComplet.length)}`}
        sub={<>Une ligne par citerne/BL, du plus récent au plus ancien, avec le bon de commande qui lui est rattaché (ou son absence), le bon de livraison signé correspondant, et surtout <b>le jour réel où chaque document a été téléversé dans l'outil</b> (colonnes « joint le ») — réservé au Contrôle Interne. Une date de jonction postérieure à la date de liquidation ou de livraison signale un document ajouté après coup. Clique sur un document pour l'ouvrir et le vérifier toi-même.</>}
      >
        <TableWrap>
          <table>
            <thead><tr><th>Citerne (BL)</th><th>Commande</th><th>Client</th><th>Quantité</th><th>Statut</th><th>Bon de commande joint</th><th>BC joint le</th><th>Visé par le Contrôle Interne</th><th>BL signé joint</th><th>BL joint le</th></tr></thead>
            <tbody>
              {a.registreComplet.length === 0 ? <EmptyRow cols={10}>Aucune citerne carburant enregistrée.</EmptyRow> : null}
              {a.registreComplet.map(({ c, ct }, i) => (
                <tr key={i}>
                  <td className="ref">{ct.numeroBLReel || ct.ref}</td>
                  <td className="ref">{c.ref}</td>
                  <td>{c.client}</td>
                  <td className="amount">{fmtLitres(ctQte(ct))}</td>
                  <td style={{ color: ctStatutColor(ct), fontWeight: 600 }}>{ctStatutLabel(ct)}</td>
                  <td>{c.pieceJointe ? <span className="attachment-chip"><PJ value={c.pieceJointe} /></span> : <span style={{ color: "var(--red-dark)", fontWeight: 700 }}>Aucun document</span>}</td>
                  <td>{c.pieceJointe ? docJoinLabel(c.pieceJointe, ct.dateLiquidation) : <span className="rowsub">—</span>}</td>
                  <td className="rowsub">{c.bcVisePar ? `${c.bcVisePar}${c.bcViseLe ? ` — ${c.bcViseLe}` : ""}` : <span style={{ color: "var(--gold-dark)", fontWeight: 600 }}>Non visé</span>}</td>
                  <td>{ct.blSigneUrl ? <span className="attachment-chip"><PJ value={ct.blSigneUrl} /></span> : (ct.statut === "livree" ? <span style={{ color: "var(--red-dark)", fontWeight: 700 }}>Aucun document</span> : <span className="rowsub">—</span>)}</td>
                  <td>{ct.blSigneUrl ? docJoinLabel(ct.blSigneUrl, ct.dateLivraison) : <span className="rowsub">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel
        title="Rapprochement physique du stock"
        sub="Seul un comptage physique régulier sur le dépôt permet de détecter une sortie de carburant qui n'aurait laissé aucune trace dans l'application (vente hors système). Enregistre ici, à chaque comptage, la quantité réellement constatée sur site ; tout écart avec le stock système déclenche une alerte visuelle et reste dans l'historique ci-dessous, daté et signé."
      >
        <KpiGrid>
          <Kpi label="Gasoil — stock système" value={fmtLitres(data.stockCarburant.Gasoil)} />
          <Kpi label="Essence — stock système" value={fmtLitres(data.stockCarburant.Essence)} />
        </KpiGrid>
        <div style={{ margin: "14px 0" }}><button className="btn gold sm" onClick={openRapprochementPhysiqueModal}>+ Déclarer un comptage physique</button></div>
        <TableWrap>
          <table>
            <thead><tr><th>Date</th><th>Produit</th><th>Stock système</th><th>Stock physique constaté</th><th>Écart</th><th>Constaté par</th><th>Commentaire</th></tr></thead>
            <tbody>
              {rapprochements.length === 0 ? <EmptyRow cols={7}>Aucun rapprochement physique enregistré pour l'instant.</EmptyRow> : null}
              {rapprochements.map((r: any, i: number) => (
                <tr key={r.id || i}>
                  <td className="rowsub">{r.date}</td>
                  <td>{r.produit}</td>
                  <td className="amount">{fmtLitres(r.stockSysteme)}</td>
                  <td className="amount">{fmtLitres(r.stockPhysique)}</td>
                  <td className="amount" style={{ color: r.ecart !== 0 ? "var(--red-dark)" : "var(--green-dark)", fontWeight: 700 }}>{r.ecart > 0 ? "+" : ""}{fmtLitres(r.ecart)}</td>
                  <td className="rowsub">{r.constatePar || "—"}</td>
                  <td className="rowsub">{r.commentaire || "—"}</td>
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
/* Intentions de commande — SONAP                                           */
/* ---------------------------------------------------------------------- */
export function ViewOperations_intentionsCommande() {
  const data = useData();
  const list = (data.intentionsCommande || []).slice().reverse();
  return (
    <Panel
      title="Intentions de commande — SONAP"
      actions={<button className="btn gold sm" onClick={openIntentionCommandeModal}>+ Nouvelle intention de commande</button>}
      sub="Émise par les Opérations, validée par le DG ou le DGA, puis envoyée à SONAP par email. La réponse officielle de SONAP (quantité validée, éventuellement ajustée) est ensuite enregistrée ici avec le document joint."
    >
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Produit</th><th>Quantité demandée</th><th>Quantité validée SONAP</th><th>Statut</th><th>Réception en stock</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={7}>Aucune intention de commande enregistrée.</EmptyRow> : null}
            {list.map((it: any) => (
              <tr key={it.id}>
                <td className="ref">{it.ref}</td>
                <td>{it.produit}</td>
                <td className="amount">{fmtLitres(it.quantite)}</td>
                <td className="amount">{it.quantiteValideeSonap != null ? fmtLitres(it.quantiteValideeSonap) : "—"}</td>
                <td>{intentionStatutBadge(it)}</td>
                <td>
                  {it.recueLe
                    ? <><span className="tag" style={{ color: "var(--green-dark)", background: "var(--green-bg)" }}>Reçue le {it.recueLe}</span><div className="rowsub">{it.recueParDispatchingRef}</div></>
                    : (it.statut === "validee_sonap" ? <span className="tag tag-neutral">Disponible pour réception</span> : "—")}
                </td>
                <td>
                  {it.statut === "validee" ? <button className="btn gold sm" onClick={() => intentionEnvoyerSonap(it.id)}>Envoyer à SONAP</button> : null}
                  {it.statut === "envoyee_sonap" ? <button className="btn gold sm" onClick={() => openReponseSonapModal(it.id)}>Enregistrer la réponse SONAP</button> : null}
                  {it.statut === "validee_sonap" ? <span className="rowsub"><PJ value={it.documentSonap} /></span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/* ---------------------------------------------------------------------- */
/* DG — intentions de commande à valider                                    */
/* ---------------------------------------------------------------------- */
export function ViewDG_intentionsAValider() {
  const data = useData();
  const list = (data.intentionsCommande || []).filter((it: any) => it.statut === "attente_dg");
  const traitees = (data.intentionsCommande || []).filter((it: any) => it.statut !== "attente_dg");
  return (
    <>
      <Panel title="Intentions de commande à valider" count={`${list.length} en attente`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Produit</th><th>Quantité</th><th>Justification</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={5}>Aucune intention en attente.</EmptyRow> : null}
              {list.map((it: any) => (
                <tr key={it.id}>
                  <td className="ref">{it.ref}</td>
                  <td>{it.produit}</td>
                  <td className="amount">{fmtLitres(it.quantite)}</td>
                  <td className="rowsub">{it.justification}</td>
                  <td>
                    <button className="btn gold sm validate-action" onClick={() => intentionValiderDG(it.id)}>Valider</button>{" "}
                    <button className="btn danger sm" onClick={() => intentionRejeterDG(it.id)}>Rejeter</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Historique" count={`${traitees.length} intention${plural(traitees.length)}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Date</th><th>Produit</th><th>Statut</th></tr></thead>
            <tbody>
              {traitees.length === 0 ? <EmptyRow cols={4}>Aucun historique.</EmptyRow> : null}
              {traitees.map((it: any) => (
                <tr key={it.id}>
                  <td className="ref">{it.ref}</td>
                  <td className="rowsub">{it.dateCreation || "—"}</td>
                  <td>{it.produit}</td>
                  <td>{intentionStatutBadge(it)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}
