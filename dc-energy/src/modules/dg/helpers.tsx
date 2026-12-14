import type { ReactNode } from "react";
import { CATEGORIES, CAT_COLOR } from "@/lib/statuts";
import { getAppConfig } from "@/store/appConfig";

export { fromDbAnomalie, fromDbRisque } from "@/store/mappers";

export function AlertItem({ ic, tt, ds }: { ic: "warn" | "info" | "ok"; tt: ReactNode; ds?: ReactNode }) {
  return (
    <div className="alert-item">
      <span className={`ic ${ic}`}>{ic === "warn" ? "!" : ic === "info" ? "i" : "✓"}</span>
      <div>
        <div className="tt">{tt}</div>
        {ds != null ? <div className="ds">{ds}</div> : null}
      </div>
    </div>
  );
}

export function repartitionCategorie(list: any[]) {
  const totals: Record<string, number> = { immobilisations: 0, consommations: 0, fournitures: 0, marchandises: 0, transport: 0 };
  list.forEach((r) => (totals[r.categorie] = (totals[r.categorie] || 0) + r.montant));
  const total = Object.values(totals).reduce((a, b) => a + b, 0) || 1;
  return Object.keys(totals).filter((k) => CATEGORIES[k]).map((k) => ({ label: CATEGORIES[k].label, pct: Math.round((totals[k] / total) * 100), color: CAT_COLOR[k] }));
}

export function procStepperHtml(steps: { label: string; count: number }[]) {
  return (
    <div className="proc-stepper">
      {steps.map((s, i) => (
        <div key={i} style={{ display: "contents" }}>
          <div className={`proc-step ${s.count > 0 ? "has-count" : ""}`}>
            <div className="circ">{s.count}</div>
            <div className="lbl">{s.label}</div>
            <div className="cnt">{s.count} dossier{s.count > 1 ? "s" : ""}</div>
          </div>
          {i < steps.length - 1 ? <div className="proc-connector" /> : null}
        </div>
      ))}
    </div>
  );
}

/* Anomalies */
export const ANOMALIE_TYPES = ["Écart facture/BC", "Fournisseur", "Stock", "Trésorerie", "Conformité documentaire", "Autre"];
export function anomalieStatutBadge(a: any) {
  const m: Record<string, { l: string; c: string }> = {
    ouverte: { l: "Ouverte", c: "var(--red-dark)" },
    en_cours: { l: "En cours", c: "var(--gold-dark)" },
    cloturee: { l: "Clôturée", c: "var(--green-dark)" },
  };
  const s = m[a.statut] || m.ouverte;
  return <span className="tag" style={{ color: s.c, background: "var(--gray-50)" }}>{s.l}</span>;
}
export function anomalieEnRetard(a: any): boolean {
  return a.statut !== "cloturee" && !!a.echeance && new Date(a.echeance) < new Date();
}

/* Risques */
export const RISQUE_TYPES = ["Financier", "Opérationnel", "Fournisseur", "Réglementaire", "Réputationnel", "Autre"];
export function risqueCriticite(r: any): number { return (r.probabilite || 1) * (r.impact || 1); }
export function risqueNiveauBadge(r: any) {
  const c = risqueCriticite(r);
  const cfg = getAppConfig();
  const critique = Math.max(1, Number(cfg.risqueCritiqueMin) || 15);
  const eleve = Math.max(1, Number(cfg.risqueEleveMin) || 8);
  const moyen = Math.max(1, Number(cfg.risqueMoyenMin) || 4);
  if (c >= critique) return <span className="tag" style={{ color: "#fff", background: "var(--red-dark)" }}>Critique ({c})</span>;
  if (c >= eleve) return <span className="tag" style={{ color: "var(--red-dark)", background: "var(--red-bg)" }}>Élevé ({c})</span>;
  if (c >= moyen) return <span className="tag" style={{ color: "var(--gold-dark)", background: "var(--gold-light)" }}>Moyen ({c})</span>;
  return <span className="tag" style={{ color: "var(--green-dark)", background: "var(--green-bg)" }}>Faible ({c})</span>;
}

/* Évaluation fournisseurs / transporteurs */
/** @deprecated Prefer getSeuilIncidentsAlerte() — kept for call sites that display a static default. */
export const SEUIL_INCIDENTS_ALERTE = 3;
export function getSeuilIncidentsAlerte(): number {
  return Math.max(1, Number(getAppConfig().seuilIncidentsTransporteur) || SEUIL_INCIDENTS_ALERTE);
}
export function transporteurIncidents(t: any): any[] { return t.incidents || []; }
export function transporteurNbIncidents(t: any): number { return transporteurIncidents(t).length; }
export function transporteurDepasseSeuil(t: any): boolean { return transporteurNbIncidents(t) >= getSeuilIncidentsAlerte(); }
