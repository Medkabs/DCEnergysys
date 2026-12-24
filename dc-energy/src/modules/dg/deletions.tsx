import { useCallback, useEffect, useState } from "react";
import { EmptyRow, Panel, TableWrap } from "@/components/kit";
import { sb } from "@/lib/db";
import { fmtGNF } from "@/lib/format";
import { currentProfile, currentRole } from "@/store/session";
import { loadAll } from "@/store/data";
import { confirmDialog, promptDialog, toast } from "@/lib/ui";

type DeletionRequest = {
  id: string;
  target_table: string;
  target_ref: string | null;
  target_snapshot: Record<string, unknown> | null;
  reason: string;
  requested_by: string;
  requested_by_name: string | null;
  requested_by_department: string | null;
  status: string;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_comment: string | null;
  created_at: string;
};

function requestType(table: string) {
  return table === "demandes_achat" ? "Demande d'achat" : "Décaissement";
}

function snapshotSummary(snapshot: DeletionRequest["target_snapshot"]) {
  if (!snapshot) return "Dossier archivé indisponible";
  const name = snapshot.objet || snapshot.titre || snapshot.demandeur || "Dossier";
  const amount = Number(snapshot.montant);
  return `${String(name)}${Number.isFinite(amount) && amount > 0 ? ` · ${fmtGNF(amount)}` : ""}`;
}

function statusLabel(status: string) {
  return ({
    pending: "En attente",
    rejected: "Refusée",
    executed: "Supprimée après approbation",
    approved: "Approuvée",
    failed: "Échec",
  } as Record<string, string>)[status] || status;
}

export function ViewDeletionRequests() {
  const role = currentRole();
  const profile = currentProfile();
  const [requests, setRequests] = useState<DeletionRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    const { data, error: queryError } = await sb
      .from("deletion_requests")
      .select("*")
      .order("created_at", { ascending: false });
    if (queryError) {
      console.error("[deletion requests]", queryError);
      setError(queryError.message);
      setLoading(false);
      return;
    }
    setRequests((data || []) as DeletionRequest[]);
    setLoading(false);
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  if (!role || !["administrateur", "dg", "dga"].includes(role.roleBase)) {
    return <div className="panel"><div className="alert-box danger">Cette page est réservée à l'administrateur et à la Direction Générale.</div></div>;
  }

  const review = async (request: DeletionRequest, decision: "approve" | "reject") => {
    let comment: string | null = null;
    if (decision === "reject") {
      comment = await promptDialog({ title: "Motif du refus", label: "Commentaire à communiquer au demandeur :", multiline: true, required: true, confirmLabel: "Refuser", danger: true });
      if (comment === null) return;
    } else {
      const confirmed = await confirmDialog({
        title: "Confirmer la suppression",
        message: `Approuver la suppression de ${request.target_ref || "ce dossier"} ? Cette action est irréversible.`,
        confirmLabel: "Approuver",
        danger: true,
      });
      if (!confirmed) return;
    }
    const { error: rpcError } = await sb.rpc("review_deletion_request", {
      p_request_id: request.id,
      p_decision: decision,
      p_comment: comment || null,
    });
    if (rpcError) {
      console.error("[review deletion request]", rpcError);
      toast(`Échec du traitement — ${rpcError.message}`);
      return;
    }
    toast(decision === "approve" ? "Demande approuvée et suppression exécutée." : "Demande refusée.");
    const refreshed = await loadAll();
    if (!refreshed) toast("Le dossier a été traité, mais l'actualisation des données a échoué. Rechargez la page.");
    await reload();
  };

  const mayReview = role.roleBase === "administrateur" || role.roleBase === "dg" || role.roleBase === "dga";
  const visibleRequests = requests.filter((request) => request.status === "pending" || request.status === "rejected" || request.status === "executed" || request.status === "failed");
  return (
    <Panel title="Demandes de suppression" count={`${requests.filter((request) => request.status === "pending").length} en attente`}
      sub="Les demandes des directeurs sont approuvées ou refusées par le DG/DGA. Le demandeur ne peut pas approuver sa propre demande.">
      {error ? <div className="alert-box danger" style={{ marginBottom: 12 }}>Impossible de charger les demandes : {error}</div> : null}
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}>
        <button className="btn ghost sm" type="button" disabled={loading} onClick={() => void reload()}>{loading ? "Chargement…" : "Actualiser"}</button>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Type / dossier</th><th>Demandeur</th><th>Motif</th><th>Statut</th><th>Traitement</th><th></th></tr></thead>
          <tbody>
            {visibleRequests.length === 0 && !loading ? <EmptyRow cols={7}>Aucune demande de suppression.</EmptyRow> : null}
            {visibleRequests.map((request) => (
              <tr key={request.id}>
                <td className="ref">{request.target_ref || "—"}</td>
                <td><div className="rowtitle">{requestType(request.target_table)}</div><div className="rowsub">{snapshotSummary(request.target_snapshot)}</div></td>
                <td className="rowsub">
                  {request.requested_by_name || "—"}<br />
                  {request.requested_by_department || ""}
                  <div>{request.created_at ? new Date(request.created_at).toLocaleString("fr-FR") : "—"}</div>
                </td>
                <td className="rowsub">{request.reason}</td>
                <td><span className={`tag ${["approved", "executed"].includes(request.status) ? "tag-complete" : request.status === "pending" ? "tag-warning" : "tag-danger"}`}>{statusLabel(request.status)}</span></td>
                <td className="rowsub">
                  {request.reviewed_by_name || "—"}
                  {request.reviewed_at ? <div>{new Date(request.reviewed_at).toLocaleString("fr-FR")}</div> : null}
                  {request.review_comment ? <div>{request.review_comment}</div> : null}
                </td>
                <td>
                  {mayReview && request.status === "pending" && request.requested_by !== profile?.id ? <>
                    <button className="btn gold sm" type="button" onClick={() => void review(request, "approve")}>Approuver</button>{" "}
                    <button className="btn danger sm" type="button" onClick={() => void review(request, "reject")}>Refuser</button>
                  </> : request.status === "pending" && request.requested_by === profile?.id
                    ? <span className="rowsub">Votre demande</span>
                    : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}
