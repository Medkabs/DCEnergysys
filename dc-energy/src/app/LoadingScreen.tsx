import { publicAssetUrl } from "@/lib/config";

/** Écran d'attente avant l'affichage des données. */
export function LoadingScreen({ label = "Chargement" }: { label?: string }) {
  return (
    <div className="auth-stage boot-screen" role="status" aria-live="polite" aria-label={label}>
      <div className="auth-glow" aria-hidden="true" />
      <div className="boot-mark" aria-hidden="true">
        <span className="boot-ring" />
        <span className="boot-ring boot-ring-soft" />
        <img src={publicAssetUrl("dc-energy-logo-clear.png")} alt="" />
      </div>
      <p className="boot-label">{label}</p>
    </div>
  );
}
