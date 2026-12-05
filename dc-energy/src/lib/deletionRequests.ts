import { sb } from "@/lib/db";
import { currentRole } from "@/store/session";

export type DeletionTarget = "demandes_achat" | "decaissements";

export function canRequestDeletion(target: DeletionTarget): boolean {
  const role = currentRole();
  return role?.roleBase === "administrateur"
    || (role?.positionLevel === "director"
      && role.department === (target === "demandes_achat" ? "achats" : "comptabilite"));
}

export async function submitDeletionRequest(
  target: DeletionTarget,
  targetId: string,
  reason: string,
): Promise<{ ok: boolean; message: string }> {
  if (!canRequestDeletion(target)) {
    return { ok: false, message: "Seul l'administrateur ou le directeur du département concerné peut demander cette suppression." };
  }
  const { data, error } = await sb.rpc("submit_deletion_request", {
    p_target_table: target,
    p_target_id: targetId,
    p_reason: reason.trim(),
  });
  if (error) {
    console.error("[deletion request]", error);
    return { ok: false, message: error.message };
  }
  if (!data) return { ok: false, message: "Supabase n'a pas renvoyé la référence de la demande." };
  return { ok: true, message: String(data) };
}
