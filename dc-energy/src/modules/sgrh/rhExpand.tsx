import { useMemo, useState } from "react";
import { Check, Circle } from "lucide-react";
import { FILIALE } from "@/lib/config";
import { dbDelete, dbInsert, dbUpdate, insertAvecRefUnique, nextRefFrais } from "@/lib/db";
import { exportToExcel, PJ } from "@/lib/documents";
import { fmtGNF, todayISOGuinee, uid } from "@/lib/format";
import { toast } from "@/lib/ui";
import { AsyncButton, EmptyRow, FileDrop, Field, Grid, Kpi, KpiGrid, Panel, TableWrap } from "@/components/kit";
import { DATA, commit, useData } from "@/store/data";
import { DIRECTION_LABELS } from "@/store/roles";
import { currentPerson, go, useSession } from "@/store/session";
import { envoyerAuxRoles } from "@/app/Messagerie";
import { currentEmployee, joursRestants, profileForEmploye } from "./employeeContext";
import { employeDossierPret, openEmployeEditModal } from "./rh";
import { ouvrirFicheEmploye } from "./effectifs";
import { TYPES_CONGE } from "./congesTypes";

function plural(n: number) {
  return n > 1 ? "s" : "";
}

/* ======================================================================== */
/* 1. Alertes contrats / période d'essai                                     */
/* ======================================================================== */

const DECISIONS_RENOUVELLEMENT: Record<string, string> = {
  a_decider: "À décider",
  renouveler: "Renouveler",
  ne_pas_renouveler: "Ne pas renouveler",
  converti_cdi: "Converti en CDI",
};

