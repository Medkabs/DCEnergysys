import { commit, DATA } from "@/store/data";
import { currentPerson, currentRole } from "@/store/session";
import { dbUpdate } from "@/lib/db";
import { toast } from "@/lib/ui";

/** A dossier can be confirmed only after Examiner & autoriser has been recorded. */
export function estDecisionAutorisee(row: any) {
  return !!row?.decisionAutorisee;
}

export function marquerDecisionAutorisee(row: any, table: string, extra?: Record<string, any>) {
  if (!row) return;
  const prev = {
    decisionAutorisee: row.decisionAutorisee,
    decisionAutoriseePar: row.decisionAutoriseePar,
    decisionAutoriseeProfil: row.decisionAutoriseeProfil,
    decisionAutoriseeLe: row.decisionAutoriseeLe,
    decisionPartiel: row.decisionPartiel,
    decisionPct: row.decisionPct,
    decisionDirective: row.decisionDirective,
  };
  const role = currentRole();
  row.decisionAutorisee = true;
  row.decisionAutoriseePar = currentPerson();
  row.decisionAutoriseeProfil = role?.label || "";
  row.decisionAutoriseeLe = DATA.today;
  if (extra) Object.assign(row, extra);
  toast(`${row.ref} autorisée. La confirmation est maintenant possible.`);
  commit();
  const patch: Record<string, any> = {
    decision_autorisee: true,
    decision_autorisee_par: row.decisionAutoriseePar,
    decision_autorisee_profil: row.decisionAutoriseeProfil,
    decision_autorisee_le: row.decisionAutoriseeLe,
  };
  if (extra && "decisionPartiel" in extra) {
    patch.decision_partiel = !!row.decisionPartiel;
    patch.decision_pct = row.decisionPct ?? null;
    patch.decision_directive = row.decisionDirective || null;
  }
  dbUpdate(table, row.ref, patch).then((ok) => {
    if (!ok) {
      Object.assign(row, prev);
      toast(`Échec — l'autorisation de ${row.ref} n'a pas été enregistrée.`);
      commit();
    }
  });
}

/** Records who confirmed a dossier that was already authorized. */
export function enregistrerConfirmation(row: any, table: string) {
  if (!row) return;
  const prev = {
    decisionConfirmeePar: row.decisionConfirmeePar,
    decisionConfirmeeProfil: row.decisionConfirmeeProfil,
    decisionConfirmeeLe: row.decisionConfirmeeLe,
  };
  const role = currentRole();
  row.decisionConfirmeePar = currentPerson();
  row.decisionConfirmeeProfil = role?.label || "";
  row.decisionConfirmeeLe = DATA.today;
  commit();
  dbUpdate(table, row.ref, {
    decision_confirmee_par: row.decisionConfirmeePar,
    decision_confirmee_profil: row.decisionConfirmeeProfil,
    decision_confirmee_le: row.decisionConfirmeeLe,
  }).then((ok) => {
    if (!ok) {
      Object.assign(row, prev);
      commit();
    }
  });
}

export function visaTexte(row: any) {
  if (!row) return "";
  const parts: string[] = [];
  if (row.decisionAutoriseePar) {
    parts.push(`Autorisé par ${row.decisionAutoriseePar}${row.decisionAutoriseeProfil ? ` — ${row.decisionAutoriseeProfil}` : ""} le ${row.decisionAutoriseeLe || "—"}`);
  }
  if (row.decisionConfirmeePar) {
    parts.push(`Confirmé par ${row.decisionConfirmeePar}${row.decisionConfirmeeProfil ? ` — ${row.decisionConfirmeeProfil}` : ""} le ${row.decisionConfirmeeLe || "—"}`);
  }
  return parts.join(" · ");
}
