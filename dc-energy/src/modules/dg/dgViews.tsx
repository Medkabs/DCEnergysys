import { useState } from "react";
import { DATA, useData, scoped, currentFiliale } from "@/store/data";
import { dossierEnRetard } from "@/store/appConfig";
import { currentPerson, go } from "@/store/session";
import { openModal, closeModal, Modal } from "@/lib/ui";
import { estDecisionAutorisee, visaTexte } from "./decision";
import { AckChecks, VisaLigne } from "./decisionAck";
import { fmtGNF, fmtM } from "@/lib/format";
import { CatTag, TypeTag, statutLabel, statutCommandeLabel } from "@/lib/statuts";
import { Kpi, KpiGrid, Greet, TableWrap, EmptyRow } from "@/components/kit";
import { simpleTablePanel } from "@/modules/shared";
import { dgConfirmerAchat, dgRejeterAchat, dgRejeterFournisseurAchat, dgValiderFournisseurAchat } from "@/modules/achats";
import { dgRejeterPaiement, openDGPaiementModal } from "@/modules/comptable";
import { AlertItem, procStepperHtml } from "./helpers";
import { ViewPilotage } from "./pilotage";

function DecisionActions({
  onExaminer,
  onRejeter,
}: {
  onExaminer: () => void;
  onRejeter: () => void;
}) {
  return (
    <div className="decision-actions">
      <button type="button" className="btn gold sm" onClick={onExaminer}>Examiner</button>
      <button type="button" className="btn danger sm" onClick={onRejeter}>Rejeter</button>
    </div>
  );
}

function dossierDe(type: string, id: string) {
  if (type === "paiement") return DATA.paiements.find((x: any) => x.id === id);
  if (type === "commande") return (DATA.commandesClients || []).find((x: any) => x.id === id);
  return DATA.demandes.find((x: any) => x.id === id);
}

function decisionHandlers(r: { type: string; id: string }) {
  if (r.type === "achat") {
    return {
      onExaminer: () => openDGDemandeModal(r.id),
      onRejeter: () => dgRejeterAchat(r.id),
    };
  }
  if (r.type === "paiement") {
    return {
      onExaminer: () => openDGPaiementModal(r.id),
      onRejeter: () => dgRejeterPaiement(r.id),
    };
  }
  if (r.type === "fournisseur") {
    return {
      onExaminer: () => openFournisseurDecisionModal(r.id),
      onRejeter: () => { void dgRejeterFournisseurAchat(r.id); },
    };
  }
  return {
    onExaminer: () => openCommandeDecisionModal(r.id),
    onRejeter: () => { void import("@/modules/ventes/modals").then((m) => m.openRejectCommandeModal(r.id, "dg")); },
  };
}

