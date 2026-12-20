import { useState, type ReactNode } from "react";
import { Download, FileText, Paperclip, PlusCircle, Printer, Contact } from "lucide-react";
import { scoped, useData } from "@/store/data";
import { currentPerson, currentRole, go } from "@/store/session";
import { openFournisseurAutreModal } from "./transporteurs";
import { PJ, ACCEPT_DOCUMENTS } from "@/lib/documents";
import { fmtGNF, fmtM } from "@/lib/format";
import { CATEGORIES, CatTag, Late, demandeStatutDetaille, demandeStatutDetailleClass, statutLabel } from "@/lib/statuts";
import { FILIALE } from "@/lib/config";
import { canRequestDeletion } from "@/lib/deletionRequests";
import { getAppConfig } from "@/store/appConfig";
import { Distrib, EmptyRow, Greet, Kpi, KpiGrid, Panel, TableWrap } from "@/components/kit";
import { imprimerExpressionBesoin, exporterRapportAchats } from "@/modules/shared";
import { contratJoursAvantEcheance, contratsFournisseursExpirantBientot, fournisseursDocsExpirantBientot } from "@/modules/commercial";
import {
  achatsBcFileChange, achatsReceptionFacture, achatsValider, bcUploading, controleRejeterFournisseurAchat, controleRenvoyerFournisseurIncomplet,
  controleValiderFournisseurAchat, dgRejeterFournisseurAchat, dgRenvoyerFournisseurIncomplet, dgValiderFournisseurAchat, imprimerBonCommande, supprimerDemandeAchat,
} from "./actions";
import { openConsultationModal, openDemandeTracabilite, openModifierFactureDemandeModal, openReceptionModal } from "./modals";
import { montantDemandeAchat, RED_TAG, SimpleTablePanelAchats, repartitionCategorieAchats } from "./helpers";

const s = (n: number) => (n > 1 ? "s" : "");

function Alert({ ok, tt, ds }: { ok?: boolean; tt: ReactNode; ds: ReactNode }) {
  return (
    <div className="alert-item">
      <span className={`ic ${ok ? "ok" : "warn"}`}>{ok ? "✓" : "!"}</span>
      <div><div className="tt">{tt}</div><div className="ds">{ds}</div></div>
    </div>
  );
}

function BtnImprimerEB({ d, label }: { d: any; label?: string }) {
  return <button className="btn ghost sm" onClick={() => imprimerExpressionBesoin(d.ref)}><Printer size={13} /> {label || "Imprimer"}</button>;
}

/** Action button for a request in progress: validation, then direct supplier selection by Achats. */
export function achatsActionBtn(d: any): ReactNode {
  if (d.statut === "attente_achats") return <button className="btn gold validate-action" onClick={() => achatsValider(d.id)}>Valider — transmettre au DG</button>;
  if (d.statut === "consultation_fournisseurs") return <button className="btn gold" onClick={() => openConsultationModal(d.id)}>Sélectionner le fournisseur</button>;
  return null;
}

export function receptionStatutTag(d: any): ReactNode {
  if (d.statut !== "bc_emis") return <span className="tag tag-marchandises">Facture reçue — AP créée</span>;
  if (!d.receptionStatut) return <span className="tag tag-neutral">En attente de réception</span>;
  if (d.receptionStatut === "conforme") return <span className="tag tag-marchandises">Réception conforme</span>;
  if (d.receptionStatut === "partielle") return <span className="tag tag-neutral" style={{ color: "var(--gold-dark,#946200)" }}>Réception partielle</span>;
  return <span className="tag" style={{ background: "var(--red-bg)", color: "var(--red-dark)" }}>⚠ Litige livraison</span>;
}

export function receptionActionBtn(d: any): ReactNode {
  if (d.statut !== "bc_emis") return null;
  if (!d.receptionStatut) return <button className="btn ghost sm" onClick={() => openReceptionModal(d.id)}>Confirmer réception marchandise</button>;
  if (d.receptionStatut === "non_conforme") return <button className="btn danger sm" onClick={() => openReceptionModal(d.id, true)}>Résoudre le litige</button>;
  return <button className="btn ghost sm" onClick={() => achatsReceptionFacture(d.id)}>Recevoir la facture fournisseur</button>;
}

