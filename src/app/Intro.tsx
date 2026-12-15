import { useEffect, useRef, useState } from "react";
import { publicAssetUrl } from "@/lib/config";

const DUREE = 8600;

const ETAPES = ["Commande SONAP", "Stock & dépôt", "Livraison", "Facturation", "Encaissement"];
const TEINTES = ["#e3262d", "#d23a52", "#9b4f9a", "#4a72cf", "#1e8fe0"];
const TITRE = "Chaque litre, suivi de la commande à l'encaissement.";
const ROLES = "Achats · Commercial · Opérations · Comptabilité · Contrôle interne · RH · Direction";

/** Reveals `texte` word by word from `debut` (s), each word rising from behind a mask `pas` seconds after the previous one. */
function Devoile({ texte, debut, pas }: { texte: string; debut: number; pas: number }) {
  const mots = texte.split(" ");
  return (
    <span aria-label={texte}>
      {mots.map((m, i) => (
        <span key={i} aria-hidden="true">
          <span className="rv"><span className="rv-w" style={{ ["--t" as any]: `${(debut + i * pas).toFixed(3)}s` }}>{m}</span></span>
          {i < mots.length - 1 ? " " : null}
        </span>
      ))}
    </span>
  );
}

/** Opening sequence shown each time the app is opened. Click, Échap or Entrée skips it. */
export function Intro({ onFin }: { onFin: () => void }) {
  const [sortie, setSortie] = useState(false);
  const fini = useRef(false);

  const passer = () => {
    if (fini.current) return;
    fini.current = true;
    setSortie(true);
    window.setTimeout(onFin, 650);
  };

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      fini.current = true;
      onFin();
      return;
    }
    const t = window.setTimeout(passer, DUREE);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" || e.key === "Enter" || e.key === " ") passer(); };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={`intro auth-stage${sortie ? " out" : ""}`} onClick={passer} role="presentation">
      <div className="auth-glow" aria-hidden="true" />
      <div className="intro-ticker" aria-hidden="true">
        <span><Devoile texte="DC ENERGY SARL" debut={0.3} pas={0.06} /></span>
        <span><Devoile texte="Conakry · Guinée" debut={0.5} pas={0.06} /></span>
        <span><Devoile texte="Système de gestion" debut={0.7} pas={0.06} /></span>
      </div>

      <div className="intro-drop" aria-hidden="true" />
      <div className="intro-ring r1" aria-hidden="true" />
      <div className="intro-ring r2" aria-hidden="true" />

      <div className="intro-center">
        <div className="intro-logo">
          <img src={publicAssetUrl("dc-energy-logo-clear.png")} alt="DC Energy" />
          <span className="intro-sheen" aria-hidden="true" />
        </div>

        <h1 className="intro-title"><Devoile texte={TITRE} debut={3.4} pas={0.09} /></h1>

        <div className="intro-pipe" aria-label="Commande SONAP, stock, livraison, facturation, encaissement">
          <div className="intro-line"><span className="intro-flow" /></div>
          {ETAPES.map((e, i) => {
            const d = 5.1 + i * 0.375;
            return (
              <div key={e} className="intro-stop" style={{ ["--d" as any]: `${d}s`, ["--c" as any]: TEINTES[i], left: `${(i / (ETAPES.length - 1)) * 100}%` }}>
                <span className="intro-node" />
                <span className="intro-label"><Devoile texte={e} debut={d + 0.05} pas={0.06} /></span>
              </div>
            );
          })}
        </div>

        <p className="intro-roles"><Devoile texte={ROLES} debut={6.75} pas={0.04} /></p>
      </div>

      <button type="button" className="intro-skip" onClick={(e) => { e.stopPropagation(); passer(); }}>Passer l'intro</button>
    </div>
  );
}
