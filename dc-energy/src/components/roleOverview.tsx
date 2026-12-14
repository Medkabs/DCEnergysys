import { useEffect, useState, type ReactNode } from "react";
import {
  AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, FolderCheck, Handshake,
  Infinity as Infini, PackageCheck, RefreshCw, Send, Sparkles,
} from "lucide-react";
import { AreaTrend, ProgressSplit, SemiGauge, SparkBars, kpiColor, kpiInk } from "@/components/crmCharts";
import { maintenantGuinee, parseFrenchDateObj } from "@/lib/format";
import {
  datePeriode, libelleDate, listePartenaires, setDatePeriode, setPartenaire, setToutesDates, toutesDates,
  usePartenaire, usePeriode, useToutesDates,
  type Partenaire, type TypePartenaire,
} from "@/store/periode";

const MOIS_COURT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

export function lastMonths(n = 6) {
  const now = datePeriode();
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const full = d.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
    out.push({ key: `${d.getFullYear()}-${d.getMonth()}`, label: MOIS_COURT[d.getMonth()], full });
  }
  return out;
}

/** Whole-history series ("Toutes les dates"): monthly up to two years, yearly beyond. */
function seriesHistorique(items: any[], dateOf: (item: any) => any, valueOf: (item: any) => number) {
  const now = maintenantGuinee();
  const points = items
    .map((item) => {
      const key = monthKey(dateOf(item));
      if (!key) return null;
      const [y, m] = key.split("-").map(Number);
      return { index: y * 12 + m, value: Number(valueOf(item)) || 0 };
    })
    .filter((p): p is { index: number; value: number } => !!p);
  const fin = now.getFullYear() * 12 + now.getMonth();
  const debut = Math.min(fin - 5, ...points.map((p) => p.index));
  if (fin - debut < 24) {
    const values = Array.from({ length: fin - debut + 1 }, () => 0);
    points.forEach((p) => { if (p.index <= fin) values[p.index - debut] += p.value; });
    const labels = values.map((_, i) => new Date(Math.floor((debut + i) / 12), (debut + i) % 12, 1).toLocaleDateString("fr-FR", { month: "long", year: "numeric" }));
    return { values, labels };
  }
  const anDebut = Math.floor(debut / 12);
  const values = Array.from({ length: now.getFullYear() - anDebut + 1 }, () => 0);
  points.forEach((p) => { if (p.index <= fin) values[Math.floor(p.index / 12) - anDebut] += p.value; });
  return { values, labels: values.map((_, i) => `Année ${anDebut + i}`) };
}

export function monthKey(raw: any): string | null {
  if (raw instanceof Date && !isNaN(raw.getTime())) return `${raw.getFullYear()}-${raw.getMonth()}`;
  const fr = parseFrenchDateObj(raw);
  if (fr) return `${fr.getFullYear()}-${fr.getMonth()}`;
  const iso = String(raw || "").match(/^(\d{4})-(\d{2})/);
  if (iso) return `${iso[1]}-${Number(iso[2]) - 1}`;
  return null;
}

/** Six-month series. `valueOf` defaults to counting each row. */
export function seriesByMonth(items: any[], dateOf: (item: any) => any, valueOf: (item: any) => number = () => 1) {
  if (toutesDates()) return seriesHistorique(items, dateOf, valueOf);
  const months = lastMonths(6);
  const values = months.map((m) => items.reduce((sum, item) => (monthKey(dateOf(item)) === m.key ? sum + (Number(valueOf(item)) || 0) : sum), 0));
  return { values, labels: months.map((m) => m.full) };
}

type Mini = { label: string; value: ReactNode };
type Chip = { key: string; label: string; onClick?: () => void };
type Quick = { label: string; value: string; onClick?: () => void };

export type RoleOverviewModel = {
  kicker: string;
  attention: string;
  today: string;
  filterLabel: string;
  primary: {
    title: string;
    good: boolean;
    big: string;
    sub: string;
    progress: number;
    leftLabel: string;
    leftValue: string | number;
    rightLabel: string;
    rightValue: string | number;
  };
  gauge: {
    title: string;
    value: number;
    leftLabel: string;
    leftValue: string | number;
    rightLabel: string;
    rightValue: string | number;
  };
  trend: {
    title: string;
    good: boolean;
    big: string;
    sideLabel: string;
    sideValue: ReactNode;
    values: number[];
    labels: string[];
    formatValue: (n: number) => string;
    minis: Mini[];
  };
  bars: {
    title: string;
    good: boolean;
    big: string;
    sideLabel: string;
    sideValue: ReactNode;
    values: number[];
    labels: string[];
    formatValue: (n: number) => string;
    minis: Mini[];
  };
  volumes: {
    title: string;
    good: boolean;
    big: string;
    sideLabel: string;
    sideValue: ReactNode;
    values: number[];
    labels: string[];
    formatValue: (n: number) => string;
    minis: Mini[];
  };
  bar: number;
  rows: { label: string; value: string; warn?: boolean }[];
  suggestions: { q: string; a: string }[];
  chips: Chip[];
  quick: Quick[];
  onAsk?: (text: string) => void;
};

