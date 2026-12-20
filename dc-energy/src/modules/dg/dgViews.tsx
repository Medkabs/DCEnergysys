import { useState, type ReactNode } from "react";
import { AlertTriangle, Building2, ClipboardList, Wallet } from "lucide-react";
import { DATA, useData, scoped, currentFiliale } from "@/store/data";
import { listAlerts } from "@/app/badges";
import { dossierEnRetard } from "@/store/appConfig";
import { currentPerson, currentRole, go } from "@/store/session";
import { openModal, closeModal, Modal } from "@/lib/ui";
import { estDecisionAutorisee, marquerDecisionAutorisee, visaTexte } from "./decision";
import { AckChecks, VisaLigne } from "./decisionAck";
import { getAppConfig } from "@/store/appConfig";
import { fmtGNF, fmtLitres, fmtM } from "@/lib/format";
import { CatTag, TypeTag, statutLabel, statutCommandeLabel } from "@/lib/statuts";
import { Kpi, KpiGrid, Greet, Panel, TableWrap, EmptyRow } from "@/components/kit";
import { simpleTablePanel } from "@/modules/shared";
import { dgConfirmerAchat, dgRejeterAchat, dgRejeterFournisseurAchat, dgValiderFournisseurAchat, montantDemandeAchat } from "@/modules/achats";
import { dgRejeterPaiement, openDGPaiementModal } from "@/modules/comptable";
import {
  avancementPhase, avancementProjet, jalonsProjet, joursAvantDate, projetEnRetard, projetEstProspect,
  projetStatutBadge, procedureAOAvancement, procedureAOStatutGlobal,
} from "@/modules/projets/helpers";
import { openProjetExtensionModal, openProcedureAOModal } from "@/modules/projets";
import { ProgressBar } from "@/modules/projets/internal";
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
  if (r.type === "decaissement") {
    return {
      onExaminer: () => go("decaissement_a_valider"),
      onRejeter: () => { void import("@/modules/shared/decaissement").then((m) => m.dgRejeterDecaissement(r.id)); },
    };
  }
  return {
    onExaminer: () => openCommandeDecisionModal(r.id),
    onRejeter: () => { void import("@/modules/ventes/modals").then((m) => m.openRejectCommandeModal(r.id, "dg")); },
  };
}

