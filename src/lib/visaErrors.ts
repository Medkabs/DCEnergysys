export function formatVisaLockError(error: unknown): string {
  let message = "";
  if (error instanceof Error) {
    message = error.message;
  } else if (error && typeof error === "object" && "message" in error) {
    message = String(error.message ?? "");
  } else {
    message = String(error ?? "");
  }

  if (message.includes("Verrouillage actif")) {
    return "Ce visa est déjà validé et verrouillé. Seul un Administrateur, DG ou DGA peut le réouvrir avec un motif.";
  }
  return message || "Une erreur est survenue.";
}