/* Tableau de bord DG d'activité : décisions opérationnelles propres à DC Energy. */
export function ViewDG_dashboardActivite() {
  const data = useData();
  const demandes = scoped(data.demandes), paiements = scoped(data.paiements);
  const scopeLabel = currentFiliale();
  const achatsAttente = demandes.filter((d: any) => d.statut === "attente_dg");
  const paiementsAttente = paiements.filter((p: any) => p.statut === "attente_dg");
  const fournisseurAttente = demandes.filter((d: any) => d.statut === "attente_validation_dg_fournisseur");
  const commandesAttente = (data.commandesClients || []).filter((c: any) => c.filiale === scopeLabel && c.statut === "attente_dg_final");
  const totalAttente = achatsAttente.length + paiementsAttente.length + fournisseurAttente.length + commandesAttente.length;
  const engage = demandes.filter((d: any) => d.statut !== "cloture_achat").reduce((s: number, d: any) => s + d.montant, 0);

  const rows = [
    ...achatsAttente.map((d: any) => ({ type: "achat", ref: d.ref, titre: d.titre, sub: `${d.service} — ${d.filiale}`, montant: d.montant, jours: d.jours, id: d.id, autorisee: estDecisionAutorisee(d) })),
    ...paiementsAttente.map((p: any) => ({ type: "paiement", ref: p.ref, titre: p.fournisseur, sub: "Vérifié conforme par le Contrôle Interne", montant: p.montant, jours: p.jours, id: p.id, autorisee: estDecisionAutorisee(p) })),
    ...fournisseurAttente.map((d: any) => ({ type: "fournisseur", ref: d.ref, titre: d.titre, sub: `Fournisseur visé par le Contrôle Interne — ${d.filiale}`, montant: d.offreRetenue ? d.offreRetenue.montant : d.montant, jours: d.jours, id: d.id, autorisee: estDecisionAutorisee(d) })),
    ...commandesAttente.map((c: any) => ({ type: "commande", ref: c.ref, titre: c.objet, sub: `${c.client}${c.destination ? ` — ${c.destination}` : ""}`, montant: c.montant, jours: c.jours || 0, id: c.id, autorisee: estDecisionAutorisee(c) })),
  ].sort((a, b) => b.jours - a.jours);

  const seuilDepasses = [...achatsAttente, ...paiementsAttente].filter((x: any) => x.montant > data.seuilEngagement);
  const enRetard = rows.filter((r) => dossierEnRetard(r.jours)).length;

  return (
    <>
      <Greet
        title={`Bonjour, ${currentPerson().split(" ")[0]}`}
        sub={`${data.today}, ${data.heure} — ${totalAttente} dossier${totalAttente > 1 ? "s" : ""} attendent votre décision — ${scopeLabel}`}
      />
      <KpiGrid>
        <Kpi label="En attente de décision" value={String(totalAttente).padStart(2, "0")} tone={totalAttente > 0 ? "danger" : undefined} sub={`${enRetard} en attente depuis plus de 2 jours`} />
        <Kpi label="Engagé achats — août" value={fmtM(engage)} sub={`GNF — ${demandes.filter((d: any) => d.statut !== "cloture_achat").length} dossiers`} />
        <Kpi label="Activité" value={<span style={{ fontSize: 16 }}>{scopeLabel}</span>} sub="Décisions indépendantes du DG Groupe" />
      </KpiGrid>
      <div className="layout2">
        <div>
          <div className="panel">
            <div className="panel-head"><h3>En attente de votre décision</h3><span className="count">{rows.length} dossiers — confirmations d'achat &amp; autorisations de paiement</span></div>
            <TableWrap>
              <table>
                <thead><tr><th>Référence</th><th>Dossier</th><th>Type</th><th>Montant</th><th></th></tr></thead>
                <tbody>
                  {rows.length === 0 ? <EmptyRow cols={5}>Aucun dossier en attente. Tout est traité.</EmptyRow> : null}
                  {rows.map((r) => (
                    <tr key={r.type + r.id}>
                      <td className="ref">{r.ref}</td>
                      <td>
                        <div className="rowtitle">{r.titre}</div>
                        <div className="rowsub">{r.sub}</div>
                        {dossierEnRetard(r.jours) ? <div className="lateflag">En attente depuis {r.jours} jour{r.jours > 1 ? "s" : ""}</div> : null}
                        {r.autorisee ? <div className="decision-visa">{visaTexte(dossierDe(r.type, r.id))}</div> : null}
                      </td>
                      <td>
                        <span className={`badge-type ${r.type === "achat" ? "badge-achat" : "badge-paiement"}`}>
                          {r.type === "achat" ? "Confirmation achat" : r.type === "fournisseur" ? "Fournisseur à valider" : r.type === "commande" ? "Commande client" : "Autorisation paiement"}
                        </span>
                      </td>
                      <td className="amount">{fmtGNF(r.montant)}</td>
                      <td><DecisionActions {...decisionHandlers(r)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </div>
        </div>
        <div>
          <div className="panel">
            <div className="panel-head"><h3>Alertes</h3></div>
            {seuilDepasses.map((x: any) => (
              <AlertItem key={x.ref} ic="warn" tt={`Dossier ${x.ref} > seuil d'engagement`} ds={`${fmtGNF(x.montant)} — vérifier l'impact sur la trésorerie`} />
            ))}
            {enRetard > 0 ? (
              <AlertItem ic="info" tt={`${enRetard} dossier${enRetard > 1 ? "s" : ""} en attente depuis plus de 2 jours`} ds="Seuil de délai dépassé — voir tableau principal" />
            ) : null}
            {seuilDepasses.length === 0 && enRetard === 0 ? <AlertItem ic="ok" tt="Aucun dossier en retard" /> : null}
          </div>
          <div className="panel">
            <div className="panel-head"><h3>Accès rapide</h3></div>
            <div className="quicklink" onClick={() => go("procedure_achats")}>🔗 Procédure Achats — {scopeLabel}</div>
            <div className="quicklink" onClick={() => go("procedure_vente")}>🔗 Procédure Vente — {scopeLabel}</div>
          </div>
        </div>
      </div>
    </>
  );
}

/** Tableau de bord DG : indicateurs et graphiques de l'activité DC Energy. */
export function ViewDG_dashboard() {
  return <ViewPilotage />;
}

export function ViewDG_daConfirmer() {
  const data = useData();
  const list = scoped(data.demandes).filter((d: any) => d.statut === "attente_dg");
  return simpleTablePanel("Demandes d'achat à confirmer", list.map((d: any) => ({
    ref: d.ref, titre: d.titre, sub: [d.service, d.filiale, visaTexte(d)].filter(Boolean).join(" — "), montant: d.montant, jours: d.jours,
    cat: d.categorie, action: <DecisionActions {...decisionHandlers({ type: "achat", id: d.id })} />,
  })));
}

function DGDemandeModal({ demandeId }: { demandeId: string }) {
  useData();
  const [lu, setLu] = useState(false);
  const [autorise, setAutorise] = useState(false);
  const d = DATA.demandes.find((x: any) => x.id === demandeId);
  if (!d) return null;
  const lignes: any[] = d.lignes && d.lignes.length ? d.lignes : [];
  return (
    <Modal
      title={`Demande d'achat — ${d.ref}`}
      sub={`${d.titre || ""} · ${fmtGNF(d.montant)}`}
      width={600}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Fermer</button>
          <button className="btn danger sm" onClick={() => { closeModal(); dgRejeterAchat(d.id); }}>Refuser</button>
          <button className="btn gold" disabled={!lu || !autorise} onClick={() => { closeModal(); dgConfirmerAchat(d.id); }}>Confirmer</button>
        </>
      }
    >
      <div style={{ border: "1px solid var(--gray-100)", borderRadius: 8, padding: "10px 12px", marginBottom: 12, background: "var(--gray-50)" }}>
        <div className="stat-row"><span>Service / demandeur</span><span className="v">{d.service || "—"}{d.demandeur ? ` — ${d.demandeur}` : ""}</span></div>
        <div className="stat-row"><span>Filiale</span><span className="v">{d.filiale || "—"}</span></div>
        <div className="stat-row"><span>Catégorie</span><span className="v"><CatTag cat={d.categorie} /></span></div>
        <div className="stat-row"><span>Type d'achat</span><span className="v">{d.typeAchat === "international" ? "International" : "Local"}</span></div>
        <div className="stat-row"><span>Date de besoin</span><span className="v">{d.dateBesoin || "—"}</span></div>
        <div className="stat-row"><span>Urgence</span><span className="v">{d.urgence || "—"}</span></div>
        {d.pays ? <div className="stat-row"><span>Pays fournisseur</span><span className="v">{d.pays}</span></div> : null}
      </div>
      {lignes.length > 0 ? (
        <div style={{ border: "1px solid var(--gray-100)", borderRadius: 8, padding: "10px 12px", marginBottom: 12 }}>
          <div className="rowsub" style={{ fontWeight: 700, marginBottom: 6 }}>Détail de la demande ({lignes.length} ligne{lignes.length > 1 ? "s" : ""})</div>
          <TableWrap>
            <table style={{ width: "100%", fontSize: 12.5 }}>
              <thead><tr><th style={{ textAlign: "left" }}>Désignation</th><th style={{ textAlign: "right" }}>Quantité</th></tr></thead>
              <tbody>
                {lignes.map((l, i) => (
                  <tr key={i}><td>{l.designation || "—"}</td><td style={{ textAlign: "right" }}>{l.quantite || "—"}</td></tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </div>
      ) : (
        <div className="rowsub" style={{ color: "var(--red-dark)", marginBottom: 12 }}>
          ⚠ Aucun détail de ligne enregistré pour cette demande — vérifier directement auprès du service demandeur avant de confirmer.
        </div>
      )}
      <VisaLigne row={d} />
      <AckChecks lu={lu} autorise={autorise} onLu={setLu} onAutorise={setAutorise} />
    </Modal>
  );
}

/** Avant de confirmer une demande d'achat, la Direction vérifie tout ce qui a été demandé. */
export function openDGDemandeModal(demandeId: string) {
  const d = DATA.demandes.find((x: any) => x.id === demandeId);
  if (!d) return;
  openModal(<DGDemandeModal demandeId={demandeId} />);
}

function FournisseurDecisionModal({ demandeId }: { demandeId: string }) {
  useData();
  const [lu, setLu] = useState(false);
  const [autorise, setAutorise] = useState(false);
  const d = DATA.demandes.find((x: any) => x.id === demandeId);
  if (!d) return null;
  const offre = d.offreRetenue || {};
  return (
    <Modal
      title={`Fournisseur à valider — ${d.ref}`}
      sub={d.titre || ""}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Fermer</button>
          <button className="btn danger sm" onClick={() => { closeModal(); void dgRejeterFournisseurAchat(d.id); }}>Rejeter</button>
          <button className="btn gold" disabled={!lu || !autorise} onClick={() => { closeModal(); dgValiderFournisseurAchat(d.id); }}>Valider</button>
        </>
      }
    >
      <div className="stat-row"><span>Fournisseur retenu</span><span className="v">{offre.fournisseur || "—"}</span></div>
      <div className="stat-row"><span>Montant</span><span className="v">{fmtGNF(offre.montant || d.montant)}</span></div>
      <div className="stat-row"><span>Filiale</span><span className="v">{d.filiale || "—"}</span></div>
      {d.motifSelection ? <div className="rowsub" style={{ marginTop: 8 }}>{d.motifSelection}</div> : null}
      <div className="rowsub" style={{ marginTop: 10 }}>Valider émet le bon de commande. Rejeter renvoie le dossier.</div>
      <VisaLigne row={d} />
      <AckChecks lu={lu} autorise={autorise} onLu={setLu} onAutorise={setAutorise} />
    </Modal>
  );
}

function openFournisseurDecisionModal(demandeId: string) {
  openModal(<FournisseurDecisionModal demandeId={demandeId} />);
}

function CommandeDecisionModal({ commandeId }: { commandeId: string }) {
  useData();
  const [lu, setLu] = useState(false);
  const [autorise, setAutorise] = useState(false);
  const c = (DATA.commandesClients || []).find((x: any) => x.id === commandeId);
  if (!c) return null;
  return (
    <Modal
      title={`Commande client — ${c.ref}`}
      sub={`${c.client} · ${fmtGNF(c.montant)}`}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Fermer</button>
          <button className="btn danger sm" onClick={() => { closeModal(); void import("@/modules/ventes/modals").then((m) => m.openRejectCommandeModal(c.id, "dg")); }}>Rejeter</button>
          <button className="btn gold" disabled={!lu || !autorise} onClick={() => { closeModal(); void import("@/modules/ventes/actions").then((m) => m.dgValiderCommandeClient(c.id)); }}>Valider</button>
        </>
      }
    >
      <div className="stat-row"><span>Objet</span><span className="v">{c.objet || "—"}</span></div>
      <div className="stat-row"><span>Client</span><span className="v">{c.client || "—"}</span></div>
      <div className="stat-row"><span>Destination</span><span className="v">{c.destination || "—"}</span></div>
      <div className="stat-row"><span>Quantité</span><span className="v">{c.quantite || "—"}</span></div>
      <div className="rowsub" style={{ marginTop: 10 }}>Valider est la validation finale avant livraison. Un stock insuffisant bloque la validation.</div>
      <VisaLigne row={c} />
      <AckChecks lu={lu} autorise={autorise} onLu={setLu} onAutorise={setAutorise} />
    </Modal>
  );
}

export function openCommandeDecisionModal(commandeId: string) {
  openModal(<CommandeDecisionModal commandeId={commandeId} />);
}

export function ViewDG_apAutoriser() {
  const data = useData();
  const list = scoped(data.paiements).filter((p: any) => p.statut === "attente_dg");
  return simpleTablePanel("Autorisations de paiement", list.map((p: any) => ({
    ref: p.ref, titre: p.fournisseur, sub: [`Vérifié conforme — ${p.filiale}`, visaTexte(p)].filter(Boolean).join(" — "), montant: p.montant, jours: p.jours,
    cat: p.categorie, action: <DecisionActions {...decisionHandlers({ type: "paiement", id: p.id })} />,
  })));
}

/* Procédures complètes (Achats & Vente), vision transverse DG */
export function ViewDG_procedureAchats() {
  const data = useData();
  const demandes = scoped(data.demandes), paiements = scoped(data.paiements);
  const steps: { label: string; source: "demandes" | "paiements"; statut: string; role: string; count?: number }[] = [
    { label: "Expression de besoin", source: "demandes", statut: "attente_achats", role: "Service demandeur → Achats" },
    { label: "Confirmation DG", source: "demandes", statut: "attente_dg", role: "Directeur Général" },
    { label: "Consultation fournisseurs", source: "demandes", statut: "consultation_fournisseurs", role: "Système / Achats" },
    { label: "Bon de commande émis", source: "demandes", statut: "bc_emis", role: "Achats" },
    { label: "Facture reçue", source: "demandes", statut: "cloture_achat", role: "Achats" },
    { label: "Validation Comptable", source: "paiements", statut: "attente_comptable", role: "Comptable" },
    { label: "Contrôle Interne", source: "paiements", statut: "attente_controle_interne", role: "Contrôle Interne" },
    { label: "Autorisation DG", source: "paiements", statut: "attente_dg", role: "Directeur Général" },
    { label: "Prêt à payer", source: "paiements", statut: "autorisee", role: "Comptable" },
    { label: "Payé", source: "paiements", statut: "payee", role: "Comptable" },
  ];
  const sourceArr = { demandes, paiements };
  steps.forEach((s) => (s.count = sourceArr[s.source].filter((x: any) => x.statut === s.statut).length));

  const rows = [
    ...demandes.map((d: any) => ({ ref: d.ref, titre: d.titre, filiale: d.filiale, montant: d.montant, cat: d.categorie, visa: visaTexte(d), etape: steps.find((s) => s.source === "demandes" && s.statut === d.statut)?.label || statutLabel(d.statut) })),
    ...paiements.map((p: any) => ({ ref: p.ref, titre: p.fournisseur, filiale: p.filiale, montant: p.montant, cat: p.categorie, visa: visaTexte(p), etape: steps.find((s) => s.source === "paiements" && s.statut === p.statut)?.label || statutLabel(p.statut) })),
  ];

  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Procédure Achats — vue complète — {currentFiliale()}</h3>
        <span className="count">{rows.length} dossiers actifs, toutes étapes confondues</span>
      </div>
      <div className="rowsub" style={{ marginBottom: 4 }}>
        De l'expression de besoin au paiement exécuté — 10 étapes, 6 acteurs (Service demandeur, Responsable Achats, Directeur Général, Fournisseurs, Comptable, Contrôle Interne).
      </div>
      {procStepperHtml(steps.map((s) => ({ label: s.label, count: s.count || 0 })))}
      <div className="proc-table-title">Tous les dossiers, par étape</div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Dossier</th><th>Catégorie</th><th>Montant</th><th>Étape actuelle</th></tr></thead>
          <tbody>
            {rows.length === 0 ? <EmptyRow cols={5}>Aucun dossier actif.</EmptyRow> : null}
            {rows.map((r, i) => (
              <tr key={r.ref + i}>
                <td className="ref">{r.ref}</td>
                <td><div className="rowtitle">{r.titre}</div><div className="rowsub">{r.filiale}</div>{r.visa ? <div className="decision-visa">{r.visa}</div> : null}</td>
                <td><CatTag cat={r.cat} /></td>
                <td className="amount">{fmtGNF(r.montant)}</td>
                <td><span className="tag tag-neutral">{r.etape}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}

export function ViewDG_procedureVente() {
  const data = useData();
  const commandesClients = scoped(data.commandesClients);
  const steps: { label: string; source: string; statut: string; role: string; count?: number }[] = [
    { label: "Attente Commercial", source: "commandesClients", statut: "attente_commercial", role: "Client → Commercial" },
    { label: "Attente Comptabilité (seuil)", source: "commandesClients", statut: "attente_comptable_seuil", role: "Direction Commerciale" },
    { label: "Attente Opérations", source: "commandesClients", statut: "attente_operations", role: "Comptabilité" },
    { label: "Attente Contrôle Interne", source: "commandesClients", statut: "attente_controle_interne_vente", role: "Opérations (DC Energy)" },
    { label: "Attente DG/DGA", source: "commandesClients", statut: "attente_dg_final", role: "Opérations (DC Energy)" },
    { label: "En cours de traitement", source: "commandesClients", statut: "en_cours", role: "Opérations" },
    { label: "Livrée / réalisée", source: "commandesClients", statut: "livree", role: "Opérations" },
  ];
  steps.forEach((s) => (s.count = commandesClients.filter((x: any) => x.statut === s.statut).length));
  const exceptions = commandesClients.filter((c: any) => c.statut === "rejetee_client" || c.statut === "refusee_seuil");

  const rows = commandesClients.map((c: any) => ({
    ref: c.ref, titre: c.objet, client: c.client, filiale: c.filiale, montant: c.montant, type: c.type, visa: visaTexte(c),
    etape: steps.find((s) => s.statut === c.statut)?.label || statutCommandeLabel(c.statut),
  }));

  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Procédure Vente — vue complète — {currentFiliale()}</h3>
        <span className="count">{rows.length} commandes actives, produits et services</span>
      </div>
      <div className="rowsub" style={{ marginBottom: 4 }}>
        De la commande client à la livraison ou réalisation — tronc commun jusqu'aux Opérations, puis embranchement : les produits (carburant) génèrent des bons de livraison, les services sont exécutés directement.
      </div>
      {procStepperHtml(steps.map((s) => ({ label: s.label, count: s.count || 0 })))}
      {exceptions.length > 0 ? (
        <>
          <div className="proc-table-title">Dossiers en écart</div>
          {exceptions.map((c: any) => (
            <AlertItem key={c.ref} ic="warn" tt={`${c.ref} — ${statutCommandeLabel(c.statut)}`} ds={`${c.client} · ${c.motif || "Motif non renseigné"}`} />
          ))}
        </>
      ) : null}
      <div className="proc-table-title">Toutes les commandes, par étape</div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Commande</th><th>Type</th><th>Montant</th><th>Étape actuelle</th></tr></thead>
          <tbody>
            {rows.length === 0 ? <EmptyRow cols={5}>Aucune commande active.</EmptyRow> : null}
            {rows.map((r, i) => (
              <tr key={r.ref + i}>
                <td className="ref">{r.ref}</td>
                <td><div className="rowtitle">{r.titre}</div><div className="rowsub">{r.client} — {r.filiale}</div>{r.visa ? <div className="decision-visa">{r.visa}</div> : null}</td>
                <td><TypeTag type={r.type} /></td>
                <td className="amount">{fmtGNF(r.montant)}</td>
                <td><span className="tag tag-neutral">{r.etape}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}
