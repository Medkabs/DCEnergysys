import { DATA } from "@/store/data";
import { currentPerson, currentRole } from "@/store/session";
import { notifyWrite, sb } from "./db";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type WorkflowStage =
  | "dg_confirmation"
  | "payment_authorization"
  | "payment_confirmation"
  | "customer_order"
  | "employee"
  | "employment_contract"
  | "leave"
  | "employee_profile_control"
  | "employee_profile_change";

/** True when decisions must go through record_workflow_approval. */
export function workflowServerActive() {
  return !!sb;
}

const STAGE_LABEL: Record<string, string> = {
  dg_confirmation: "Confirmation de la demande d'achat",
  payment_authorization: "Autorisation de paiement",
  payment_confirmation: "Confirmation de paiement",
  customer_order: "Validation de la commande client",
  employee: "Validation de la fiche employé",
  employment_contract: "Validation du contrat de travail",
  employee_profile_control: "Vérification d'une modification du dossier employé",
  employee_profile_change: "Validation d'une modification du dossier employé",
  leave: "Validation du congé",
};

export function workflowStageLabel(stage: string) {
  return STAGE_LABEL[stage] || stage;
}

/**
 * Asks the database to record a DG/DGA decision. The function checks the
 * caller's role and writes both workflow_approvals and the business columns.
 */
export async function recordWorkflowApproval(input: {
  table: string;
  recordId: string;
  recordRef?: string;
  stage: WorkflowStage;
  decision: "approved" | "rejected";
  comment?: string;
}): Promise<{ ok: boolean; message: string }> {
  if (!sb) return { ok: false, message: "local" };
  if (!UUID.test(String(input.recordId || ""))) {
    return { ok: false, message: "Ce dossier n'a pas d'identifiant en base. Rechargez l'application, puis réessayez." };
  }
  const { error } = await sb.rpc("record_workflow_approval", {
    p_table_name: input.table,
    p_record_id: input.recordId,
    p_stage: input.stage,
    p_decision: input.decision,
    p_comment: input.comment ?? null,
  });
  if (error) return { ok: false, message: error.message || "La validation a été refusée." };
  const role = currentRole();
  DATA.workflowApprovals = DATA.workflowApprovals || [];
  DATA.workflowApprovals.unshift({
    table: input.table,
    recordId: input.recordId,
    dossier: input.recordRef || "",
    stage: input.stage,
    decision: input.decision,
    motif: input.comment || "",
    qui: currentPerson(),
    role: role?.roleBase || "",
    quand: new Date().toISOString(),
  });
  // Décision enregistrée côté serveur : l'« Ordre DG » est tracé comme pour les écritures directes.
  notifyWrite({ table: input.table, op: "update", ref: input.recordRef, patch: { statut: input.decision === "approved" ? "Validé" : "Refusé" } });
  return { ok: true, message: "" };
}
