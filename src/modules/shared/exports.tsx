import type { ReactNode } from "react";
import { AlertTriangle, FileSpreadsheet } from "lucide-react";
import { DATA, scoped, useData } from "@/store/data";
import { currentDirection } from "@/store/session";
import { sb } from "@/lib/db";
import { exportToExcel } from "@/lib/documents";
import { fmtGNF } from "@/lib/format";
import { CATEGORIES, CatTag, statutCommandeLabel } from "@/lib/statuts";
import { EmptyRow, Panel, TableWrap } from "@/components/kit";

export interface SimpleTableRow { ref: string; titre: ReactNode; sub?: ReactNode; cat?: string; date?: string; montant: any; action?: ReactNode }

export function simpleTablePanel(title: ReactNode, rows: SimpleTableRow[]) {
  const hasDate = rows.some((r) => r.date);
  const hasCat = rows.some((r) => r.cat);
  return (
    <Panel title={title} count={`${rows.length} dossiers`}>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Dossier</th>{hasCat ? <th>Catégorie</th> : null}{hasDate ? <th>Date d'émission</th> : null}<th>Montant</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 ? <EmptyRow cols={6}>Aucun dossier ici pour l'instant.</EmptyRow> : null}
            {rows.map((r, i) => (
              <tr key={r.ref || i}>
                <td className="ref">{r.ref}</td>
                <td><div className="rowtitle">{r.titre}</div><div className="rowsub">{r.sub}</div></td>
                {hasCat ? <td>{r.cat ? <CatTag cat={r.cat} /> : null}</td> : null}
                {hasDate ? <td className="rowsub">{r.date || "—"}</td> : null}
                <td className="amount">{fmtGNF(r.montant)}</td>
                <td>{r.action || null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/* ---------------------------------------------------------------------- */
/* JOURNAL D'AUDIT & EXPORT                                                */
/* ---------------------------------------------------------------------- */
const xlsIcon = <FileSpreadsheet size={14} />;

export function ViewAudit_export() {
  const data = useData();
  const log = data.auditLog || [];
  const actionLabel: Record<string, string> = { INSERT: "Création", UPDATE: "Modification", DELETE: "Suppression" };
  return (
    <>
      <Panel title="Exports" count="Fichiers Excel prêts à télécharger"
        sub="Génère un fichier Excel (.xlsx) à partir des données actuellement chargées, pour archivage ou partage hors ligne.">
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button className="btn gold sm" onClick={exportCommandesClients}>{xlsIcon} Commandes clients</button>
          <button className="btn gold sm" onClick={exportAutorisationsPaiement}>{xlsIcon} Autorisations de paiement</button>
          <button className="btn gold sm" onClick={exportAuditLog}>{xlsIcon} Journal d'audit</button>
          <button className="btn gold sm" onClick={exportCreances}>{xlsIcon} Créances clients</button>
        </div>
      </Panel>
      <Panel title="Journal d'audit" count={`${log.length} entrée${log.length > 1 ? "s" : ""} récentes`}>
        {sb && log.length === 0 ? (
          <div className="rowsub" style={{ marginBottom: 10 }}><AlertTriangle size={13} /> Aucune entrée — vérifiez que le script dms-erp-security-rls-audit.sql a bien été exécuté dans Supabase.</div>
        ) : null}
        <TableWrap>
          <table>
            <thead><tr><th>Date</th><th>Table</th><th>Référence</th><th>Action</th><th>Par</th></tr></thead>
            <tbody>
              {log.length === 0 ? <EmptyRow cols={5}>Aucune entrée dans le journal.</EmptyRow> : null}
              {log.map((l: any, i: number) => (
                <tr key={l.id || i}>
                  <td className="rowsub">{new Date(l.modifie_le).toLocaleString("fr-FR")}</td>
                  <td>{l.table_name}</td>
                  <td className="ref">{l.row_ref || "—"}</td>
                  <td><span className="tag tag-neutral">{actionLabel[l.action] || l.action}</span></td>
                  <td className="rowsub">{l.modifie_par_nom || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

/** Real BL numbers (SGP/SONAP) entered by Opérations for each tank of a fuel order — plain text for Excel. */
export function blReelsTexte(c: any): string {
  if (!(c.objet || "").toLowerCase().includes("carburant")) return "";
  const citernesRenseignees = (c.citernes || []).filter((ct: any) => ct.quantite);
  const blReels = citernesRenseignees.map((ct: any) => ct.numeroBLReel).filter(Boolean);
  return blReels.join(", ");
}

export function exportCommandesClients() {
  // For fuel, the exported reference is the real BL number; the system ref goes to "Dossier".
  const rows = scoped(DATA.commandesClients).map((c: any) => {
    const bl = blReelsTexte(c);
    return [bl || c.ref, c.ref, c.numeroBlBc || "", c.dateCreation || "", c.client, c.filiale, c.objet, c.type, c.montant, statutCommandeLabel(c.statut), c.jours];
  });
  exportToExcel("commandes_clients", ["Référence (N° BL réel)", "Dossier (réf. système)", "N° BC client", "Date", "Client", "Filiale", "Objet", "Type", "Montant (GNF)", "Statut", "Jours"], rows);
}

export function exportAutorisationsPaiement() {
  const rows = scoped(DATA.paiements || []).map((p: any) => [p.ref, p.filiale, p.fournisseur || "", p.montant, p.statut, p.jours]);
  exportToExcel("autorisations_paiement", ["Référence", "Filiale", "Fournisseur", "Montant (GNF)", "Statut", "Jours"], rows);
}

export function exportAuditLog() {
  const rows = (DATA.auditLog || []).map((l: any) => [new Date(l.modifie_le).toLocaleString("fr-FR"), l.table_name, l.row_ref || "", l.action, l.modifie_par_nom || ""]);
  exportToExcel("journal_audit", ["Date", "Table", "Référence", "Action", "Modifié par"], rows);
}

export function exportCreances() {
  const rows = scoped(DATA.creances || []).map((c: any) => [c.client, c.filiale, c.montant, c.retard || 0]);
  exportToExcel("creances_clients", ["Client", "Filiale", "Montant (GNF)", "Retard (jours)"], rows);
}

export function exporterRapportAchats() {
  const statutLabel: Record<string, string> = {
    attente_achats: "En attente Achats", attente_dg: "En attente DG", consultation_fournisseurs: "Consultation en cours",
    attente_validation_fournisseur: "En attente Contrôle Interne (fournisseur > 10M)", attente_validation_dg_fournisseur: "En attente Direction (fournisseur > 10M)",
    bc_emis: "BC émis", cloture_achat: "Clôturé — AP créée", attente_comptable_pm: "Direct Comptabilité", transmis_paiement: "Transmis en paiement — AP créée",
  };
  const rows = scoped(DATA.demandes || []).map((d: any) => [
    d.ref, d.titre, d.service, d.filiale, CATEGORIES[d.categorie] ? CATEGORIES[d.categorie].label : d.categorie,
    d.typeAchat === "international" ? "International" : "Local", d.pays || "",
    statutLabel[d.statut] || d.statut, d.montant,
    d.offreRetenue ? d.offreRetenue.fournisseur : "", d.offreRetenue ? d.offreRetenue.montant : "",
    d.economieRealisee || 0, d.receptionStatut || "", d.dateBesoin || "",
  ]);
  exportToExcel("rapport_achats", ["Référence", "Objet", "Service", "Filiale", "Catégorie", "Type", "Pays", "Statut", "Montant estimé (GNF)", "Fournisseur retenu", "Montant BC (GNF)", "Économie négociée (GNF)", "Réception", "Date besoin"], rows);
}

/** Simplified export view for roles without access to the audit log (Comptable, Opérations, Commercial). */
export function ViewExport_generic() {
  useData();
  const dir = currentDirection();
  const buttons: [() => void, string][] = [];
  if (dir === "comptable") {
    buttons.push([exportAutorisationsPaiement, "Autorisations de paiement"]);
    buttons.push([exportCreances, "Créances clients"]);
    buttons.push([exportCommandesClients, "Commandes clients"]);
  } else if (dir === "operations") {
    buttons.push([exportCommandesClients, "Commandes clients"]);
  } else if (dir === "commercial") {
    buttons.push([exportCommandesClients, "Commandes clients"]);
  }
  return (
    <Panel title="Exports" count="Fichiers Excel prêts à télécharger"
      sub="Génère un fichier Excel (.xlsx) à partir des données actuellement chargées, pour archivage ou partage hors ligne.">
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {buttons.map(([fn, label]) => <button key={label} className="btn gold sm" onClick={fn}>{xlsIcon} {label}</button>)}
      </div>
    </Panel>
  );
}
