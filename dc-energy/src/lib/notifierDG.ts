/**
 * Le passage d'un dossier chez le DG / DGA est signalé par les notifications
 * du circuit, pas par un message privé.
 */
export async function notifierDirectionGenerale(texte: string): Promise<number> {
  void texte;
  return 0;
}

/** Variante fire-and-forget pour les transitions métier (ne bloque pas l'UI). */
export function prevenirDG(texte: string) {
  void notifierDirectionGenerale(texte);
}