function Card({ title, children, wide, className = "", icon }: { title: string; children: ReactNode; wide?: boolean; className?: string; icon?: ReactNode }) {
  return (
    <section className={`crm-card ${wide ? "wide" : ""} ${className}`}>
      <div className="crm-card-title">{icon}{title}</div>
      {children}
    </section>
  );
}

const isoJour = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const finDeMois = (annee: number, mois: number) => new Date(annee, mois + 1, 0);

const JOURS_SEMAINE = ["L", "M", "M", "J", "V", "S", "D"];

/** Month grid, Monday first; days after `max` are out of reach. */
function CalendrierMois({ valeur, max, onChoisir }: { valeur: Date | null; max: Date; onChoisir: (d: Date) => void }) {
  const depart = valeur || max;
  const [mois, setMois] = useState(() => new Date(depart.getFullYear(), depart.getMonth(), 1));
  const decalage = (mois.getDay() + 6) % 7;
  const nbJours = finDeMois(mois.getFullYear(), mois.getMonth()).getDate();
  const cases: (Date | null)[] = [
    ...Array.from({ length: decalage }, () => null),
    ...Array.from({ length: nbJours }, (_, i) => new Date(mois.getFullYear(), mois.getMonth(), i + 1)),
  ];
  const limite = isoJour(max);
  const dernierMois = mois.getFullYear() === max.getFullYear() && mois.getMonth() === max.getMonth();
  const changer = (n: number) => setMois(new Date(mois.getFullYear(), mois.getMonth() + n, 1));
  const titre = mois.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });

  return (
    <div className="cal">
      <div className="cal-head">
        <button type="button" className="cal-nav" onClick={() => changer(-1)} aria-label="Mois précédent"><ChevronLeft size={15} /></button>
        <span>{titre.charAt(0).toUpperCase() + titre.slice(1)}</span>
        <button type="button" className="cal-nav" onClick={() => changer(1)} disabled={dernierMois} aria-label="Mois suivant"><ChevronRight size={15} /></button>
      </div>
      <div className="cal-grid" role="grid">
        {JOURS_SEMAINE.map((j, i) => <span key={i} className="cal-dow" aria-hidden>{j}</span>)}
        {cases.map((d, i) => {
          if (!d) return <span key={`v${i}`} />;
          const iso = isoJour(d);
          const futur = iso > limite;
          const choisi = !!valeur && iso === isoJour(valeur);
          return (
            <button
              key={iso}
              type="button"
              className={`cal-day${choisi ? " on" : ""}${iso === limite ? " today" : ""}`}
              disabled={futur}
              aria-pressed={choisi}
              aria-label={libelleDate(d)}
              onClick={() => onChoisir(d)}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Calendar page showing the day the dashboard is read at; opens the date menu. */
export function JourCalendrier() {
  const choisie = usePeriode();
  const tout = useToutesDates();
  const [ouvert, setOuvert] = useState(false);
  const today = maintenantGuinee();
  const jour = choisie || today;
  const semaine = jour.toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", "");
  const mois = jour.toLocaleDateString("fr-FR", { month: "short", year: "numeric" }).replace(".", "");
  const raccourcis = [
    { label: "Aujourd'hui", date: null as Date | null },
    ...[1, 3, 12].map((recul) => {
      const d = recul === 12 ? new Date(today.getFullYear() - 1, 11, 31) : finDeMois(today.getFullYear(), today.getMonth() - recul);
      return { label: `Fin ${d.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}`, date: d as Date | null };
    }),
  ];
  const actif = (d: Date | null) => (d ? !!choisie && isoJour(d) === isoJour(choisie) : !choisie && !tout);
  const choisir = (d: Date | null) => { setDatePeriode(d); setOuvert(false); };

  useEffect(() => {
    if (!ouvert) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOuvert(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ouvert]);

  return (
    <>
      <button
        type="button"
        className={`cal-page${choisie || tout ? " on" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={ouvert}
        title={tout ? "Toutes les dates — changer la date" : `Données au ${libelleDate(jour)} — changer la date`}
        aria-label={tout ? "Toutes les dates, changer la date" : `Données au ${libelleDate(jour)}, changer la date`}
        onClick={() => setOuvert((v) => !v)}
      >
        {tout ? (
          <>
            <span className="cal-page-top">Toutes</span>
            <span className="cal-page-day"><Infini size={26} strokeWidth={2.2} /></span>
            <span className="cal-page-sub">les dates</span>
          </>
        ) : (
          <>
            <span className="cal-page-top">{semaine}</span>
            <span className="cal-page-day">{jour.getDate()}</span>
            <span className="cal-page-sub">{mois}</span>
          </>
        )}
      </button>
      {ouvert && (
        <>
          <button type="button" className="crm-more-scrim" onClick={() => setOuvert(false)} aria-label="Fermer" />
          <div className="dropdown date-pop from-tile" role="dialog" aria-label="Date du tableau de bord">
            <div className="dd-head">
              <div className="rowtitle">Date du tableau de bord</div>
              <div className="rowsub">Les chiffres comptent les dossiers créés jusqu'à cette date. Les courbes montrent les six mois qui la précèdent, ou tout l'historique avec « Toutes les dates ».</div>
            </div>
            <CalendrierMois valeur={tout ? null : jour} max={today} onChoisir={choisir} />
            <div className="date-pop-raccourcis">
              <button type="button" className={tout ? "on" : ""} onClick={() => { setToutesDates(); setOuvert(false); }}>
                <span style={{ flex: 1 }}>Toutes les dates</span>
                {tout && <Check size={14} />}
              </button>
              {raccourcis.map((r) => (
                <button key={r.label} type="button" className={actif(r.date) ? "on" : ""} onClick={() => choisir(r.date)}>
                  <span style={{ flex: 1 }}>{r.label}</span>
                  {actif(r.date) && <Check size={14} />}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </>
  );
}

const GROUPES: { type: TypePartenaire; titre: string }[] = [
  { type: "client", titre: "Clients" },
  { type: "fournisseur", titre: "Fournisseurs" },
  { type: "transporteur", titre: "Transporteurs" },
];

export function ChoixPartenaire({ perimetre }: { perimetre?: string }) {
  const choisi = usePartenaire();
  const [ouvert, setOuvert] = useState(false);
  const [cherche, setCherche] = useState("");
  const liste = ouvert ? listePartenaires() : null;
  const filtre = fold(cherche.trim());
  const choisir = (p: Partenaire | null) => { setPartenaire(p); setOuvert(false); setCherche(""); };
  const estChoisi = (type: TypePartenaire, nom: string) => !!choisi && choisi.type === type && choisi.nom === nom;

  useEffect(() => {
    if (!ouvert) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOuvert(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ouvert]);

  const groupes = liste
    ? GROUPES.map((g) => ({ ...g, noms: liste[g.type].filter((n) => !filtre || fold(n).includes(filtre)) })).filter((g) => g.noms.length)
    : [];
  const total = liste ? liste.client.length + liste.fournisseur.length + liste.transporteur.length : 0;

  return (
    <>
      <button
        type="button"
        className={`crm-chip${choisi ? " on" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={ouvert}
        title={choisi ? `${GROUPES.find((g) => g.type === choisi.type)?.titre.slice(0, -1)} : ${choisi.nom}` : perimetre}
        onClick={() => setOuvert((v) => !v)}
      >
        <Handshake size={14} /> {choisi ? choisi.nom : "Tous les partenaires"} <ChevronDown size={14} />
      </button>
      {ouvert && (
        <>
          <button type="button" className="crm-more-scrim" onClick={() => setOuvert(false)} aria-label="Fermer" />
          <div className="dropdown date-pop partner-pop" role="dialog" aria-label="Partenaire du tableau de bord">
            <div className="dd-head">
              <div className="rowtitle">Partenaire</div>
              <div className="rowsub">Le tableau de bord ne montre que les dossiers du partenaire choisi.{perimetre && perimetre !== "Tous les partenaires" ? ` Périmètre : ${perimetre}.` : ""}</div>
            </div>
            {total > 8 && (
              <label className="date-pop-field">
                <span className="auth-sr">Rechercher un partenaire</span>
                <input type="search" placeholder="Rechercher un partenaire" value={cherche} onChange={(e) => setCherche(e.target.value)} autoFocus />
              </label>
            )}
            <div className="partner-list">
              <button type="button" className={!choisi ? "on" : ""} onClick={() => choisir(null)}>
                <span style={{ flex: 1 }}>Tous les partenaires</span>
                {!choisi && <Check size={14} />}
              </button>
              {groupes.map((g) => (
                <div key={g.type} className="partner-group">
                  <p>{g.titre}</p>
                  {g.noms.map((nom) => (
                    <button key={nom} type="button" className={estChoisi(g.type, nom) ? "on" : ""} onClick={() => choisir({ type: g.type, nom })}>
                      <span style={{ flex: 1 }}>{nom}</span>
                      {estChoisi(g.type, nom) && <Check size={14} />}
                    </button>
                  ))}
                </div>
              ))}
              {total === 0 && <p className="partner-empty">Aucun client, fournisseur ou transporteur enregistré pour le moment.</p>}
              {total > 0 && !groupes.length && <p className="partner-empty">Aucun partenaire ne correspond à « {cherche} ».</p>}
            </div>
          </div>
        </>
      )}
    </>
  );
}

function countLabel(n: number, one: string, many: string) {
  return `${n} ${n > 1 ? many : one}`;
}

function fold(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function words(value: string) {
  return fold(value).split(/[^a-z0-9]+/).filter((word) => word.length >= 4);
}

/** Answers from the figures of this board. This is not a language model. */
function answerFromBoard(text: string, model: RoleOverviewModel) {
  const asked = fold(text);
  const scored = model.suggestions.map((item) => {
    const tokens = words(`${item.q} ${item.a}`);
    const score = tokens.reduce((sum, token) => sum + (asked.includes(token) ? token.length : 0), 0);
    return { item, score };
  }).sort((a, b) => b.score - a.score);
  if (scored[0]?.score > 0) return scored[0].item.a;
  const row = model.rows.find((item) => words(item.label).some((token) => asked.includes(token)));
  if (row) return `${row.label} : ${row.value}.`;
  return "Je lis uniquement les chiffres de ce tableau. Ce n'est pas une intelligence artificielle. Choisissez une question proposée, ou citez un indicateur affiché.";
}

export function RoleOverview({ model }: { model: RoleOverviewModel }) {
  const [ask, setAsk] = useState("");
  const [thread, setThread] = useState<{ q: string; a: string }[]>([]);
  const askBoard = (text: string) => {
    const q = text.trim();
    if (!q) return;
    setThread((prev) => [...prev, { q, a: answerFromBoard(q, model) }]);
    setAsk("");
  };
  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    askBoard(ask);
  };
  const initials = (name: string) => String(name).split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div className="crm-overview">
      <div className="crm-insight-stack" aria-hidden="true">
        <div className="crm-insight-ghost g3" />
        <div className="crm-insight-ghost g2" />
      </div>
      <div className="crm-insight">
        <div className="crm-insight-ic"><AlertTriangle size={22} /></div>
        <div>
          <div className="crm-insight-kicker">Point d'attention</div>
          <div className="crm-insight-text">{model.attention}</div>
        </div>
      </div>

      <div className="crm-overview-head">
        <div className="crm-overview-title">
          <JourCalendrier />
          <div>
            <div className="crm-overview-kicker">{model.kicker}</div>
            <h1>Tableau de bord</h1>
          </div>
        </div>
        <div className="crm-filters">
          <ChoixPartenaire perimetre={model.filterLabel} />
        </div>
      </div>

      <div className="crm-layout">
        <div className="crm-board">
          <div className="crm-grid">
            <Card title={model.primary.title} icon={<PackageCheck size={16} />}>
              <div className="crm-big" style={{ color: kpiInk(model.primary.good) }}>{model.primary.big}</div>
              <div className="crm-sub">{model.primary.sub}</div>
              <ProgressSplit
                value={model.primary.progress}
                leftLabel={model.primary.leftLabel}
                leftValue={model.primary.leftValue}
                rightLabel={model.primary.rightLabel}
                rightValue={model.primary.rightValue}
              />
            </Card>

            <Card title={model.gauge.title} icon={<RefreshCw size={16} />}>
              <SemiGauge
                value={model.gauge.value}
                leftLabel={model.gauge.leftLabel}
                leftValue={model.gauge.leftValue}
                rightLabel={model.gauge.rightLabel}
                rightValue={model.gauge.rightValue}
              />
            </Card>
          </div>

          <div className="crm-grid-scroll">
            <Card title={model.trend.title} icon={<AlertTriangle size={16} />}>
              <div className="crm-card-top">
                <div className="crm-big" style={{ color: kpiInk(model.trend.good) }}>{model.trend.big}<span className="crm-big-unit">%</span></div>
                <div className="crm-card-side">
                  <div>{model.trend.sideLabel}</div>
                  <div><b>{model.trend.sideValue}</b></div>
                </div>
              </div>
              <AreaTrend values={model.trend.values} labels={model.trend.labels} accent={kpiColor(model.trend.good)} formatValue={model.trend.formatValue} />
              <div className="crm-mini-grid">
                {model.trend.minis.map((m) => <div key={m.label}><span>{m.label}</span><b>{m.value}</b></div>)}
              </div>
            </Card>

            <Card title={model.bars.title} icon={<FolderCheck size={16} />}>
              <div className="crm-card-top">
                <div className="crm-big" style={{ color: kpiInk(model.bars.good) }}>{model.bars.big}<span className="crm-big-unit">%</span></div>
                <div className="crm-card-side">
                  <div>{model.bars.sideLabel}</div>
                  <div><b>{model.bars.sideValue}</b></div>
                </div>
              </div>
              <SparkBars values={model.bars.values} labels={model.bars.labels} accent="#1685c0" tall formatValue={model.bars.formatValue} />
              <div className="crm-mini-grid">
                {model.bars.minis.map((m) => <div key={m.label}><span>{m.label}</span><b>{m.value}</b></div>)}
              </div>
            </Card>

            <Card title={model.volumes.title} icon={<FolderCheck size={16} />}>
              <div className="crm-card-top">
                <div className="crm-big" style={{ color: kpiInk(model.volumes.good) }}>{model.volumes.big}<span className="crm-big-unit">%</span></div>
                <div className="crm-card-side">
                  <div>{model.volumes.sideLabel}</div>
                  <div><b>{model.volumes.sideValue}</b></div>
                </div>
              </div>
              <AreaTrend values={model.volumes.values} labels={model.volumes.labels} accent={kpiColor(model.volumes.good)} formatValue={model.volumes.formatValue} />
              <div className="crm-mini-grid">
                {model.volumes.minis.map((m) => <div key={m.label}><span>{m.label}</span><b>{m.value}</b></div>)}
              </div>
            </Card>
          </div>
        </div>

        <aside className="crm-assistant">
          <div className="crm-assistant-head"><Sparkles size={16} /><span>Repères</span></div>
          <div className="crm-assistant-thread">
            <div className="crm-bubble ai">
              <div className="crm-bubble-who">Chiffres de ce tableau</div>
              <div className="crm-ai-block">
                <div className="crm-ai-title">Principaux écarts</div>
                {model.rows.map((row) => (
                  <div key={row.label} className={`crm-ai-row${row.warn ? " warn" : ""}`}><span>{row.label}</span><b>{row.value}</b></div>
                ))}
                <div className="crm-ai-bar"><i style={{ width: `${Math.min(100, Math.max(0, model.bar))}%` }} /></div>
              </div>
              {model.suggestions.map((x) => (
                <button key={x.q} type="button" className="crm-suggest" onClick={() => askBoard(x.q)}>
                  <b>{x.q}</b>
                  <span>{x.a}</span>
                </button>
              ))}
            </div>
            {thread.map((turn, index) => (
              <div key={`${turn.q}-${index}`} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div className="crm-bubble me"><div className="crm-bubble-who">Vous</div>{turn.q}</div>
                <div className="crm-bubble ai"><div className="crm-bubble-who">Repères</div>{turn.a}</div>
              </div>
            ))}
          </div>
          <form className="crm-assistant-compose" onSubmit={submit}>
            <div className="crm-compose-row">
              <input placeholder="Question sur ces indicateurs" value={ask} onChange={(e) => setAsk(e.target.value)} />
              <button type="submit" className="crm-send" aria-label="Envoyer"><Send size={15} /></button>
            </div>
          </form>
        </aside>
      </div>

      <div className="crm-clients">
        {model.chips.map((chip) => (
          <button key={chip.key} type="button" className="crm-client" onClick={chip.onClick}>
            <span className="crm-client-av">{initials(chip.label) || "•"}</span>
            <span>{chip.label}</span>
          </button>
        ))}
        {model.quick.map((q) => (
          <button key={q.label} type="button" className="crm-qs" onClick={q.onClick}>
            <span>{q.label}</span><b>{q.value}</b>
          </button>
        ))}
      </div>
    </div>
  );
}

export function dossierWord(n: number) {
  return countLabel(n, "dossier", "dossiers");
}