/* Tableau de bord DG d'activité : décisions opérationnelles propres à DC Energy. */
/** File unique DG / DGA — une seule liste « En attente de votre décision ». */
export function ViewDG_dashboardActivite() {
  const data = useData();
  const roleKey = currentRole()?.key || "dg";
  const alertDir = currentRole()?.direction || "dg";
  const demandes = scoped(data.demandes), paiements = scoped(data.paiements);
  const scopeLabel = currentFiliale();
  const achatsAttente = demandes.filter((d: any) => d.statut === "attente_dg");
  const paiementsAttente = paiements.filter((p: any) => p.statut === "attente_dg");
  const fournisseurAttente = demandes.filter((d: any) => d.statut === "attente_validation_dg_fournisseur");
  const commandesAttente = (data.commandesClients || []).filter((c: any) => c.filiale === scopeLabel && c.statut === "attente_dg_final");
  const decaissementsAttente = scoped(data.decaissements).filter((d: any) => d.statut === "attente_dg");
  const engage = demandes.filter((d: any) => d.statut !== "cloture_achat").reduce((s: number, d: any) => s + d.montant, 0);
  const roleLabelCourt = roleKey === "dga" ? "DGA" : roleKey === "administrateur" ? "Administrateur" : "DG";

  const TYPE_LABEL: Record<string, string> = {
    achat: "Confirmation achat",
    paiement: "Autorisation paiement",
    fournisseur: "Fournisseur à valider",
    commande: "Commande client",
    decaissement: "Décaissement",
  };

  type DecisionRow = {
    key: string;
    type: string;
    ref: string;
    titre: string;
    sub: string;
    montant: number | null;
    montantAffiche?: ReactNode;
    jours: number;
    id?: string;
    autorisee?: boolean;
    view?: string;
    inline: boolean;
  };

  const moneyRows: DecisionRow[] = [
    ...achatsAttente.map((d: any) => ({
      key: `achat-${d.id}`, type: "achat", ref: d.ref, titre: d.titre, sub: `${d.service} — ${d.filiale}`,
      montant: d.montant, jours: d.jours || 0, id: d.id, autorisee: estDecisionAutorisee(d), inline: true,
    })),
    ...paiementsAttente.map((p: any) => ({
      key: `paiement-${p.id}`, type: "paiement", ref: p.ref, titre: p.fournisseur, sub: "Vérifié conforme par le Contrôle Interne",
      montant: p.montant, jours: p.jours || 0, id: p.id, autorisee: estDecisionAutorisee(p), inline: true,
    })),
    ...fournisseurAttente.map((d: any) => ({
      key: `fournisseur-${d.id}`, type: "fournisseur", ref: d.ref, titre: d.titre,
      sub: `Fournisseur visé par le Contrôle Interne — ${d.filiale}`,
      montant: d.offreRetenue ? d.offreRetenue.montant : d.montant, jours: d.jours || 0, id: d.id, autorisee: estDecisionAutorisee(d), inline: true,
    })),
    ...commandesAttente.map((c: any) => ({
      key: `commande-${c.id}`, type: "commande", ref: c.ref, titre: c.objet,
      sub: `${c.client}${c.destination ? ` — ${c.destination}` : ""}`,
      montant: c.montant, jours: c.jours || 0, id: c.id, autorisee: estDecisionAutorisee(c), inline: true,
    })),
    ...decaissementsAttente.map((d: any) => ({
      key: `decaissement-${d.id}`, type: "decaissement", ref: d.ref, titre: d.objet || d.beneficiaire || "Décaissement",
      sub: "Vérifié par le Contrôle Interne", montant: d.montant || 0, jours: d.jours || 0, id: d.id, autorisee: false, inline: true,
    })),
  ];

  const moneyIds = new Set([
    ...achatsAttente.map((d: any) => `da-${d.id}`),
    ...paiementsAttente.map((p: any) => `ap-${p.id}`),
    ...fournisseurAttente.map((d: any) => `fournisseur-${d.id}`),
    ...commandesAttente.map((c: any) => `commande-${c.id}`),
    ...decaissementsAttente.map((d: any) => `decaissement-${d.id}`),
  ]);
  const MONEY_VIEWS = new Set([
    "da_confirmer", "ap_autoriser", "fournisseur_achat_a_valider", "commandes_a_valider", "decaissement_a_valider",
  ]);
  const otherRows: DecisionRow[] = listAlerts(alertDir)
    .filter((item) => !moneyIds.has(item.id) && !MONEY_VIEWS.has(item.view))
    .map((item) => {
      const sourceTable = item.target?.sourceTable ?? item.notification?.source_table;
      const sourceId = item.target?.sourceId ?? item.notification?.source_id;
      const demande = sourceTable === "demandes_achat" && sourceId
        ? demandes.find((d: any) => String(d.id) === sourceId)
        : undefined;
      return {
        key: item.id,
        type: "Validation",
        ref: item.title,
        titre: item.title,
        sub: item.detail,
        montant: demande?.montant ?? null,
        montantAffiche: demande ? montantDemandeAchat(demande) : undefined,
        jours: 0,
        view: item.view,
        inline: false,
      };
    });

  const rows = [...moneyRows, ...otherRows].sort((a, b) => b.jours - a.jours);
  const totalAttente = rows.length;
  const enRetard = moneyRows.filter((r) => dossierEnRetard(r.jours)).length;

  return (
    <div className="decisions-page">
      <Greet
        title={`Bonjour, ${currentPerson().split(" ")[0]}`}
        sub={`${data.today}, ${data.heure} — ${totalAttente} dossier${totalAttente > 1 ? "s" : ""} attendent votre décision (${roleLabelCourt}) — ${scopeLabel}`}
      />
      <KpiGrid scroll>
        <Kpi icon={<ClipboardList size={14} />} label="En attente de décision" value={String(totalAttente).padStart(2, "0")} tone={totalAttente > 0 ? "danger" : undefined} sub={`${enRetard} en attente depuis plus de 2 jours`} />
        <Kpi icon={<Wallet size={14} />} label="Engagé achats — août" value={fmtM(engage)} sub={`GNF — ${demandes.filter((d: any) => d.statut !== "cloture_achat").length} dossiers`} />
        <Kpi icon={<Building2 size={14} />} label="Activité" value={<span style={{ fontSize: 15 }}>{scopeLabel}</span>} sub="Décisions indépendantes du DG Groupe" />
        <Kpi icon={<AlertTriangle size={14} />} label="Retards (> 2 j)" value={enRetard} tone={enRetard > 0 ? "gold" : undefined} />
      </KpiGrid>
      <div className="layout2">
        <div>
          <div className="panel">
            <div className="panel-head">
              <h3>En attente de votre décision</h3>
              <span className="count">{totalAttente} dossier{totalAttente > 1 ? "s" : ""}</span>
            </div>
            <TableWrap>
              <table>
                <thead><tr><th>Référence</th><th>Dossier</th><th>Type</th><th>Montant</th><th></th></tr></thead>
                <tbody>
                  {rows.length === 0 ? <EmptyRow cols={5}>Aucun dossier en attente. Tout est traité.</EmptyRow> : null}
                  {rows.map((r) => (
                    <tr key={r.key} className={r.inline ? undefined : "decision-alert-row"}>
                      <td className="ref">{r.ref}</td>
                      <td>
                        {r.titre !== r.ref ? <div className="rowtitle">{r.titre}</div> : null}
                        {r.sub ? <div className="rowsub">{r.sub}</div> : null}
                        {dossierEnRetard(r.jours) ? <div className="lateflag">En attente depuis {r.jours} jour{r.jours > 1 ? "s" : ""}</div> : null}
                        {r.inline && r.autorisee && r.id ? <div className="decision-visa">{visaTexte(dossierDe(r.type, r.id))}</div> : null}
                      </td>
                      <td>
                        <span className={`badge-type ${r.type === "achat" ? "badge-achat" : "badge-paiement"}`}>
                          {TYPE_LABEL[r.type] || r.type}
                        </span>
                      </td>
                      <td className="amount">{r.montantAffiche ?? (r.montant == null ? "—" : fmtGNF(r.montant))}</td>
                      <td>
                        {r.inline && r.id ? (
                          <DecisionActions {...decisionHandlers({ type: r.type, id: r.id })} />
                        ) : (
                          <button type="button" className="btn gold sm" onClick={() => go(r.view || "attente")}>Traiter</button>
                        )}
                      </td>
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
            {enRetard > 0 ? (
              <AlertItem ic="info" tt={`${enRetard} dossier${enRetard > 1 ? "s" : ""} en attente depuis plus de 2 jours`} ds="Seuil de délai dépassé — voir tableau principal" />
            ) : null}
            {enRetard === 0 ? <AlertItem ic="ok" tt="Aucun dossier en retard" /> : null}
          </div>
          <div className="panel">
            <div className="panel-head"><h3>Accès rapide</h3></div>
            <div className="quicklink" onClick={() => go("procedure_achats")}>🔗 Procédure Achats — {scopeLabel}</div>
            <div className="quicklink" onClick={() => go("procedure_vente")}>🔗 Procédure Vente — {scopeLabel}</div>
          </div>
        </div>
      </div>
    </div>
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
    ref: d.ref, titre: d.titre, sub: [d.service, d.filiale, visaTexte(d)].filter(Boolean).join(" — "), montant: montantDemandeAchat(d), jours: d.jours,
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
      sub={d.titre || ""}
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
        <div className="stat-row">
          <span>Montant demandé</span>
          <div className="v">{montantDemandeAchat(d)}</div>
        </div>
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
      <AckChecks
        lu={lu}
        autorise={autorise}
        onLu={setLu}
        onAutorise={(v) => {
          setAutorise(v);
          if (v && !estDecisionAutorisee(d)) marquerDecisionAutorisee(d, "demandes_achat");
        }}
      />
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
          <button className="btn gold validate-action" disabled={!lu || !autorise} onClick={() => { closeModal(); dgValiderFournisseurAchat(d.id); }}>Valider</button>
        </>
      }
    >
      <div className="stat-row"><span>Fournisseur retenu</span><span className="v">{offre.fournisseur || "—"}</span></div>
      <div className="stat-row"><span>Montant</span><span className="v">{fmtGNF(offre.montant || d.montant)}</span></div>
      <div className="stat-row"><span>Filiale</span><span className="v">{d.filiale || "—"}</span></div>
      {d.motifSelection ? <div className="rowsub" style={{ marginTop: 8 }}>{d.motifSelection}</div> : null}
      <div className="rowsub" style={{ marginTop: 10 }}>Valider émet le bon de commande. Rejeter renvoie le dossier.</div>
      <VisaLigne row={d} />
      <AckChecks
        lu={lu}
        autorise={autorise}
        onLu={setLu}
        onAutorise={(v) => {
          setAutorise(v);
          if (v && !estDecisionAutorisee(d)) marquerDecisionAutorisee(d, "demandes_achat");
        }}
      />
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
          <button className="btn gold validate-action" disabled={!lu || !autorise} onClick={() => { closeModal(); void import("@/modules/ventes/actions").then((m) => m.dgValiderCommandeClient(c.id)); }}>Valider</button>
        </>
      }
    >
      <div className="stat-row"><span>Objet</span><span className="v">{c.objet || "—"}</span></div>
      <div className="stat-row"><span>Client</span><span className="v">{c.client || "—"}</span></div>
      <div className="stat-row"><span>Destination</span><span className="v">{c.destination || "—"}</span></div>
      <div className="stat-row"><span>Quantité</span><span className="v">{c.quantite || "—"}</span></div>
      {c.justificationSeuil ? <div className="stat-row"><span>Justification du dépassement</span><span className="v">{c.justificationSeuil}</span></div> : null}
      <div className="rowsub" style={{ marginTop: 10 }}>Valider est la validation finale avant livraison. Un stock insuffisant bloque la validation.</div>
      <VisaLigne row={c} />
      <AckChecks
        lu={lu}
        autorise={autorise}
        onLu={setLu}
        onAutorise={(v) => {
          setAutorise(v);
          if (v && !estDecisionAutorisee(c)) marquerDecisionAutorisee(c, "commandes_clients");
        }}
      />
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

function leftLabel(left: number | null): string {
  if (left == null) return "—";
  if (left < 0) return `${Math.abs(left)} j de retard`;
  if (left === 0) return "Aujourd'hui";
  return `J-${left}`;
}

/** Consultation DG/DGA — prospects, timelines, échéances Projets & Marchés. */
export function ViewDG_projetsMarches() {
  const data = useData();
  const [onglet, setOnglet] = useState<"prospects" | "timeline" | "echeances" | "tous">("prospects");
  const filiale = currentFiliale();
  const marches = (data.marches || []).filter((m: any) => m.filiale === filiale || m.financePar === filiale || m.attributaire === filiale);
  const projets = (data.projetsExtension || []).filter((p: any) => p.filiale === filiale);
  const actifs = projets.filter((p: any) => p.statut !== "termine");
  const prospects = projets.filter((p: any) => projetEstProspect(p));
  const enCours = projets.filter((p: any) => p.statut === "en_cours" || (!projetEstProspect(p) && p.statut !== "termine" && p.statut !== "suspendu"));
  const retards = actifs.filter((p: any) => projetEnRetard(p));
  const etapesRestantes = actifs.reduce((s: number, p: any) =>
    s + (p.phases || []).reduce((sp: number, ph: any) =>
      sp + (ph.etapes || []).filter((e: any) => !e.fait).length, 0), 0);
  const aos = data.proceduresAO || [];
  const aoProspects = aos.filter((p: any) => {
    const st = procedureAOStatutGlobal(p);
    return st.l !== "Terminée" && st.l !== "Perdue";
  });
  const aoLimite = aoProspects.filter((p: any) => {
    const left = joursAvantDate(p.dateLimiteSoumission);
    return left != null && left >= 0 && left <= 14;
  });
  const montant = marches.reduce((s: number, m: any) => s + (m.montantHT || 0), 0);
  const marge = marches.reduce((s: number, m: any) => s + ((m.montantHT || 0) - (m.depensesTotales || 0)), 0);
  const avgAvancement = actifs.length
    ? Math.round(actifs.reduce((s: number, p: any) => s + avancementProjet(p), 0) / actifs.length)
    : 0;

  const jalons = [
    ...actifs.flatMap((p: any) => jalonsProjet(p, 14)),
    ...aoProspects.filter((p: any) => p.dateLimiteSoumission).map((p: any) => {
      const left = joursAvantDate(p.dateLimiteSoumission);
      return {
        kind: "ao" as const,
        label: `AO — soumission`,
        date: p.dateLimiteSoumission,
        left,
        projetRef: p.ref,
        projetNom: p.intitule,
        late: left != null && left < 0,
        urgent: left != null && left >= 0 && left <= 14,
        aoId: p.id || p.ref,
      };
    }),
  ].slice().sort((a, b) => (a.left ?? 9999) - (b.left ?? 9999));

  const echeancesProches = jalons.filter((j) => j.left != null && j.left <= 30);
  const timelineProjets = (onglet === "prospects" ? prospects : onglet === "tous" ? projets : actifs)
    .slice()
    .sort((a: any, b: any) => Number(projetEnRetard(b)) - Number(projetEnRetard(a)) || avancementProjet(a) - avancementProjet(b));

  return (
    <>
      <Panel
        title="Projets & Marchés — vue Direction Générale"
        sub="Prospects, calendrier des phases, échéances et AO. Consultation seule — la structuration reste au Directeur Projets & Marchés."
      >
        <KpiGrid cols={4}>
          <Kpi label="Prospects" value={prospects.length} tone="blue" onClick={() => setOnglet("prospects")} />
          <Kpi label="Projets en cours" value={enCours.length} onClick={() => setOnglet("timeline")} />
          <Kpi label="En retard" value={retards.length} tone={retards.length ? "danger" : undefined} onClick={() => setOnglet("echeances")} />
          <Kpi label="AO en pipeline" value={aoProspects.length} onClick={() => go("pm_procedure_ao")} />
        </KpiGrid>
        <div style={{ marginTop: 10 }}>
          <KpiGrid cols={4}>
            <Kpi label="Avancement moyen" value={`${avgAvancement}%`} />
            <Kpi label="Étapes restantes" value={etapesRestantes} tone={etapesRestantes ? "danger" : undefined} />
            <Kpi label="Échéances ≤ 30 j" value={echeancesProches.filter((j) => (j.left ?? 99) >= 0).length} tone="gold" onClick={() => setOnglet("echeances")} />
            <Kpi label="Marge marchés" value={fmtM(marge)} tone="success" />
          </KpiGrid>
        </div>
        <div className="row wrap" style={{ gap: 8, marginTop: 14 }}>
          <button type="button" className={`btn sm ${onglet === "prospects" ? "gold" : "ghost"}`} onClick={() => setOnglet("prospects")}>Prospects</button>
          <button type="button" className={`btn sm ${onglet === "timeline" ? "gold" : "ghost"}`} onClick={() => setOnglet("timeline")}>Timelines</button>
          <button type="button" className={`btn sm ${onglet === "echeances" ? "gold" : "ghost"}`} onClick={() => setOnglet("echeances")}>Échéances</button>
          <button type="button" className={`btn sm ${onglet === "tous" ? "gold" : "ghost"}`} onClick={() => setOnglet("tous")}>Tous les projets</button>
          <span style={{ width: 1, background: "var(--gray-200)", margin: "0 4px" }} />
          <button type="button" className="btn ghost sm" onClick={() => go("pm_projets")}>Suivi détaillé</button>
          <button type="button" className="btn ghost sm" onClick={() => go("pm_marches")}>Marchés ({marches.length})</button>
          <button type="button" className="btn ghost sm" onClick={() => go("pm_procedure_ao")}>AO</button>
          <button type="button" className="btn ghost sm" onClick={() => go("pm_rentabilite")}>Rentabilité</button>
        </div>
      </Panel>

      {onglet === "prospects" || onglet === "tous" ? (
        <Panel
          title={onglet === "prospects" ? "Projets prospects (pipeline)" : "Tous les projets"}
          count={`${timelineProjets.length}`}
          sub={onglet === "prospects" ? "Projets en planification / non démarrés — avant exécution." : undefined}
        >
          <TableWrap>
            <table>
              <thead>
                <tr>
                  <th>Réf.</th><th>Projet</th><th>Statut</th><th>Responsable</th>
                  <th>Début</th><th>Échéance</th><th>Délai</th><th>Budget</th><th>Avancement</th><th></th>
                </tr>
              </thead>
              <tbody>
                {timelineProjets.length === 0 ? <EmptyRow cols={10}>Aucun projet dans ce filtre.</EmptyRow> : null}
                {timelineProjets.map((p: any) => {
                  const avg = avancementProjet(p);
                  const left = joursAvantDate(p.dateFinPrevue);
                  const late = projetEnRetard(p);
                  return (
                    <tr key={p.id || p.ref} style={late ? { background: "var(--red-bg)" } : projetEstProspect(p) ? { background: "var(--blue-bg)" } : undefined}>
                      <td className="ref">{p.ref}{late ? <div className="lateflag">Retard</div> : null}</td>
                      <td>
                        <div className="rowtitle">{p.nom}</div>
                        {p.description ? <div className="rowsub">{String(p.description).slice(0, 80)}</div> : null}
                      </td>
                      <td>{projetStatutBadge(p)}</td>
                      <td className="rowsub">{p.assigneA || "—"}</td>
                      <td className="rowsub">{p.dateDebut || "—"}</td>
                      <td className="rowsub">{p.dateFinPrevue || "—"}</td>
                      <td className="rowsub" style={late ? { color: "var(--red-dark)", fontWeight: 600 } : undefined}>{leftLabel(left)}</td>
                      <td className="amount">{fmtGNF(p.budgetPrevisionnel)}</td>
                      <td><ProgressBar pct={avg} /><div className="rowsub">{avg}%</div></td>
                      <td><button type="button" className="btn gold sm" onClick={() => openProjetExtensionModal(p.id || p.ref)}>Détail</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        </Panel>
      ) : null}

      {onglet === "prospects" ? (
        <Panel title="AO prospects — pipeline" count={`${aoProspects.length}`} sub="Appels d'offre non terminés / non perdus.">
          <TableWrap>
            <table>
              <thead><tr><th>Réf.</th><th>Intitulé</th><th>Autorité</th><th>Limite soumission</th><th>Délai</th><th>Avancement</th><th>Statut</th><th></th></tr></thead>
              <tbody>
                {aoProspects.length === 0 ? <EmptyRow cols={8}>Aucun AO en pipeline.</EmptyRow> : null}
                {aoProspects.slice(0, 40).map((p: any) => {
                  const avg = procedureAOAvancement(p);
                  const st = procedureAOStatutGlobal(p);
                  const left = joursAvantDate(p.dateLimiteSoumission);
                  const urgent = left != null && left >= 0 && left <= 14;
                  const late = left != null && left < 0;
                  return (
                    <tr key={p.id || p.ref} style={late ? { background: "var(--red-bg)" } : urgent ? { background: "var(--gold-light)" } : undefined}>
                      <td className="ref">{p.ref}</td>
                      <td className="rowtitle">{p.intitule || "—"}</td>
                      <td className="rowsub">{p.autoriteContractante || "—"}</td>
                      <td className="rowsub">{p.dateLimiteSoumission || "—"}</td>
                      <td className="rowsub" style={late ? { color: "var(--red-dark)", fontWeight: 600 } : undefined}>{leftLabel(left)}</td>
                      <td><ProgressBar pct={avg} /><div className="rowsub">{avg}%</div></td>
                      <td><span className="tag" style={{ background: st.bg, color: st.c }}>{st.l}</span></td>
                      <td><button type="button" className="btn ghost sm" onClick={() => openProcedureAOModal(p.id || p.ref)}>Détail</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        </Panel>
      ) : null}

      {onglet === "timeline" || onglet === "tous" ? (
        <Panel title="Timelines par projet" count={`${(onglet === "tous" ? actifs : enCours.concat(prospects.filter((p) => !enCours.includes(p)))).length}`} sub="Phases, dates de début / fin et jalons.">
          {(onglet === "tous" ? actifs : enCours.length ? enCours : actifs).length === 0 ? (
            <div className="empty">Aucun projet à afficher sur la timeline.</div>
          ) : null}
          {(onglet === "tous" ? actifs : (enCours.length ? enCours : actifs)).slice(0, 25).map((p: any) => {
            const avg = avancementProjet(p);
            const late = projetEnRetard(p);
            const left = joursAvantDate(p.dateFinPrevue);
            const phases: any[] = p.phases || [];
            return (
              <div
                key={p.id || p.ref}
                style={{
                  border: `1px solid ${late ? "var(--red)" : "var(--gray-100)"}`,
                  borderRadius: 10, padding: "12px 14px", marginBottom: 12,
                  background: late ? "var(--red-bg)" : undefined,
                }}
              >
                <div className="stat-row" style={{ marginBottom: 8 }}>
                  <span>
                    <b>{p.ref}</b> — {p.nom}{" "}
                    {projetStatutBadge(p)}
                    {projetEstProspect(p) ? <span className="tag" style={{ marginLeft: 6, background: "var(--blue-bg)", color: "var(--blue-dark)" }}>Prospect</span> : null}
                  </span>
                  <span className="v">{avg}%</span>
                </div>
                <div className="rowsub" style={{ marginBottom: 8 }}>
                  Responsable : {p.assigneA || "—"} · Début {p.dateDebut || "—"} → Échéance {p.dateFinPrevue || "—"}
                  {left != null ? ` · ${leftLabel(left)}` : ""}
                  {p.budgetPrevisionnel ? ` · Budget ${fmtGNF(p.budgetPrevisionnel)}` : ""}
                </div>
                <ProgressBar pct={avg} style={{ marginBottom: 10 }} />
                {phases.length === 0 ? (
                  <div className="rowsub">Pas encore de phases structurées.</div>
                ) : (
                  <div style={{ display: "grid", gap: 6 }}>
                    {phases.map((ph: any, i: number) => {
                      const pct = avancementPhase(ph);
                      const phLeft = joursAvantDate(ph.dateFin);
                      const phLate = phLeft != null && phLeft < 0 && ph.statut !== "termine";
                      return (
                        <div key={ph.id || i} style={{ display: "grid", gridTemplateColumns: "28px 1fr 120px 90px 70px", gap: 8, alignItems: "center", fontSize: 13 }}>
                          <span className="rowsub">{i + 1}.</span>
                          <span style={{ fontWeight: pct === 100 ? 400 : 600, textDecoration: pct === 100 ? "line-through" : undefined }}>{ph.nom}</span>
                          <span className="rowsub">{ph.dateDebut || "—"} → {ph.dateFin || "—"}</span>
                          <span className="rowsub" style={phLate ? { color: "var(--red-dark)", fontWeight: 600 } : undefined}>
                            {ph.dateFin ? leftLabel(phLeft) : "—"}
                          </span>
                          <span className="rowsub">{pct}%</span>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div style={{ marginTop: 10 }}>
                  <button type="button" className="btn gold sm" onClick={() => openProjetExtensionModal(p.id || p.ref)}>Voir le détail</button>
                </div>
              </div>
            );
          })}
        </Panel>
      ) : null}

      {onglet === "echeances" ? (
        <Panel title="Échéances & deadlines" count={`${echeancesProches.length}`} sub="Jalons projets, fins de phase et limites AO (triés par urgence, horizon 30 j + retards).">
          <TableWrap>
            <table>
              <thead><tr><th>Quand</th><th>Type</th><th>Jalon</th><th>Projet / AO</th><th>Date</th><th></th></tr></thead>
              <tbody>
                {echeancesProches.length === 0 ? <EmptyRow cols={6}>Aucune échéance dans les 30 jours.</EmptyRow> : null}
                {echeancesProches.slice(0, 60).map((j, i) => {
                  const kindLabel = j.kind === "ao" ? "AO" : j.kind === "fin" ? "Projet" : j.kind === "phase" ? "Phase" : "Début";
                  return (
                    <tr key={`${j.projetRef}-${j.kind}-${j.date}-${i}`} style={j.late ? { background: "var(--red-bg)" } : j.urgent ? { background: "var(--gold-light)" } : undefined}>
                      <td className="rowsub" style={j.late ? { color: "var(--red-dark)", fontWeight: 700 } : undefined}>{leftLabel(j.left)}</td>
                      <td><span className="tag tag-neutral">{kindLabel}</span></td>
                      <td className="rowtitle">{j.label}</td>
                      <td>
                        <div className="ref">{j.projetRef}</div>
                        <div className="rowsub">{j.projetNom}</div>
                      </td>
                      <td className="rowsub">{j.date}</td>
                      <td>
                        {j.kind === "ao" ? (
                          <button type="button" className="btn ghost sm" onClick={() => openProcedureAOModal((j as any).aoId || j.projetRef)}>Ouvrir</button>
                        ) : (
                          <button type="button" className="btn ghost sm" onClick={() => openProjetExtensionModal(j.projetRef!)}>Ouvrir</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
          {aoLimite.length > 0 ? (
            <div className="rowsub" style={{ marginTop: 10 }}>{aoLimite.length} AO avec limite de soumission ≤ 14 jours.</div>
          ) : null}
        </Panel>
      ) : null}
    </>
  );
}

function transitCiterneStatut(ct: any): "a_charger" | "en_route" | "livre" {
  if (ct.statut === "livree") return "livre";
  if (ct.statut === "chargee" || ct.statut === "en_livraison") return "en_route";
  return "a_charger";
}

/** Consultation DG/DGA — file Transitaire (produits à déplacer, statuts, SLA). */
export function ViewDG_transitaire() {
  const data = useData();
  const [filtre, setFiltre] = useState<"a_charger" | "en_route" | "livre" | "tous" | "retards">("a_charger");
  const cfg = getAppConfig();
  const slaH = Math.max(1, Number(cfg.transitChargementSlaHeures) || 12);
  const alerteJ = Math.max(1, Number(cfg.transitAlerteAttenteJours) || 2);

  const rows: { c: any; ct: any; idx: number; st: "a_charger" | "en_route" | "livre" }[] = [];
  for (const c of scoped<any>(data.commandesClients || [])) {
    (c.citernes || []).forEach((ct: any, idx: number) => {
      if (!ct.quantite) return;
      const st = transitCiterneStatut(ct);
      if (st === "a_charger" && !["en_cours", "attente_operations"].includes(c.statut)) return;
      rows.push({ c, ct, idx, st });
    });
  }

  const aCharger = rows.filter((r) => r.st === "a_charger");
  const enRoute = rows.filter((r) => r.st === "en_route");
  const livres = rows.filter((r) => r.st === "livre");
  const isLate = (c: any, ct: any) => {
    const jours = Number(c.jours) || 0;
    if (jours * 24 >= slaH || jours >= alerteJ) return true;
    const base = ct.dateCreation || c.dateCreation || c.dateOperations;
    if (!base) return false;
    const t = Date.parse(String(base).slice(0, 10));
    if (Number.isNaN(t)) return false;
    const heures = (Date.now() - t) / 3600000;
    return heures >= slaH;
  };
  const retards = aCharger.filter(({ c, ct }) => isLate(c, ct));
  const litresAttente = aCharger.reduce((s, r) => s + (Number(r.ct.quantite) || 0), 0);
  const litresRoute = enRoute.reduce((s, r) => s + (Number(r.ct.quantite) || 0), 0);
  const chargesAuj = enRoute.filter((r) => String(r.ct.dateChargement || "").startsWith(String(data.today))).length
    + livres.filter((r) => String(r.ct.dateChargement || "").startsWith(String(data.today))).length;

  const mouvements = (data.mouvementsStock || [])
    .filter((m: any) => m.type === "sortie")
    .slice()
    .reverse()
    .slice(0, 25);

  let list = rows;
  if (filtre === "a_charger") list = aCharger;
  else if (filtre === "en_route") list = enRoute;
  else if (filtre === "livre") list = livres;
  else if (filtre === "retards") list = retards;

  list = list.slice().sort((a, b) => Number(isLate(b.c, b.ct)) - Number(isLate(a.c, a.ct)) || (Number(b.c.jours) || 0) - (Number(a.c.jours) || 0));

  const statutTag = (st: string) => {
    if (st === "livre") return <span className="tag tag-complete">Livré</span>;
    if (st === "en_route") return <span className="tag" style={{ background: "var(--gold2-bg)", color: "var(--gold2-dark)" }}>En route</span>;
    return <span className="tag" style={{ background: "var(--red-bg)", color: "var(--red-dark)" }}>À charger</span>;
  };

  return (
    <>
      <Panel
        title="Transitaire — vue Direction Générale"
        sub={`Consultation des mouvements produit et statuts de chargement. SLA ${slaH} h · alerte ${alerteJ} j. L'action « Chargé » reste au Transitaire.`}
      >
        <KpiGrid cols={4}>
          <Kpi label="À charger" value={aCharger.length} tone={aCharger.length ? "danger" : undefined} onClick={() => setFiltre("a_charger")} />
          <Kpi label="En route" value={enRoute.length} tone="gold" onClick={() => setFiltre("en_route")} />
          <Kpi label="Livrés" value={livres.length} tone="success" onClick={() => setFiltre("livre")} />
          <Kpi label="Retards SLA" value={retards.length} tone={retards.length ? "danger" : undefined} onClick={() => setFiltre("retards")} />
        </KpiGrid>
        <div style={{ marginTop: 10 }}>
          <KpiGrid cols={4}>
            <Kpi label="Litres à déplacer" value={fmtLitres(litresAttente)} />
            <Kpi label="Litres en route" value={fmtLitres(litresRoute)} />
            <Kpi label="Chargés aujourd'hui" value={chargesAuj} />
            <Kpi label="Citernes suivies" value={rows.length} onClick={() => setFiltre("tous")} />
          </KpiGrid>
        </div>
        <div className="row wrap" style={{ gap: 8, marginTop: 14 }}>
          <button type="button" className={`btn sm ${filtre === "a_charger" ? "gold" : "ghost"}`} onClick={() => setFiltre("a_charger")}>À charger</button>
          <button type="button" className={`btn sm ${filtre === "en_route" ? "gold" : "ghost"}`} onClick={() => setFiltre("en_route")}>En route</button>
          <button type="button" className={`btn sm ${filtre === "livre" ? "gold" : "ghost"}`} onClick={() => setFiltre("livre")}>Livrés</button>
          <button type="button" className={`btn sm ${filtre === "retards" ? "gold" : "ghost"}`} onClick={() => setFiltre("retards")}>Retards</button>
          <button type="button" className={`btn sm ${filtre === "tous" ? "gold" : "ghost"}`} onClick={() => setFiltre("tous")}>Tous</button>
          <span style={{ width: 1, background: "var(--gray-200)", margin: "0 4px" }} />
          <button type="button" className="btn ghost sm" onClick={() => go("bons_a_charger")}>Détail à charger</button>
          <button type="button" className="btn ghost sm" onClick={() => go("bons_charges")}>Bons chargés</button>
          <button type="button" className="btn ghost sm" onClick={() => go("stock_temps_reel")}>Stock temps réel</button>
        </div>
      </Panel>

      <Panel title="Pipeline produit — statut" count={`${list.length}`} sub="À charger → En route (chargé) → Livré (Opérations).">
        <TableWrap>
          <table>
            <thead>
              <tr>
                <th>Réf.</th><th>Client</th><th>Produit</th><th>Qty</th><th>Destination</th>
                <th>Statut</th><th>Âge / SLA</th><th>BL</th><th>Camion</th><th></th>
              </tr>
            </thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={10}>Aucun mouvement dans ce filtre.</EmptyRow> : null}
              {list.slice(0, 80).map(({ c, ct, idx, st }) => {
                const late = st === "a_charger" && isLate(c, ct);
                return (
                  <tr key={`${c.id}-${idx}`} style={late ? { background: "var(--red-bg)" } : st === "en_route" ? { background: "var(--gold-light)" } : undefined}>
                    <td className="ref">{c.ref}{late ? <div className="lateflag">Retard SLA</div> : null}</td>
                    <td className="rowtitle">{c.client}</td>
                    <td className="rowsub">{c.produitCarburant || c.objet || "—"}</td>
                    <td className="rowsub">{ct.quantite ? `${ct.quantite} L` : "—"}</td>
                    <td className="rowsub">{c.destination || c.lieuLivraison || "—"}</td>
                    <td>{statutTag(st)}</td>
                    <td className="rowsub" style={late ? { color: "var(--red-dark)", fontWeight: 600 } : undefined}>
                      {c.jours != null ? `${c.jours} j` : "—"}
                      {late ? ` · ≥ ${slaH} h` : ""}
                    </td>
                    <td className="rowsub">{ct.numeroBLReel || "—"}</td>
                    <td className="rowsub">{ct.plaque ? `${ct.plaque}${ct.chauffeur ? ` · ${ct.chauffeur}` : ""}` : "—"}</td>
                    <td>
                      <button
                        type="button"
                        className="btn ghost sm"
                        onClick={() => go(st === "a_charger" ? "bons_a_charger" : "bons_charges")}
                      >
                        Voir
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel title="Sorties stock récentes (mouvements produit)" count={`${mouvements.length}`} sub="Sorties enregistrées au passage « Chargé » du Transitaire.">
        <TableWrap>
          <table>
            <thead><tr><th>Date</th><th>Produit</th><th>Quantité</th><th>Référence BL</th><th>Filiale</th></tr></thead>
            <tbody>
              {mouvements.length === 0 ? <EmptyRow cols={5}>Aucune sortie stock récente.</EmptyRow> : null}
              {mouvements.map((m: any, i: number) => (
                <tr key={`${m.reference || i}-${m.date}-${i}`}>
                  <td className="rowsub">{m.date || "—"}</td>
                  <td className="rowtitle">{m.produit}</td>
                  <td className="rowsub">{fmtLitres(m.quantite)}</td>
                  <td className="ref">{m.reference || "—"}</td>
                  <td className="rowsub">{m.filiale || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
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
  const exceptions = commandesClients.filter((c: any) => ["rejetee_client", "refusee_seuil", "refusee_dg"].includes(c.statut));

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
