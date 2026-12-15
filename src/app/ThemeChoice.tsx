import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Check, Moon, Sun } from "lucide-react";
import { publicAssetUrl } from "@/lib/config";
import { applyTheme, getTheme, previewTheme, type ThemeMode } from "./theme";

const CHOIX: { mode: ThemeMode; label: string; detail: string; ic: typeof Sun }[] = [
  { mode: "light", label: "Clair", detail: "Lumineux, pour le bureau et la journée.", ic: Sun },
  { mode: "dark", label: "Sombre", detail: "Reposant, pour le soir et les écrans OLED.", ic: Moon },
];

const mouvementReduit = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Switches the whole screen to `mode`, revealed as a circle growing from (x, y) when the browser supports it. */
async function basculer(mode: ThemeMode, x: number, y: number, appliquer: () => void): Promise<void> {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
  if (!doc.startViewTransition || mouvementReduit()) { appliquer(); return; }
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const html = document.documentElement;
  html.style.setProperty("--vt-x", `${x}px`);
  html.style.setProperty("--vt-y", `${y}px`);
  html.style.setProperty("--vt-r", `${r}px`);
  html.classList.add("vt-theme");
  try {
    await doc.startViewTransition(() => flushSync(appliquer)).finished;
  } catch { /* skipped transition: the theme is applied anyway */ }
  html.classList.remove("vt-theme");
}

/** First screen of the app: the user picks light or dark. Hover or focus previews it on the whole screen.
 *  Hover is read from the pointer position, because during the circular reveal the browser routes
 *  pointer events to the transition layer and the cards receive no enter or leave events. */
export function ThemeChoice({ onChoisi }: { onChoisi: () => void }) {
  const [apercu, setApercu] = useState<ThemeMode>(getTheme());
  const [choisi, setChoisi] = useState<ThemeMode | null>(null);
  const fini = useRef(false);
  const affiche = useRef<ThemeMode>(getTheme());
  const enCours = useRef(false);
  const voulu = useRef<{ mode: ThemeMode; x: number; y: number } | null>(null);
  const cartes = useRef<Partial<Record<ThemeMode, HTMLButtonElement | null>>>({});

  const centre = (mode: ThemeMode) => {
    const b = cartes.current[mode]?.getBoundingClientRect();
    return b ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  };

  /** Moves the screen toward the wanted theme, one reveal at a time. */
  const suivre = async () => {
    if (enCours.current) return;
    const v = voulu.current;
    if (!v || v.mode === affiche.current) return;
    enCours.current = true;
    affiche.current = v.mode;
    await basculer(v.mode, v.x, v.y, () => { previewTheme(v.mode); setApercu(v.mode); });
    enCours.current = false;
    void suivre();
  };

  const montrer = (mode: ThemeMode) => {
    if (fini.current) return;
    voulu.current = { mode, ...centre(mode) };
    void suivre();
  };

  const choisir = (mode: ThemeMode) => {
    if (fini.current) return;
    montrer(mode);
    fini.current = true;
    applyTheme(mode);
    setChoisi(mode);
    window.setTimeout(onChoisi, mouvementReduit() ? 0 : 750);
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || fini.current) return;
      const sous = (["light", "dark"] as ThemeMode[]).find((m) => {
        const b = cartes.current[m]?.getBoundingClientRect();
        return b && e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom;
      });
      const mode = sous ?? getTheme();
      if (voulu.current?.mode === mode || (!voulu.current && mode === affiche.current)) return;
      montrer(mode);
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) choisir(apercu); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className={`auth-stage tc${choisi ? " done" : ""}`}>
      <div className="auth-glow" aria-hidden="true" />
      <div className="auth-grain" aria-hidden="true" />

      <div className="tc-inner">
        <img className="tc-logo" src={publicAssetUrl("dc-energy-logo-clear.png")} alt="DC Energy" />
        <h1>Choisissez votre ambiance</h1>
        <p className="tc-sub">Survolez une option pour la prévisualiser. Vous pourrez la changer à tout moment dans l'application.</p>

        <div className="tc-options">
          {CHOIX.map((c) => (
            <button
              key={c.mode}
              ref={(el) => { cartes.current[c.mode] = el; }}
              type="button"
              className={`tc-opt ${c.mode}${apercu === c.mode ? " on" : ""}${choisi === c.mode ? " picked" : ""}`}
              onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) montrer(c.mode); }}
              onClick={() => choisir(c.mode)}
            >
              <span className="tc-mini" aria-hidden="true">
                <span className="tcm-bar"><i /><i /><i /></span>
                <span className="tcm-row">
                  <span className="tcm-kpi"><b>42</b><em /></span>
                  <span className="tcm-kpi"><b>7,5</b><em /></span>
                </span>
                <span className="tcm-dots">
                  {[5, 8, 6, 9, 4, 7, 10, 6, 8, 5, 9, 7].map((h, i) => <i key={i} style={{ height: `${h * 8}%` }} />)}
                </span>
              </span>
              <span className="tc-label">
                <c.ic size={16} />
                <b>{c.label}</b>
                {choisi === c.mode ? <Check size={15} className="tc-check" /> : null}
              </span>
              <span className="tc-detail">{c.detail}</span>
            </button>
          ))}
        </div>
        <p className="tc-hint">Entrée pour continuer avec l'ambiance affichée</p>
      </div>
    </div>
  );
}