export function ViewRH_alertes() {
  const data = useData();
  const contrats = data.contratsTravail || [];
  const employes = data.employes || [];

  const expirations = contrats.filter((c: any) => {
    const j = joursRestants(c.dateFin);
    return j != null && j <= 60;
  }).sort((a: any, b: any) => String(a.dateFin).localeCompare(String(b.dateFin)));

  const essais = employes
    .map((e: any) => ({ e, j: joursRestants(e.dateFinEssai) }))
    .filter((x: any) => x.j != null && x.j <= 45)
    .sort((a: any, b: any) => (a.j as number) - (b.j as number));

  const renouvellements = contrats.filter((c: any) =>
    c.dateFin && (c.decisionRenouvellement === "a_decider" || !c.decisionRenouvellement) && (joursRestants(c.dateFin) ?? 999) <= 60,
  );

  return (
    <>
      <Panel title="Alertes RH — contrats & période d'essai" sub="Échéances à 60 jours, essais à 45 jours, décisions de renouvellement.">
        <KpiGrid cols={3}>
          <Kpi label="Contrats ≤ 60 j" value={expirations.length} tone={expirations.length ? "danger" : undefined} />
          <Kpi label="Essais ≤ 45 j" value={essais.length} tone={essais.length ? "danger" : undefined} />
          <Kpi label="Renouvellements à décider" value={renouvellements.length} tone={renouvellements.length ? "danger" : undefined} />
        </KpiGrid>
        <div style={{ marginTop: 12 }}>
          <button type="button" className="btn gold sm" onClick={() => void envoyerRappelsContrats()}>Envoyer les rappels (RH + managers)</button>
        </div>
      </Panel>

      <Panel title="Contrats arrivant à échéance" count={expirations.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Employé</th><th>Type</th><th>Fin</th><th>Délai</th><th>Décision</th><th></th></tr></thead>
            <tbody>
              {expirations.length === 0 ? <EmptyRow cols={7}>Aucun contrat dans la fenêtre d'alerte.</EmptyRow> : null}
              {expirations.map((c: any) => {
                const j = joursRestants(c.dateFin) ?? 0;
                return (
                  <tr key={c.id}>
                    <td className="ref">{c.ref}</td>
                    <td className="rowtitle">{c.employeNom}</td>
                    <td>{c.typeContrat}</td>
                    <td className="rowsub">{c.dateFin}</td>
                    <td><span style={{ color: j < 0 ? "var(--red-dark)" : j <= 30 ? "var(--gold-dark)" : "var(--text-2)", fontWeight: 600 }}>{j < 0 ? "Expiré" : `${j} j`}</span></td>
                    <td>
                      <select
                        className="field-input"
                        style={{ maxWidth: 180 }}
                        value={c.decisionRenouvellement || "a_decider"}
                        onChange={(e) => void setDecisionRenouvellement(c.id, e.target.value)}
                      >
                        {Object.entries(DECISIONS_RENOUVELLEMENT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </select>
                    </td>
                    <td><button type="button" className="btn ghost sm" onClick={() => go("rh_contrats")}>Contrats</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel title="Périodes d'essai" count={essais.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Employé</th><th>Poste</th><th>Fin d'essai</th><th>Délai</th><th></th></tr></thead>
            <tbody>
              {essais.length === 0 ? <EmptyRow cols={5}>Aucune période d'essai dans la fenêtre d'alerte.</EmptyRow> : null}
              {essais.map(({ e, j }: any) => (
                <tr key={e.id}>
                  <td className="rowtitle">{e.nom}</td>
                  <td>{e.poste}</td>
                  <td className="rowsub">{e.dateFinEssai}</td>
                  <td><span style={{ color: j < 0 ? "var(--red-dark)" : "var(--gold-dark)", fontWeight: 600 }}>{j < 0 ? "Terminée" : `${j} j`}</span></td>
                  <td><button type="button" className="btn ghost sm" onClick={() => ouvrirFicheEmploye(e.ref)}>Fiche</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

async function setDecisionRenouvellement(id: string, decision: string) {
  const c = (DATA.contratsTravail || []).find((x: any) => x.id === id);
  if (!c) return;
  const prev = c.decisionRenouvellement;
  c.decisionRenouvellement = decision;
  commit();
  const ok = await dbUpdate("contrats_travail", c.ref, { decision_renouvellement: decision });
  if (!ok) {
    c.decisionRenouvellement = prev;
    commit();
    toast("Échec — la décision n'a pas été enregistrée.");
    return;
  }
  toast(`Décision enregistrée pour ${c.ref}.`);
}

export async function envoyerRappelsContrats() {
  const contrats = (DATA.contratsTravail || []).filter((c: any) => {
    const j = joursRestants(c.dateFin);
    return j != null && j <= 60 && j >= -7;
  });
  const essais = (DATA.employes || []).filter((e: any) => {
    const j = joursRestants(e.dateFinEssai);
    return j != null && j <= 45 && j >= -7;
  });
  if (!contrats.length && !essais.length) {
    toast("Rien à rappeler pour le moment.");
    return;
  }
  const lines = [
    "Alertes RH — échéances à traiter :",
    ...contrats.slice(0, 12).map((c: any) => `• Contrat ${c.ref} (${c.employeNom}) — fin ${c.dateFin}`),
    ...essais.slice(0, 8).map((e: any) => `• Essai ${e.nom} — fin ${e.dateFinEssai}`),
  ];
  const n = await envoyerAuxRoles(["rh", "dg", "dga"], lines.join("\n"));
  const today = todayISOGuinee();
  for (const c of contrats) {
    c.alerteEnvoyeeLe = today;
    void dbUpdate("contrats_travail", c.ref, { alerte_envoyee_le: today });
  }
  commit();
  toast(`Rappel envoyé à ${n} destinataire${plural(n)} (RH / DG / DGA).`);
}

/* ======================================================================== */
/* 2. Hub congés & absences                                                  */
/* ======================================================================== */

export function ViewRH_absences() {
  const data = useData();
  const [mois, setMois] = useState(() => todayISOGuinee().slice(0, 7));
  const employes = (data.employes || []).filter((e: any) => employeDossierPret(e) && !e.dateSortie);
  const conges = data.conges || [];
  const pointages = data.pointages || [];
  const pending = conges.filter((c: any) => c.statut === "attente_dg" || c.statut === "attente_controle_interne");
  const absences = pointages.filter((p: any) => p.type === "absence").slice().reverse().slice(0, 40);
  const retards = pointages.filter((p: any) => p.type === "retard").slice().reverse().slice(0, 40);

  const calendarDays = buildMonthCalendar(mois, conges, pointages);
  const calendrierVide = calendarDays.every((day) => day.events.length === 0);

  return (
    <>
      <Panel title="Congés & absences" sub="Soldes, calendrier d'équipe, demandes en attente et historique pointage.">
        <KpiGrid cols={4}>
          <Kpi label="Employés suivis" value={employes.length} />
          <Kpi label="Demandes en attente" value={pending.length} tone={pending.length ? "danger" : undefined} />
          <Kpi label="Absences (historique)" value={pointages.filter((p: any) => p.type === "absence").length} />
          <Kpi label="Retards (historique)" value={pointages.filter((p: any) => p.type === "retard").length} />
        </KpiGrid>
        <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn ghost sm" onClick={() => go("rh_conges")}>Liste des congés</button>
          <button type="button" className="btn gold sm" onClick={() => go("rh_nouveau_conge")}>Nouvelle demande</button>
          <button type="button" className="btn ghost sm" onClick={() => go("rh_pointage")}>Pointage</button>
        </div>
      </Panel>

      <Panel title="Soldes de congés" count={employes.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Employé</th><th>Direction</th><th>Solde</th><th></th></tr></thead>
            <tbody>
              {employes.length === 0 ? <EmptyRow cols={4}>Aucun employé éligible.</EmptyRow> : null}
              {employes.slice().sort((a: any, b: any) => String(a.nom).localeCompare(String(b.nom), "fr")).map((e: any) => (
                <tr key={e.id}>
                  <td className="rowtitle">{e.nom}</td>
                  <td className="rowsub">{DIRECTION_LABELS[e.department] || e.department || "—"}</td>
                  <td><b style={{ color: Number(e.soldeConges) <= 5 ? "var(--gold-dark)" : undefined }}>{e.soldeConges ?? 0} j</b></td>
                  <td><button type="button" className="btn ghost sm" onClick={() => ouvrirFicheEmploye(e.ref)}>Fiche</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel title="Calendrier d'équipe" sub="Congés validés (vert), en attente (or) et absences pointées (rouge).">
        <div style={{ marginBottom: 12, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <input type="month" className="field-input" style={{ maxWidth: 200 }} value={mois} onChange={(e) => setMois(e.target.value)} />
          <span className="rowsub">Vert = validé · Or = en attente · Rouge = absence</span>
        </div>
        {calendrierVide ? (
          <div className="rowsub" style={{ marginBottom: 10 }}>
            Aucun congé ni absence pour ce mois. Change de mois ou ouvre la liste des congés.
          </div>
        ) : null}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 6 }}>
          {["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"].map((d) => (
            <div key={d} className="rowsub" style={{ textAlign: "center", fontWeight: 700 }}>{d}</div>
          ))}
          {calendarDays.map((day) => (
            <div
              key={day.key}
              style={{
                minHeight: 64, padding: 6, borderRadius: 8,
                border: "1px solid var(--gray-100)",
                background: day.inMonth ? "var(--surface, transparent)" : "transparent",
                opacity: day.inMonth ? 1 : 0.35,
              }}
            >
              <div className="rowsub" style={{ fontWeight: 700 }}>{day.label}</div>
              {day.events.slice(0, 3).map((ev, i) => (
                <div
                  key={i}
                  style={{
                    fontSize: 10,
                    color: ev.kind === "absence" ? "var(--red-dark)" : ev.kind === "pending" ? "var(--gold-dark)" : "var(--green-dark)",
                  }}
                >
                  {ev.text}
                </div>
              ))}
              {day.events.length > 3 ? <div className="rowsub" style={{ fontSize: 10 }}>+{day.events.length - 3}</div> : null}
            </div>
          ))}
        </div>
      </Panel>

      <Panel title="Demandes en attente" count={pending.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Employé</th><th>Type</th><th>Période</th><th>Statut</th><th></th></tr></thead>
            <tbody>
              {pending.length === 0 ? <EmptyRow cols={6}>Aucune demande en attente.</EmptyRow> : null}
              {pending.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td className="rowtitle">{c.employeNom}</td>
                  <td>{c.type}</td>
                  <td className="rowsub">{c.dateDebut} → {c.dateFin}</td>
                  <td><span className="rowsub">{c.statut === "attente_controle_interne" ? "Contrôle Interne" : c.statut === "attente_dg" ? "DG" : c.statut}</span></td>
                  <td><button type="button" className="btn ghost sm" onClick={() => go("rh_conges")}>Ouvrir</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <div className="layout2">
        <Panel title="Absences (pointage)" count={absences.length}>
          <TableWrap>
            <table>
              <thead><tr><th>Date</th><th>Employé</th><th>Commentaire</th></tr></thead>
              <tbody>
                {absences.length === 0 ? <EmptyRow cols={3}>Aucune absence.</EmptyRow> : null}
                {absences.map((p: any) => (
                  <tr key={p.id}><td className="rowsub">{p.date}</td><td>{p.employeNom}</td><td className="rowsub">{p.commentaire || "—"}</td></tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Panel>
        <Panel title="Retards (pointage)" count={retards.length}>
          <TableWrap>
            <table>
              <thead><tr><th>Date</th><th>Employé</th><th>Minutes</th></tr></thead>
              <tbody>
                {retards.length === 0 ? <EmptyRow cols={3}>Aucun retard.</EmptyRow> : null}
                {retards.map((p: any) => (
                  <tr key={p.id}><td className="rowsub">{p.date}</td><td>{p.employeNom}</td><td>{p.minutesRetard || 0} min</td></tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Panel>
      </div>
    </>
  );
}

function buildMonthCalendar(mois: string, conges: any[], pointages: any[]) {
  const [y, m] = mois.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const startPad = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(y, m, 0).getDate();
  const cells: { key: string; label: string; inMonth: boolean; events: { kind: string; text: string }[] }[] = [];
  const dayIso = (v: any) => {
    const s = String(v || "");
    return s.length >= 10 ? s.slice(0, 10) : s;
  };
  for (let i = 0; i < startPad; i++) {
    cells.push({ key: `pad-${i}`, label: "", inMonth: false, events: [] });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${mois}-${String(d).padStart(2, "0")}`;
    const events: { kind: string; text: string }[] = [];
    conges.forEach((c: any) => {
      if (c.statut === "rejete") return;
      const debut = dayIso(c.dateDebut);
      const fin = dayIso(c.dateFin);
      if (!debut || !fin || debut > iso || fin < iso) return;
      const prenom = c.employeNom?.split(" ")[0] || "Congé";
      if (c.statut === "valide") events.push({ kind: "conge", text: prenom });
      else if (c.statut === "attente_dg" || c.statut === "attente_controle_interne") {
        events.push({ kind: "pending", text: `${prenom}…` });
      }
    });
    pointages.forEach((p: any) => {
      if (p.type === "absence" && dayIso(p.date) === iso) events.push({ kind: "absence", text: p.employeNom?.split(" ")[0] || "Abs." });
    });
    cells.push({ key: iso, label: String(d), inMonth: true, events });
  }
  while (cells.length % 7 !== 0) cells.push({ key: `end-${cells.length}`, label: "", inMonth: false, events: [] });
  return cells;
}

/* ======================================================================== */
/* 3. Documents employé                                                      */
/* ======================================================================== */

const TYPES_DOC_DEFAUT = ["CNI", "Contrat signé", "RIB", "Diplôme", "Attestation médicale", "Casier judiciaire"];

export function ViewRH_documents() {
  const data = useData();
  const docs = data.employeDocuments || [];
  const employes = (data.employes || []).filter((e: any) => employeDossierPret(e));
  const obligatoires: string[] = data.parametresRH?.documentsObligatoires || ["CNI", "Contrat signé", "RIB"];
  const [employeRef, setEmployeRef] = useState("");
  const [typeDocument, setTypeDocument] = useState(TYPES_DOC_DEFAUT[0]);
  const [dateExpiration, setDateExpiration] = useState("");
  const [obligatoire, setObligatoire] = useState(true);
  const [fichier, setFichier] = useState("");
  const [filtreManquants, setFiltreManquants] = useState(false);

  const manquants = employes.flatMap((e: any) => {
    const have = new Set(docs.filter((d: any) => d.employeRef === e.ref).map((d: any) => d.typeDocument));
    return obligatoires.filter((t) => !have.has(t)).map((t) => ({ employe: e, type: t }));
  });

  const expires = docs.filter((d: any) => {
    const j = joursRestants(d.dateExpiration);
    return j != null && j <= 60;
  });

  const list = filtreManquants ? [] : docs.slice().reverse();

  return (
    <>
      <Panel title="Documents employés" sub="Pièces obligatoires, expirations et pièces jointes sécurisées.">
        <KpiGrid cols={3}>
          <Kpi label="Documents enregistrés" value={docs.length} />
          <Kpi label="Manquants" value={manquants.length} tone={manquants.length ? "danger" : undefined} />
          <Kpi label="Expirent ≤ 60 j" value={expires.length} tone={expires.length ? "danger" : undefined} />
        </KpiGrid>
      </Panel>

      <Panel title="Ajouter un document">
        <Grid cols={2} style={{ marginBottom: 12 }}>
          <Field label="Employé">
            <select className="field-input" value={employeRef} onChange={(e) => setEmployeRef(e.target.value)}>
              <option value="">Sélectionner…</option>
              {employes.map((e: any) => <option key={e.ref} value={e.ref}>{e.nom}</option>)}
            </select>
          </Field>
          <Field label="Type de document">
            <select className="field-input" value={typeDocument} onChange={(e) => setTypeDocument(e.target.value)}>
              {[...new Set([...TYPES_DOC_DEFAUT, ...obligatoires])].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="Date d'expiration">
            <input type="date" className="field-input" value={dateExpiration} onChange={(e) => setDateExpiration(e.target.value)} />
          </Field>
          <Field label="Obligatoire">
            <select className="field-input" value={obligatoire ? "1" : "0"} onChange={(e) => setObligatoire(e.target.value === "1")}>
              <option value="1">Oui</option>
              <option value="0">Non</option>
            </select>
          </Field>
        </Grid>
        <FileDrop folder="employe-documents" value={fichier || null} label="Joindre le document" onChange={(stored) => setFichier(stored)} onClear={() => setFichier("")} />
        <div style={{ marginTop: 10 }}>
          <button type="button" className="btn gold sm" onClick={() => void ajouterDocumentEmploye({ employeRef, typeDocument, dateExpiration, obligatoire, fichier })}>Enregistrer</button>
        </div>
      </Panel>

      <Panel title={filtreManquants ? "Documents manquants" : "Tous les documents"} count={filtreManquants ? manquants.length : list.length}>
        <div style={{ marginBottom: 10, display: "flex", gap: 8 }}>
          <button type="button" className={`btn sm ${!filtreManquants ? "gold" : "ghost"}`} onClick={() => setFiltreManquants(false)}>Tous</button>
          <button type="button" className={`btn sm ${filtreManquants ? "gold" : "ghost"}`} onClick={() => setFiltreManquants(true)}>Manquants</button>
        </div>
        <TableWrap>
          <table>
            <thead><tr><th>Employé</th><th>Type</th><th>Expiration</th><th>Fichier</th><th></th></tr></thead>
            <tbody>
              {filtreManquants ? (
                manquants.length === 0 ? <EmptyRow cols={5}>Aucun document manquant.</EmptyRow> : manquants.map((m, i) => (
                  <tr key={`${m.employe.ref}-${m.type}-${i}`}>
                    <td className="rowtitle">{m.employe.nom}</td>
                    <td>{m.type}</td>
                    <td className="rowsub">—</td>
                    <td><span className="tag" style={{ color: "var(--gold-dark)" }}>Manquant</span></td>
                    <td><button type="button" className="btn ghost sm" onClick={() => { setEmployeRef(m.employe.ref); setTypeDocument(m.type); setObligatoire(true); }}>Compléter</button></td>
                  </tr>
                ))
              ) : (
                list.length === 0 ? <EmptyRow cols={5}>Aucun document.</EmptyRow> : list.map((d: any) => {
                  const j = joursRestants(d.dateExpiration);
                  return (
                    <tr key={d.id}>
                      <td className="rowtitle">{d.employeNom}</td>
                      <td>{d.typeDocument}{d.obligatoire ? " *" : ""}</td>
                      <td className="rowsub" style={{ color: j != null && j <= 30 ? "var(--red-dark)" : undefined }}>{d.dateExpiration || "—"}</td>
                      <td>{d.fichier ? <PJ value={d.fichier} /> : "—"}</td>
                      <td><button type="button" className="btn danger sm" onClick={() => void supprimerDocumentEmploye(d.id)}>Supprimer</button></td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

async function ajouterDocumentEmploye(input: { employeRef: string; typeDocument: string; dateExpiration: string; obligatoire: boolean; fichier: string }) {
  if (!input.employeRef || !input.typeDocument) { toast("Sélectionne un employé et un type."); return; }
  if (!input.fichier) { toast("Joins un fichier."); return; }
  const emp = (DATA.employes || []).find((e: any) => e.ref === input.employeRef);
  if (!emp) { toast("Employé introuvable."); return; }
  const { ref, data: inserted } = await insertAvecRefUnique("employe_documents", "EDOC-2026-", DATA.employeDocuments || [], (docRef) => ({
    ref: docRef,
    employe_ref: emp.ref,
    employe_nom: emp.nom,
    type_document: input.typeDocument,
    fichier: input.fichier,
    date_expiration: input.dateExpiration || null,
    obligatoire: input.obligatoire,
    statut: "fourni",
    cree_par: currentPerson(),
    filiale: emp.filiale || FILIALE,
    date_creation: todayISOGuinee(),
  }));
  if (!ref || !inserted) return;
  DATA.employeDocuments = DATA.employeDocuments || [];
  DATA.employeDocuments.push({
    id: inserted.id, ref, employeRef: emp.ref, employeNom: emp.nom, typeDocument: input.typeDocument,
    fichier: input.fichier, dateExpiration: input.dateExpiration || null, obligatoire: input.obligatoire,
    statut: "fourni", creePar: currentPerson(), filiale: emp.filiale || FILIALE, dateCreation: todayISOGuinee(),
  });
  commit();
  toast(`Document ${ref} enregistré pour ${emp.nom}.`);
}

async function supprimerDocumentEmploye(id: string) {
  const d = (DATA.employeDocuments || []).find(
    (x: any) => x.id === id
  );

  if (!d) return;

  // Delete from Supabase using the document UUID.
  const deleted = await dbDelete("employe_documents", id, "id");

  // Keep local state unchanged if the database deletion fails.
  if (!deleted) return;

  // Update the application only after successful database deletion.
  DATA.employeDocuments = (DATA.employeDocuments || []).filter(
    (x: any) => x.id !== id
  );

  commit();
  toast(`Document ${d.ref} supprimé définitivement.`);
}

/* ======================================================================== */
/* 4. Recrutement & onboarding                                               */
/* ======================================================================== */

const STAGES_CANDIDAT = [
  { id: "recu", label: "Reçu" },
  { id: "entretien", label: "Entretien" },
  { id: "offre", label: "Offre" },
  { id: "embauche", label: "Embauché" },
  { id: "rejete", label: "Rejeté" },
];

const ONBOARDING_DEFAULT_ITEMS = [
  { id: "docs", label: "Documents RH collectés", done: false },
  { id: "materiel", label: "Matériel remis", done: false },
  { id: "compte", label: "Compte applicatif créé", done: false },
  { id: "formation", label: "Formation d'accueil", done: false },
  { id: "equipe", label: "Présentation à l'équipe", done: false },
];

export function ViewRH_recrutement() {
  const data = useData();
  const list = (data.candidats || []).slice().reverse();
  const [nom, setNom] = useState("");
  const [poste, setPoste] = useState("");
  const [department, setDepartment] = useState("achats");
  const [email, setEmail] = useState("");
  const [telephone, setTelephone] = useState("");

  return (
    <>
      <Panel title="Recrutement" sub="Suivi des candidats de la candidature à l'embauche." count={list.length}>
        <Grid cols={2} style={{ marginBottom: 12 }}>
          <Field label="Nom"><input className="field-input" value={nom} onChange={(e) => setNom(e.target.value)} /></Field>
          <Field label="Poste visé"><input className="field-input" value={poste} onChange={(e) => setPoste(e.target.value)} /></Field>
          <Field label="Direction">
            <select className="field-input" value={department} onChange={(e) => setDepartment(e.target.value)}>
              {Object.keys(DIRECTION_LABELS).filter((k) => !["dg", "dga", "administrateur"].includes(k)).map((k) => (
                <option key={k} value={k}>{DIRECTION_LABELS[k]}</option>
              ))}
            </select>
          </Field>
          <Field label="Email"><input className="field-input" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Téléphone"><input className="field-input" value={telephone} onChange={(e) => setTelephone(e.target.value)} /></Field>
        </Grid>
        <button type="button" className="btn gold sm" onClick={() => void creerCandidat({ nom, poste, department, email, telephone })}>Ajouter le candidat</button>
      </Panel>
      <Panel title="Pipeline" count={list.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Nom</th><th>Poste</th><th>Étape</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={5}>Aucun candidat.</EmptyRow> : null}
              {list.map((c: any) => (
                <tr key={c.id}>
                  <td className="ref">{c.ref}</td>
                  <td className="rowtitle">{c.nom}</td>
                  <td>{c.posteVise}</td>
                  <td>
                    <select className="field-input" style={{ maxWidth: 160 }} value={c.stage} onChange={(e) => void setStageCandidat(c.id, e.target.value)}>
                      {STAGES_CANDIDAT.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                  </td>
                  <td>
                    {c.stage === "embauche" && !c.employeRef ? (
                      <button type="button" className="btn gold sm" onClick={() => embaucherCandidat(c)}>Créer le dossier employé</button>
                    ) : c.employeRef ? (
                      <button type="button" className="btn ghost sm" onClick={() => ouvrirFicheEmploye(c.employeRef)}>Dossier {c.employeRef}</button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

async function creerCandidat(input: { nom: string; poste: string; department: string; email: string; telephone: string }) {
  if (!input.nom.trim()) { toast("Le nom est requis."); return; }
  const { ref, data: inserted } = await insertAvecRefUnique("candidats", "CAND-2026-", DATA.candidats || [], (candRef) => ({
    ref: candRef,
    nom: input.nom.trim(),
    poste_vise: input.poste.trim() || null,
    department: input.department,
    email: input.email.trim() || null,
    telephone: input.telephone.trim() || null,
    stage: "recu",
    cree_par: currentPerson(),
    filiale: FILIALE,
    date_creation: todayISOGuinee(),
    date_mise_a_jour: todayISOGuinee(),
  }));
  if (!ref || !inserted) return;
  DATA.candidats = DATA.candidats || [];
  DATA.candidats.push({
    id: inserted.id, ref, nom: input.nom.trim(), posteVise: input.poste.trim(), department: input.department,
    email: input.email.trim() || null, telephone: input.telephone.trim() || null, stage: "recu", notes: null,
    employeRef: null, creePar: currentPerson(), filiale: FILIALE, dateCreation: todayISOGuinee(), dateMiseAJour: todayISOGuinee(),
  });
  commit();
  toast(`${ref} ajouté au pipeline.`);
}

async function setStageCandidat(id: string, stage: string) {
  const c = (DATA.candidats || []).find((x: any) => x.id === id);
  if (!c) return;
  const prev = c.stage;
  c.stage = stage;
  c.dateMiseAJour = todayISOGuinee();
  commit();
  const ok = await dbUpdate("candidats", c.ref, { stage, date_mise_a_jour: c.dateMiseAJour });
  if (!ok) { c.stage = prev; commit(); toast("Échec de la mise à jour."); }
}

function embaucherCandidat(c: any) {
  sessionStorage.setItem("dce_rh_prefill_candidat", JSON.stringify({
    nom: c.nom, poste: c.posteVise || "", department: c.department || "achats", candidatRef: c.ref,
  }));
  go("rh_nouveau_dossier");
  toast("Ouvre le dossier — les champs sont préremplis depuis le candidat. Après création, lance l'onboarding.");
}

export function ViewRH_onboarding() {
  const data = useData();
  const list = (data.onboardingChecklists || []).slice().reverse();
  const employes = (data.employes || []).filter((e: any) => employeDossierPret(e));
  const [employeRef, setEmployeRef] = useState("");

  return (
    <>
      <Panel title="Onboarding" sub="Check-list d'intégration : documents, matériel, compte, formation.">
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <select className="field-input" style={{ maxWidth: 280 }} value={employeRef} onChange={(e) => setEmployeRef(e.target.value)}>
            <option value="">Employé nouvellement embauché…</option>
            {employes.map((e: any) => <option key={e.ref} value={e.ref}>{e.nom}</option>)}
          </select>
          <button type="button" className="btn gold sm" onClick={() => void creerOnboarding(employeRef)}>Créer la check-list</button>
        </div>
      </Panel>
      {list.map((ob: any) => {
        const emp = employes.find((e: any) => e.ref === ob.employeRef);
        const items = (ob.items || []).map((item: any) =>
          item.id === "compte" && emp && profileForEmploye(emp) ? { ...item, done: true } : item,
        );
        const done = items.filter((i: any) => i.done).length;
        const pct = items.length ? Math.round((done / items.length) * 100) : 0;
        return (
          <Panel key={ob.id} title={`${ob.employeNom} — ${ob.ref}`} count={`${pct}%`} sub={ob.statut === "termine" ? "Clôturé" : "En cours"}>
            <div style={{ marginBottom: 10 }}>
              <div className="seuilbar"><div className="fill" style={{ width: `${pct}%`, background: pct === 100 ? "var(--green)" : "var(--gold)" }} /></div>
            </div>
            {items.map((item: any) => (
              <label key={item.id} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, cursor: "pointer" }}>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => void toggleOnboardingItem(ob.id, item.id)}
                  style={{ padding: 4 }}
                >
                  {item.done ? <Check size={16} color="var(--green-dark)" /> : <Circle size={16} />}
                </button>
                <span style={{ textDecoration: item.done ? "line-through" : undefined, opacity: item.done ? 0.7 : 1 }}>{item.label}</span>
              </label>
            ))}
            {pct === 100 && ob.statut !== "termine" ? (
              <button type="button" className="btn gold sm" style={{ marginTop: 8 }} onClick={() => void cloturerOnboarding(ob.id)}>Clôturer l'onboarding</button>
            ) : null}
          </Panel>
        );
      })}
      {list.length === 0 ? <Panel title="Aucune check-list"><div className="rowsub">Crée une check-list pour un employé récemment embauché.</div></Panel> : null}
    </>
  );
}

async function creerOnboarding(employeRef: string) {
  if (!employeRef) { toast("Sélectionne un employé."); return; }
  if ((DATA.onboardingChecklists || []).some((o: any) => o.employeRef === employeRef && o.statut !== "termine")) {
    toast("Une check-list est déjà ouverte pour cet employé.");
    return;
  }
  const emp = (DATA.employes || []).find((e: any) => e.ref === employeRef);
  if (!emp) return;
  const items = ONBOARDING_DEFAULT_ITEMS.map((i) => ({ ...i }));
  if (profileForEmploye(emp)) {
    const compte = items.find((i) => i.id === "compte");
    if (compte) compte.done = true;
  }
  const { ref, data: inserted } = await insertAvecRefUnique("onboarding_checklists", "ONB-2026-", DATA.onboardingChecklists || [], (onbRef) => ({
    ref: onbRef,
    employe_ref: emp.ref,
    employe_nom: emp.nom,
    items,
    statut: "en_cours",
    cree_par: currentPerson(),
    filiale: emp.filiale || FILIALE,
    date_creation: todayISOGuinee(),
  }));
  if (!ref || !inserted) return;
  DATA.onboardingChecklists = DATA.onboardingChecklists || [];
  DATA.onboardingChecklists.push({
    id: inserted.id, ref, employeRef: emp.ref, employeNom: emp.nom, items, statut: "en_cours",
    creePar: currentPerson(), filiale: emp.filiale || FILIALE, dateCreation: todayISOGuinee(), dateCloture: null,
  });
  commit();
  toast(`Onboarding ${ref} créé.`);
}

async function toggleOnboardingItem(id: string, itemId: string) {
  const ob = (DATA.onboardingChecklists || []).find((x: any) => x.id === id);
  if (!ob) return;
  const item = (ob.items || []).find((i: any) => i.id === itemId);
  if (!item) return;
  item.done = !item.done;
  commit();
  await dbUpdate("onboarding_checklists", ob.ref, { items: ob.items });
}

async function cloturerOnboarding(id: string) {
  const ob = (DATA.onboardingChecklists || []).find((x: any) => x.id === id);
  if (!ob) return;
  ob.statut = "termine";
  ob.dateCloture = todayISOGuinee();
  commit();
  await dbUpdate("onboarding_checklists", ob.ref, { statut: "termine", date_cloture: ob.dateCloture });
  toast(`Onboarding ${ob.ref} clôturé.`);
}

/* ======================================================================== */
/* 5. Rapports RH                                                            */
/* ======================================================================== */

export function ViewRH_rapports() {
  const data = useData();
  const employes = (data.employes || []).filter((e: any) => !e.dateSortie);
  const sortis = (data.employes || []).filter((e: any) => e.dateSortie);
  const contrats = data.contratsTravail || [];
  const bulletins = data.bulletinsPaie || [];
  const pointages = data.pointages || [];
  const conges = data.conges || [];

  const byDept: Record<string, number> = {};
  employes.forEach((e: any) => {
    const k = e.department || "non_renseigne";
    byDept[k] = (byDept[k] || 0) + 1;
  });
  const byContrat: Record<string, number> = {};
  employes.forEach((e: any) => {
    const k = e.typeContrat || "Non renseigné";
    byContrat[k] = (byContrat[k] || 0) + 1;
  });
  const masseSalariale = employes.reduce((s: number, e: any) => s + (Number(e.salaireBase) || 0), 0);
  const netPaie = bulletins.reduce((s: number, b: any) => s + (Number(b.salaireNet) || 0), 0);
  const absences = pointages.filter((p: any) => p.type === "absence").length;
  const retards = pointages.filter((p: any) => p.type === "retard").length;
  const contratsProches = contrats.filter((c: any) => {
    const j = joursRestants(c.dateFin);
    return j != null && j <= 60;
  }).length;

  return (
    <>
      <Panel title="Rapports & insights RH" sub="Effectifs, paie, contrats, absences et mouvements.">
        <KpiGrid cols={4}>
          <Kpi label="Effectif actif" value={employes.length} />
          <Kpi label="Masse salariale (base)" value={fmtGNF(masseSalariale)} />
          <Kpi label="Net bulletins" value={fmtGNF(netPaie)} />
          <Kpi label="Sorties" value={sortis.length} />
          <Kpi label="Absences" value={absences} />
          <Kpi label="Retards" value={retards} />
          <Kpi label="Contrats ≤ 60 j" value={contratsProches} tone={contratsProches ? "danger" : undefined} />
          <Kpi label="Congés validés" value={conges.filter((c: any) => c.statut === "valide").length} />
        </KpiGrid>
        <div style={{ marginTop: 12 }}>
          <button type="button" className="btn ghost sm" onClick={() => exporterRapportRH()}>Exporter Excel</button>
          <button type="button" className="btn ghost sm" style={{ marginLeft: 8 }} onClick={() => go("rh_alertes")}>Voir les alertes</button>
        </div>
      </Panel>
      <div className="layout2">
        <Panel title="Effectif par direction">
          <TableWrap>
            <table>
              <thead><tr><th>Direction</th><th>Effectif</th></tr></thead>
              <tbody>
                {Object.entries(byDept).sort((a, b) => b[1] - a[1]).map(([k, n]) => (
                  <tr key={k}><td>{DIRECTION_LABELS[k] || k}</td><td className="amount">{n}</td></tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Panel>
        <Panel title="Types de contrat">
          <TableWrap>
            <table>
              <thead><tr><th>Type</th><th>Effectif</th></tr></thead>
              <tbody>
                {Object.entries(byContrat).map(([k, n]) => (
                  <tr key={k}><td>{k}</td><td className="amount">{n}</td></tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Panel>
      </div>
    </>
  );
}

function exporterRapportRH() {
  const employes = DATA.employes || [];
  const rows = employes.map((e: any) => ({
    Ref: e.ref,
    Nom: e.nom,
    Poste: e.poste,
    Direction: DIRECTION_LABELS[e.department] || e.department,
    Contrat: e.typeContrat,
    SalaireBase: e.salaireBase,
    SoldeConges: e.soldeConges,
    FinEssai: e.dateFinEssai || "",
    Sortie: e.dateSortie || "",
  }));
  exportToExcel(
    "rapport-rh-effectifs",
    ["Ref", "Nom", "Poste", "Direction", "Contrat", "SalaireBase", "SoldeConges", "FinEssai", "Sortie"],
    rows.map((r) => [r.Ref, r.Nom, r.Poste, r.Direction, r.Contrat, r.SalaireBase, r.SoldeConges, r.FinEssai, r.Sortie]),
  );
  toast("Export Excel généré.");
}

/* ======================================================================== */
/* 6. Mon RH — self-service (tous les rôles)                                 */
/* ======================================================================== */

export function ViewMonRH() {
  useData();
  const { role, profile } = useSession();
  const emp = currentEmployee();
  const [leaveType, setLeaveType] = useState("Congé annuel");
  const [dateDebut, setDateDebut] = useState("");
  const [dateFin, setDateFin] = useState("");
  const [motif, setMotif] = useState("");

  const mesConges = emp ? (DATA.conges || []).filter((c: any) => c.employeRef === emp.ref).slice().reverse() : [];
  const mesContrats = emp ? (DATA.contratsTravail || []).filter((c: any) => c.employeRef === emp.ref) : [];
  const mesDocs = emp ? (DATA.employeDocuments || []).filter((d: any) => d.employeRef === emp.ref) : [];

  const isDirector = role?.positionLevel === "director";
  const teamLeaves = isDirector && profile
    ? (DATA.conges || []).filter((c: any) => {
      const e = (DATA.employes || []).find((x: any) => x.ref === c.employeRef);
      const p = e ? profileForEmploye(e) : null;
      return p?.manager_id === profile.id && c.statut === "valide";
    }).slice(0, 20)
    : [];

  if (!emp) {
    return (
      <Panel title="Mon RH" sub={`${role?.person || "Utilisateur"} — espace personnel`}>
        <div className="alert-box">
          Compte non lié à un dossier employé — contactez les Ressources humaines pour rattacher votre compte.
        </div>
        <div className="rowsub" style={{ marginTop: 12 }}>
          Une fois le lien établi, vous pourrez consulter votre dossier, demander un congé et proposer une mise à jour de profil.
        </div>
      </Panel>
    );
  }

  return (
    <>
      <Panel title="Mon RH" sub={`${emp.nom} · ${emp.poste || "—"} · solde ${emp.soldeConges ?? 0} j`}>
        <KpiGrid cols={3}>
          <Kpi label="Solde congés" value={`${emp.soldeConges ?? 0} j`} />
          <Kpi label="Contrats" value={mesContrats.length} />
          <Kpi label="Documents" value={mesDocs.length} />
        </KpiGrid>
        <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn ghost sm" onClick={() => ouvrirFicheEmploye(emp.ref)}>Voir ma fiche</button>
          <button type="button" className="btn ghost sm" onClick={() => openEmployeEditModal(emp.id)}>Demander une mise à jour</button>
        </div>
        {emp.modificationEnAttente && ["attente_controle_interne", "attente_dg"].includes(emp.modificationEnAttente.statut) ? (
          <div className="rowsub" style={{ marginTop: 8 }}>Une modification de dossier est déjà en cours de validation.</div>
        ) : null}
      </Panel>

      <Panel title="Demander un congé">
        <Grid cols={2} style={{ marginBottom: 10 }}>
          <Field label="Type">
            <select className="field-input" value={leaveType} onChange={(e) => setLeaveType(e.target.value)}>
              {TYPES_CONGE.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="Motif"><input className="field-input" value={motif} onChange={(e) => setMotif(e.target.value)} /></Field>
          <Field label="Du"><input type="date" className="field-input" value={dateDebut} onChange={(e) => setDateDebut(e.target.value)} /></Field>
          <Field label="Au"><input type="date" className="field-input" value={dateFin} onChange={(e) => setDateFin(e.target.value)} /></Field>
        </Grid>
        <AsyncButton className="btn gold sm" onClick={() => selfServiceLeaveSubmit(emp, leaveType, dateDebut, dateFin, motif)}>
          Soumettre au Contrôle Interne
        </AsyncButton>
      </Panel>

      <Panel title="Mes congés" count={mesConges.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Type</th><th>Période</th><th>Statut</th></tr></thead>
            <tbody>
              {mesConges.length === 0 ? <EmptyRow cols={4}>Aucune demande.</EmptyRow> : null}
              {mesConges.map((c: any) => (
                <tr key={c.id}><td className="ref">{c.ref}</td><td>{c.type}</td><td className="rowsub">{c.dateDebut} → {c.dateFin}</td><td>{c.statut}</td></tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel title="Mes documents" count={mesDocs.length}>
        <TableWrap>
          <table>
            <thead><tr><th>Type</th><th>Expiration</th><th>Fichier</th></tr></thead>
            <tbody>
              {mesDocs.length === 0 ? <EmptyRow cols={3}>Aucun document.</EmptyRow> : null}
              {mesDocs.map((d: any) => (
                <tr key={d.id}><td>{d.typeDocument}</td><td className="rowsub">{d.dateExpiration || "—"}</td><td>{d.fichier ? <PJ value={d.fichier} /> : "—"}</td></tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      {isDirector ? (
        <Panel title="Congés de mon équipe" count={teamLeaves.length} sub="Collaborateurs rattachés à vous (congés validés).">
          <TableWrap>
            <table>
              <thead><tr><th>Employé</th><th>Type</th><th>Période</th></tr></thead>
              <tbody>
                {teamLeaves.length === 0 ? <EmptyRow cols={3}>Aucun congé validé dans l'équipe.</EmptyRow> : null}
                {teamLeaves.map((c: any) => (
                  <tr key={c.id}><td>{c.employeNom}</td><td>{c.type}</td><td className="rowsub">{c.dateDebut} → {c.dateFin}</td></tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Panel>
      ) : null}
    </>
  );
}

async function selfServiceLeaveSubmit(emp: any, type: string, dateDebut: string, dateFin: string, motif: string) {
  if (!dateDebut || !dateFin) { toast("Indique les dates."); return; }
  if (dateFin < dateDebut) { toast("La date de fin doit être égale ou postérieure à la date de début."); return; }
  const jours = Math.max(1, Math.round((new Date(dateFin).getTime() - new Date(dateDebut).getTime()) / 86400000) + 1);
  const ref = await nextRefFrais("conges", "CG-2026-", DATA.conges);
  const newC: any = {
    id: uid("cg"), ref, employeRef: emp.ref, employeNom: emp.nom, type, dateDebut, dateFin, jours,
    motif: motif.trim() || null, statut: "attente_controle_interne", valideParDG: null, dateValidation: null,
    controleValidePar: null, controleValideLe: null, motifRejet: null,
    creePar: currentPerson(), dateCreation: DATA.today, filiale: emp.filiale || FILIALE,
  };
  const inserted = await dbInsert("conges", {
    ref, employe_ref: emp.ref, employe_nom: emp.nom, type, date_debut: dateDebut, date_fin: dateFin, jours,
    motif: newC.motif, statut: newC.statut, cree_par: newC.creePar, date_creation: newC.dateCreation, filiale: newC.filiale,
  });
  if (!inserted) return;
  newC.id = inserted.id;
  DATA.conges = [...(DATA.conges || []), newC];
  commit();
  await envoyerAuxRoles(["controle", "rh"], `Demande de congé ${ref} — ${emp.nom} (${type}, ${dateDebut} → ${dateFin}) — en attente du Contrôle Interne.`);
  toast(`${ref} soumise — en attente du Contrôle Interne.`);
}
