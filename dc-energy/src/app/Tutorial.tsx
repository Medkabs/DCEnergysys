/* First-login tour + permanent Aide drawer — role-aware. */
import { useEffect, useMemo, useState } from "react";
import { CircleHelp, ChevronLeft, ChevronRight, BookOpen, X, CheckCircle2 } from "lucide-react";
import { loadUserPrefs, saveUserPrefs } from "@/store/appConfig";
import { useSession, go, currentRole } from "@/store/session";
import { TUTORIAL_VERSION, tutorialForRole, type RoleTutorial, type TutorialStep } from "./tutorials";

type TourProps = {
  open: boolean;
  onClose: (completed: boolean) => void;
  tutorial: RoleTutorial;
};

export function TutorialTour({ open, onClose, tutorial }: TourProps) {
  const [idx, setIdx] = useState(0);
  useEffect(() => { if (open) setIdx(0); }, [open, tutorial.roleKey]);
  if (!open) return null;
  const steps = tutorial.steps;
  const step = steps[idx] || steps[0];
  const last = idx >= steps.length - 1;

  const goStep = (s: TutorialStep) => {
    if (s.view) go(s.view);
  };

  return (
    <div className="tuto-scrim" role="dialog" aria-modal="true" aria-labelledby="tuto-title">
      <div className="tuto-card">
        <div className="tuto-card-head">
          <div>
            <div className="tuto-kicker">Visite guidée · {idx + 1}/{steps.length}</div>
            <h2 id="tuto-title">{tutorial.title}</h2>
            <p className="tuto-tagline">{tutorial.tagline}</p>
          </div>
          <button type="button" className="crm-icon" aria-label="Fermer" onClick={() => onClose(false)}>
            <X size={17} />
          </button>
        </div>

        <div className="tuto-progress" aria-hidden>
          <div className="tuto-progress-bar" style={{ width: `${((idx + 1) / steps.length) * 100}%` }} />
        </div>

        <div className="tuto-step">
          <h3>{step.title}</h3>
          <p>{step.body}</p>
          {step.view ? (
            <button type="button" className="btn ghost sm" onClick={() => goStep(step)}>
              Ouvrir l'écran
            </button>
          ) : null}
        </div>

        <div className="tuto-actions">
          <button type="button" className="btn ghost" onClick={() => onClose(false)}>Passer</button>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn ghost" disabled={idx === 0} onClick={() => setIdx((i) => Math.max(0, i - 1))}>
              <ChevronLeft size={16} /> Précédent
            </button>
            {last ? (
              <button type="button" className="btn gold" onClick={() => onClose(true)}>
                Terminer <CheckCircle2 size={16} />
              </button>
            ) : (
              <button type="button" className="btn gold" onClick={() => setIdx((i) => Math.min(steps.length - 1, i + 1))}>
                Suivant <ChevronRight size={16} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

type AideProps = {
  open: boolean;
  onClose: () => void;
  onStartTour: () => void;
  tutorial: RoleTutorial;
  completedStepIds: string[];
  onToggleStep: (id: string) => void;
};

export function AideDrawer({ open, onClose, onStartTour, tutorial, completedStepIds, onToggleStep }: AideProps) {
  if (!open) return null;
  const done = tutorial.steps.filter((s) => completedStepIds.includes(s.id)).length;
  return (
    <>
      <button type="button" className="crm-drawer-scrim" onClick={onClose} aria-label="Fermer l'aide" />
      <aside className="aide-drawer" role="dialog" aria-label="Aide">
        <div className="aide-drawer-head">
          <div>
            <div className="tuto-kicker">Aide</div>
            <h2>{tutorial.title}</h2>
            <p className="tuto-tagline">{tutorial.tagline}</p>
          </div>
          <button type="button" className="crm-drawer-close" onClick={onClose} aria-label="Fermer">
            <X size={16} />
          </button>
        </div>

        <div className="aide-body">
          <div className="aide-progress-label">
            Premiers pas — {done}/{tutorial.steps.length}
          </div>
          <div className="tuto-progress" style={{ marginBottom: 14 }}>
            <div className="tuto-progress-bar" style={{ width: `${tutorial.steps.length ? (done / tutorial.steps.length) * 100 : 0}%` }} />
          </div>

          <ul className="aide-checklist">
            {tutorial.steps.map((s) => {
              const on = completedStepIds.includes(s.id);
              return (
                <li key={s.id} className={on ? "done" : ""}>
                  <button type="button" className="aide-check" onClick={() => onToggleStep(s.id)} aria-pressed={on}>
                    <CheckCircle2 size={18} />
                  </button>
                  <div className="aide-step-text">
                    <strong>{s.title}</strong>
                    <span>{s.body}</span>
                    {s.view ? (
                      <button type="button" className="btn ghost sm" onClick={() => { go(s.view!); onClose(); }}>
                        Aller à l'écran
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>

          {tutorial.tips?.length ? (
            <div className="aide-tips">
              <div className="aide-tips-title"><BookOpen size={14} /> Astuces</div>
              <ul>
                {tutorial.tips.map((t, i) => <li key={i}>{t}</li>)}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="aide-footer">
          <button type="button" className="btn gold" onClick={() => { onClose(); onStartTour(); }}>
            Relancer la visite guidée
          </button>
          <button type="button" className="btn ghost" onClick={onClose}>Fermer</button>
        </div>
      </aside>
    </>
  );
}

/** Host: auto tour on first login + Aide button wiring helpers. */
export function useRoleTutorial() {
  const { profile, role } = useSession();
  const roleInfo = role || currentRole();
  const profileId = profile?.id || profile?.email || "anon";
  const tutorial = useMemo(
    () => tutorialForRole(roleInfo?.key, roleInfo?.positionLevel),
    [roleInfo?.key, roleInfo?.positionLevel],
  );

  const [tourOpen, setTourOpen] = useState(false);
  const [aideOpen, setAideOpen] = useState(false);
  const [completedStepIds, setCompletedStepIds] = useState<string[]>([]);

  useEffect(() => {
    const prefs = loadUserPrefs(profileId);
    setCompletedStepIds(prefs.tutorialChecklist?.[tutorial.roleKey] || []);
    // Auto-start once per role, and once more when the guide content version changes.
    const outdated = (prefs.tutorialTourVersion || 0) < TUTORIAL_VERSION;
    if (outdated || !prefs.tutorialTourDone?.[tutorial.roleKey]) {
      const t = window.setTimeout(() => setTourOpen(true), 600);
      return () => window.clearTimeout(t);
    }
  }, [profileId, tutorial.roleKey]);

  useEffect(() => {
    const onReplay = () => {
      const prefs = loadUserPrefs(profileId);
      saveUserPrefs(profileId, {
        ...prefs,
        tutorialTourDone: { ...(prefs.tutorialTourDone || {}), [tutorial.roleKey]: false },
      });
      setTourOpen(true);
    };
    window.addEventListener("dce-replay-tutorial", onReplay);
    return () => window.removeEventListener("dce-replay-tutorial", onReplay);
  }, [profileId, tutorial.roleKey]);

  const markTourDone = (completed: boolean) => {
    setTourOpen(false);
    const prefs = loadUserPrefs(profileId);
    const tutorialTourDone = { ...(prefs.tutorialTourDone || {}), [tutorial.roleKey]: true };
    let checklist = { ...(prefs.tutorialChecklist || {}) };
    if (completed) {
      checklist = { ...checklist, [tutorial.roleKey]: tutorial.steps.map((s) => s.id) };
      setCompletedStepIds(tutorial.steps.map((s) => s.id));
    }
    saveUserPrefs(profileId, { ...prefs, tutorialTourDone, tutorialChecklist: checklist, tutorialTourVersion: TUTORIAL_VERSION });
  };

  const toggleStep = (id: string) => {
    setCompletedStepIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      const prefs = loadUserPrefs(profileId);
      saveUserPrefs(profileId, {
        ...prefs,
        tutorialChecklist: { ...(prefs.tutorialChecklist || {}), [tutorial.roleKey]: next },
      });
      return next;
    });
  };

  const startTour = () => setTourOpen(true);
  const openAide = () => setAideOpen(true);

  return {
    tutorial,
    tourOpen,
    aideOpen,
    completedStepIds,
    setAideOpen,
    startTour,
    openAide,
    markTourDone,
    toggleStep,
  };
}

export function AideNavButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="crm-icon" title="Aide & guide" aria-label="Aide" onClick={onClick}>
      <CircleHelp size={17} />
    </button>
  );
}