export function bcFichierCell(d: any, canManage = true): ReactNode {
  const uploading = bcUploading === d.id;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      {d.bcFichier ? <span className="rowsub"><PJ value={d.bcFichier} /></span> : <span className="rowsub" style={{ color: "var(--text-2)" }}>Aucun document</span>}
      {canManage ? (
        <label className="btn ghost sm" style={{ cursor: "pointer", margin: 0 }}>
          {uploading ? "Envoi..." : d.bcFichier ? "Remplacer" : "Joindre le BC"}
          <input type="file" accept={ACCEPT_DOCUMENTS} style={{ display: "none" }} disabled={uploading} onChange={(e) => achatsBcFileChange(d.id, e.target)} />
        </label>
      ) : null}
    </div>
  );
}

export function ViewAchats_dashboard() {
  const data = useData();
  const demandes = scoped(data.demandes || []);
  const attente = demandes.filter((d: any) => d.statut === "attente_achats");
  const aComparer = demandes.filter((d: any) => d.statut === "consultation_fournisseurs");
  const bcEmis = demandes.filter((d: any) => d.statut === "bc_emis" || d.statut === "cloture_achat");
  const engage = bcEmis.reduce((t: number, d: any) => t + (d.offreRetenue ? d.offreRetenue.montant : d.montant), 0);
  const rows = [...attente, ...aComparer].sort((a: any, b: any) => b.jours - a.jours);
  const rep = repartitionCategorieAchats([...attente, ...aComparer, ...bcEmis]);

  const alerts: ReactNode[] = [];
  const frnDocsExpirants = fournisseursDocsExpirantBientot() || [];
  if (frnDocsExpirants.length > 0) alerts.push(<Alert key="frn" tt={`${frnDocsExpirants.length} fournisseur${s(frnDocsExpirants.length)} avec documents administratifs expirés ou proches de l'échéance`} ds="Voir Fournisseurs" />);
  const ctExpirants = contratsFournisseursExpirantBientot() || [];
  if (ctExpirants.length > 0) {
    const expires = ctExpirants.filter((c: any) => contratJoursAvantEcheance(c) < 0).length;
    alerts.push(<Alert key="ct" tt={`${ctExpirants.length} contrat${s(ctExpirants.length)} fournisseur${s(ctExpirants.length)} ${expires > 0 ? "expiré(s) ou proche(s) de l'échéance" : "proche(s) de l'échéance"}`} ds="Voir Gestion des contrats fournisseurs" />);
  }
  const litiges = bcEmis.filter((d: any) => d.receptionStatut === "non_conforme");
  if (litiges.length > 0) alerts.push(<Alert key="lit" tt={`${litiges.length} litige${s(litiges.length)} de livraison en cours`} ds="Paiement bloqué — voir Bons de commande" />);
  const enRetard = rows.filter((r: any) => r.jours >= 4);
  if (enRetard.length > 0) alerts.push(<Alert key="ret" tt={`${enRetard.length} demande${s(enRetard.length)} en attente depuis plus de 4 jours`} ds="Voir tableau principal" />);
  alerts.push(<Alert key="bc" ok tt={`${bcEmis.length} bon${s(bcEmis.length)} de commande émis ce mois`} ds={`Total ${fmtGNF(engage)}`} />);

  return (
    <>
      <Greet title={`Bonjour, ${currentPerson().split(" ")[0]}`} sub={`${data.today}, ${data.heure} — ${rows.length} demande${s(rows.length)} attendent votre action`} />
      <KpiGrid>
        <Kpi label="En attente de validation" value={String(attente.length).padStart(2, "0")} tone={attente.length > 0 ? "danger" : undefined} />
        <Kpi label="Devis reçus à comparer" value={String(aComparer.length).padStart(2, "0")} />
        <Kpi label="Bons de commande — août" value={bcEmis.length} />
        <Kpi label="Montant engagé — août" value={fmtM(engage)} sub="GNF" />
        <Kpi label="Économies négociées" value={fmtM(bcEmis.reduce((t: number, d: any) => t + (d.economieRealisee || 0), 0))} sub="GNF — écart devis retenu / plus cher" />
      </KpiGrid>
      <div className="layout2">
        <div>
          <Panel title="Demandes en attente de votre validation" count={`${rows.length} demandes — triées par urgence`}>
            <TableWrap>
              <table>
                <thead><tr><th>Référence</th><th>Demande</th><th>Filiale</th><th>Date d'émission</th><th>Catégorie</th><th>Montant</th><th></th></tr></thead>
                <tbody>
                  {rows.length === 0 ? <EmptyRow cols={7}>Aucune demande en attente.</EmptyRow> : null}
                  {rows.map((d: any) => (
                    <tr key={d.id}>
                      <td className="ref">{d.ref}</td>
                      <td><div className="rowtitle">{d.titre}</div><div className="rowsub">{d.service} — {d.demandeur || ""}</div><Late jours={d.jours} seuil={4} /></td>
                      <td><span className="tag tag-neutral">{d.filiale || "—"}</span></td>
                      <td className="rowsub">{d.dateCreation || d.dateBesoin || "—"}</td>
                      <td><CatTag cat={d.categorie} /></td>
                      <td>{montantDemandeAchat(d)}</td>
                      <td>
                        {achatsActionBtn(d)}{" "}
                        <BtnImprimerEB d={d} />{" "}
                        {canRequestDeletion("demandes_achat") ? <button className="btn danger sm" onClick={() => supprimerDemandeAchat(d.id)}>Demander la suppression</button> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </Panel>
        </div>
        <div>
          <Panel title="Répartition des achats"><Distrib items={rep} /></Panel>
          <Panel title="Alertes">{alerts}</Panel>
          <Panel title="Actions rapides">
            <div className="quicklink" onClick={() => {
              const d = aComparer[0];
              if (d) openConsultationModal(d.id);
              else go("fournisseurs");
            }}><PlusCircle size={14} /> Lancer une consultation fournisseurs</div>
            <div className="quicklink" onClick={() => openFournisseurAutreModal()}><Contact size={14} /> Ajouter un fournisseur</div>
            <div className="quicklink" onClick={() => exporterRapportAchats()}><Download size={14} /> Exporter le rapport des achats (Excel)</div>
          </Panel>
        </div>
      </div>
      <ViewAchats_suiviProcessus />
    </>
  );
}

/** Full traceability, for Achats, of every request beyond their own validation (DG, Contrôle Interne, payment). */
export function ViewAchats_suiviProcessus() {
  const data = useData();
  const list = scoped(data.demandes || []).slice().sort((a: any, b: any) => (b.dateCreation || "").localeCompare(a.dateCreation || "")).slice(0, 40);
  return (
    <Panel title="Suivi du processus — toutes les demandes" count={`${list.length} dossier${s(list.length)} récent${s(list.length)}`}>
      <div className="rowsub" style={{ marginBottom: 10 }}>Statut réel de chaque dossier, y compris après la validation du DG et, une fois l'autorisation de paiement créée, l'étape où en est le Contrôle Interne.</div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Demande</th><th>Filiale</th><th>Date d'émission</th><th>Statut</th><th>Pièce jointe</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={7}>Aucune demande pour l'instant.</EmptyRow> : null}
            {list.map((d: any) => (
              <tr key={d.id}>
                <td className="ref">{d.ref}</td>
                <td><div className="rowtitle">{d.titre}</div><div className="rowsub">{d.service} — {d.demandeur || ""}</div></td>
                <td><span className="tag tag-neutral">{d.filiale || "—"}</span></td>
                <td className="rowsub">{d.dateCreation || d.dateBesoin || "—"}</td>
                <td><span className={`tag ${demandeStatutDetailleClass(d)}`}>{demandeStatutDetaille(d)}</span></td>
                <td className="rowsub">{d.offreRetenue && d.offreRetenue.factureFichier ? <PJ value={d.offreRetenue.factureFichier} /> : "—"}</td>
                <td><button className="btn ghost sm" onClick={() => openModifierFactureDemandeModal(d.id)}>Modifier</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/** Complete purchase history with real status and per-file traceability. */
export function ViewAchats_historique() {
  const data = useData();
  const [filtreFiliale, setFiltreFiliale] = useState("");
  const [filtreStatut, setFiltreStatut] = useState("");
  const toutes = scoped(data.demandes || []).slice().sort((a: any, b: any) => (b.dateCreation || "").localeCompare(a.dateCreation || ""));
  const filiales = [...new Set(toutes.map((d: any) => d.filiale).filter(Boolean))] as string[];
  const statuts = [...new Set(toutes.map((d: any) => d.statut))] as string[];
  const list = toutes.filter((d: any) => (!filtreFiliale || d.filiale === filtreFiliale) && (!filtreStatut || d.statut === filtreStatut));
  return (
    <Panel title="Historique des achats" count={`${list.length} dossier${s(list.length)}${filtreFiliale || filtreStatut ? ` (sur ${toutes.length})` : ""}`}>
      <div className="rowsub" style={{ marginBottom: 10 }}>Tous les achats émis, avec leur statut réel — validation Achats, confirmation DG, bon de commande, clôture, puis suivi de l'autorisation de paiement (Contrôle Interne, DG/DGA) — et le détail complet de traçabilité pour chaque dossier.</div>
      <div style={{ display: "flex", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
        <select className="field-input" style={{ maxWidth: 220 }} value={filtreFiliale} onChange={(e) => setFiltreFiliale(e.target.value)}>
          <option value="">Toutes les filiales</option>
          {filiales.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <select className="field-input" style={{ maxWidth: 260 }} value={filtreStatut} onChange={(e) => setFiltreStatut(e.target.value)}>
          <option value="">Tous les statuts</option>
          {statuts.map((st) => <option key={st} value={st}>{statutLabel(st)}</option>)}
        </select>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Demande</th><th>Filiale</th><th>Date d'émission</th><th>Montant</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={7}>Aucun dossier pour ces filtres.</EmptyRow> : null}
            {list.map((d: any) => (
              <tr key={d.id}>
                <td className="ref">{d.ref}</td>
                <td><div className="rowtitle">{d.titre}</div><div className="rowsub">{d.service} — {d.demandeur || ""}</div></td>
                <td><span className="tag tag-neutral">{d.filiale || "—"}</span></td>
                <td className="rowsub">{d.dateCreation || d.dateBesoin || "—"}</td>
                <td className="amount">{fmtGNF(d.offreRetenue ? d.offreRetenue.montant : d.montant)}</td>
                <td><span className={`tag ${demandeStatutDetailleClass(d)}`}>{demandeStatutDetaille(d)}</span></td>
                <td><button className="btn ghost sm" onClick={() => openDemandeTracabilite(d.id)}>Traçabilité</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export function ViewAchats_filtre({ cat }: { cat?: string }) {
  const data = useData();
  const list = scoped(data.demandes || []).filter((d: any) => (d.statut === "attente_achats" || d.statut === "consultation_fournisseurs") && (!cat || d.categorie === cat));
  return (
    <SimpleTablePanelAchats
      title={cat ? `Achats — ${CATEGORIES[cat] ? CATEGORIES[cat].label : cat}` : "Demandes d'achat"}
      rows={list.map((d: any) => ({
        key: d.id, ref: d.ref, titre: d.titre, sub: `${d.service} — ${d.filiale}`, montant: montantDemandeAchat(d), cat: d.categorie,
        date: d.dateCreation || d.dateBesoin || "—",
        action: <>{achatsActionBtn(d)} <BtnImprimerEB d={d} /></>,
      }))}
    />
  );
}

export function ViewAchats_filtreType({ type }: { type: "local" | "international" | string }) {
  const data = useData();
  const list = scoped(data.demandes || []).filter((d: any) => (d.statut === "attente_achats" || d.statut === "consultation_fournisseurs") && d.typeAchat === type);
  const panel = (
    <SimpleTablePanelAchats
      title={type === "international" ? "Achats internationaux" : "Achats locaux"}
      rows={list.map((d: any) => ({
        key: d.id, ref: d.ref, titre: d.titre, sub: `${d.service} — ${d.filiale}${d.pays ? ` — ${d.pays}` : ""}`, montant: montantDemandeAchat(d), cat: d.categorie,
        date: d.dateCreation || d.dateBesoin || "—",
        action: <>{achatsActionBtn(d)} <BtnImprimerEB d={d} /></>,
      }))}
    />
  );
  if (type !== "international" || list.length === 0) return panel;
  return (
    <>
      {panel}
      <Panel title="Détails logistique & douane">
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Incoterm</th><th>Devise</th><th>Taux de change</th><th>Délai douane estimé</th><th>Transitaire</th></tr></thead>
            <tbody>
              {list.map((d: any) => (
                <tr key={d.id}>
                  <td className="ref">{d.ref}</td>
                  <td>{d.incoterm || "—"}</td>
                  <td>{d.devise || "—"}</td>
                  <td className="rowsub">{d.tauxChange || "—"}</td>
                  <td className="rowsub">{d.delaiDouaneEstime || "—"}</td>
                  <td className="rowsub">{d.transitaire || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

export function ViewAchats_bc() {
  const data = useData();
  const canManage = ["achats", "administrateur"].includes(currentRole()?.key);
  const demandes = scoped(data.demandes || []);
  const list = demandes.filter((d: any) => d.statut === "bc_emis" || d.statut === "cloture_achat");
  const pendingStatuses = new Set([
    "attente_achats",
    "attente_dg",
    "consultation_fournisseurs",
    "attente_validation_fournisseur",
    "attente_validation_dg_fournisseur",
  ]);
  const pending = demandes.filter((d: any) => pendingStatuses.has(d.statut));
  return (
    <>
      <Panel title="Bons de commande émis" count={`${list.length} dossiers`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Dossier</th><th>Filiale</th><th>Date d'émission</th><th>Fournisseur retenu</th><th>Montant</th><th>Document BC</th><th>Statut</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={9}>Aucun bon de commande émis pour l'instant.</EmptyRow> : null}
              {list.map((d: any) => (
                <tr key={d.id}>
                  <td className="ref">{d.ref}</td>
                  <td>
                    <div className="rowtitle">{d.titre}</div>
                    {d.receptionCommentaire ? <div className="rowsub" style={{ marginTop: 4 }}><FileText size={12} /> {d.receptionCommentaire}</div> : null}
                    {d.receptionBlFichier ? <div className="rowsub" style={{ marginTop: 4 }}><Paperclip size={12} /> BL : <PJ value={d.receptionBlFichier} /></div> : null}
                  </td>
                  <td><span className="tag tag-neutral">{d.filiale || "—"}</span></td>
                  <td className="rowsub">{d.dateCreation || d.dateBesoin || "—"}</td>
                  <td>{d.offreRetenue ? d.offreRetenue.fournisseur : "—"}</td>
                  <td className="amount">{fmtGNF(d.offreRetenue ? d.offreRetenue.montant : d.montant)}</td>
                  <td>
                    {bcFichierCell(d, canManage)}
                    <div className="bc-print-actions" style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                      <button className="btn ghost sm" onClick={() => imprimerBonCommande(d.ref)}>Imprimer le BC</button>
                      <BtnImprimerEB d={d} label="Imprimer l'expression de besoin" />
                    </div>
                  </td>
                  <td>{receptionStatutTag(d)}</td>
                  <td>{canManage ? receptionActionBtn(d) : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel
        title="Demandes en cours — BC non émis"
        count={`${pending.length} dossiers`}
        sub="Ces demandes attendent une validation ou la sélection du fournisseur avant l'émission du bon de commande."
      >
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Dossier</th><th>Filiale</th><th>Fournisseur retenu</th><th>Montant</th><th>Étape actuelle</th></tr></thead>
            <tbody>
              {pending.length === 0 ? <EmptyRow cols={6}>Aucune demande en attente d'émission d'un bon de commande.</EmptyRow> : null}
              {pending.map((d: any) => (
                <tr key={d.id}>
                  <td className="ref">{d.ref}</td>
                  <td>
                    <div className="rowtitle">{d.titre}</div>
                    <div className="rowsub">{d.dateCreation || d.dateBesoin || "—"}</div>
                  </td>
                  <td><span className="tag tag-neutral">{d.filiale || "—"}</span></td>
                  <td>{d.offreRetenue ? d.offreRetenue.fournisseur : "—"}</td>
                  <td className="amount">{fmtGNF(d.offreRetenue ? d.offreRetenue.montant : d.montant)}</td>
                  <td><span className={`tag ${demandeStatutDetailleClass(d)}`}>{statutLabel(d.statut)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

function IncompletTag() {
  return <span className="tag" style={RED_TAG}>Dossier incomplet — fournisseur non enregistré (incident technique)</span>;
}

export function ViewControle_fournisseurAchatAValider() {
  const data = useData();
  const list = scoped(data.demandes || []).filter((d: any) => d.statut === "attente_validation_fournisseur");
  return (
    <Panel title={`Sélection fournisseur à valider (achats > ${fmtGNF(getAppConfig().seuilValidationFournisseur)})`} count={`${list.length} dossier${s(list.length)} en attente`}>
      <div className="rowsub" style={{ marginBottom: 10 }}>Au-delà de ce montant, le fournisseur choisi directement par les Achats doit être visé par le Contrôle Interne, puis validé par la Direction, avant émission du bon de commande.</div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Demande</th><th>Filiale</th><th>Fournisseur proposé</th><th>Montant</th><th>Facture</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={7}>Aucun dossier en attente.</EmptyRow> : null}
            {list.map((d: any) => {
              const o = d.offreRetenue;
              const head = (
                <>
                  <td className="ref">{d.ref}</td>
                  <td><div className="rowtitle">{d.titre}</div><div className="rowsub">{d.service} — {d.demandeur || ""}</div></td>
                  <td><span className="tag tag-neutral">{d.filiale || "—"}</span></td>
                </>
              );
              if (!o || !o.fournisseur) {
                return (
                  <tr key={d.id}>
                    {head}
                    <td colSpan={3}><IncompletTag /></td>
                    <td><button className="btn sm" onClick={() => controleRenvoyerFournisseurIncomplet(d.id)}>Renvoyer aux Achats</button></td>
                  </tr>
                );
              }
              return (
                <tr key={d.id}>
                  {head}
                  <td className="rowtitle">{o.fournisseur}</td>
                  <td className="amount">{fmtGNF(o.montant)}</td>
                  <td>{o.factureFichier ? <PJ value={o.factureFichier} /> : "—"}</td>
                  <td>
                    <button className="btn gold sm" onClick={() => controleValiderFournisseurAchat(d.id)}>Viser &amp; transmettre à la Direction</button>{" "}
                    <button className="btn danger sm" onClick={() => controleRejeterFournisseurAchat(d.id)}>Refuser</button>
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

export function ViewDG_fournisseurAchatAValider() {
  const data = useData();
  const list = (data.demandes || []).filter((d: any) => d.statut === "attente_validation_dg_fournisseur" && d.filiale === FILIALE);
  return (
    <Panel title={`Fournisseur à valider (achats > ${fmtGNF(getAppConfig().seuilValidationFournisseur)})`} count={`${list.length} dossier${s(list.length)} en attente`}>
      <div className="rowsub" style={{ marginBottom: 10 }}>Déjà visés par le Contrôle Interne — validation finale de la Direction avant émission du bon de commande.</div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Demande</th><th>Filiale</th><th>Fournisseur proposé</th><th>Montant</th><th>Facture</th><th>Visé par le Contrôle</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={8}>Aucun dossier en attente.</EmptyRow> : null}
            {list.map((d: any) => {
              const o = d.offreRetenue;
              const head = (
                <>
                  <td className="ref">{d.ref}</td>
                  <td><div className="rowtitle">{d.titre}</div><div className="rowsub">{d.service} — {d.demandeur || ""}</div></td>
                  <td><span className="tag tag-neutral">{d.filiale || "—"}</span></td>
                </>
              );
              if (!o || !o.fournisseur) {
                return (
                  <tr key={d.id}>
                    {head}
                    <td colSpan={4}><IncompletTag /></td>
                    <td><button className="btn sm" onClick={() => dgRenvoyerFournisseurIncomplet(d.id)}>Renvoyer aux Achats</button></td>
                  </tr>
                );
              }
              return (
                <tr key={d.id}>
                  {head}
                  <td className="rowtitle">{o.fournisseur}</td>
                  <td className="amount">{fmtGNF(o.montant)}</td>
                  <td>{o.factureFichier ? <PJ value={o.factureFichier} /> : "—"}</td>
                  <td className="rowsub">{d.controleValideFournisseurPar || "—"}{d.controleValideFournisseurLe ? ` — ${d.controleValideFournisseurLe}` : ""}</td>
                  <td>
                    <button className="btn gold sm validate-action" onClick={() => dgValiderFournisseurAchat(d.id)}>Valider &amp; émettre le BC</button>{" "}
                    <button className="btn danger sm" onClick={() => dgRejeterFournisseurAchat(d.id)}>Refuser</button>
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
