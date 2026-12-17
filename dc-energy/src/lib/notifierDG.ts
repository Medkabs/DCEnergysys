/**
 * Prévenir le DG et le DGA qu'un dossier attend leur décision.
 * Utilisé à chaque transition métier vers attente_dg / attente_dg_final / etc.
 */
import { envoyerAuxRoles } from "@/app/Messagerie";
import { loadProfiles } from "@/store/data";

const ROLES_DG = ["dg", "dga"] as const;

/** Message privé à chaque compte DG / DGA actif. Retourne le nombre de destinataires. */
export async function notifierDirectionGenerale(texte: string): Promise<number> {
  try {
    // Toujours recharger l'annuaire : le rôle qui soumet n'a pas forcément ouvert la messagerie.
    await loadProfiles();
    return await envoyerAuxRoles([...ROLES_DG], texte);
  } catch (err) {
    console.warn("[notifierDG]", err);
    return 0;
  }
}

/** Variante fire-and-forget pour les transitions métier (ne bloque pas l'UI). */
export function prevenirDG(texte: string) {
  void notifierDirectionGenerale(texte);
}
