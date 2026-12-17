/*
 * Effectifs par direction, then a full employee file for RH, DG, DGA and the administrator.
 * Notes and tasks are stored in suivi_employe. Activity and open files come from the dossiers
 * already recorded under the employee's name.
 */
import { useState } from "react";
import { DATA, commit, useData } from "@/store/data";
import { currentPerson, currentProfile, go, useSession } from "@/store/session";
import { DIRECTION_LABELS } from "@/store/roles";
import { dbInsert, dbUpdate, dbDelete } from "@/lib/db";
import { FILIALE } from "@/lib/config";
import { fmtGNF } from "@/lib/format";
import { toast } from "@/lib/ui";
import { EmptyRow, Field, Panel, TableWrap } from "@/components/kit";
import { PJ } from "@/lib/documents";
import { ouvrirConversation } from "@/app/Messagerie";

const FICHE_KEY = "dce_fiche_employe";
const SECTEURS = Object.keys(DIRECTION_LABELS);
const OUVERT = /attente|brouillon|en_cours|preparation|a_echoir|non_echue|ouverte/i;

function meme(a: any, b: any) {
  return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
}

export function serviceEmploye(e: any): string {
  if (e?.department && DIRECTION_LABELS[e.department]) return e.department;
  if (e?.service && DIRECTION_LABELS[e.service]) return e.service;
  const p = `${e?.poste || ""} ${e?.nom || ""}`.toLowerCase();
  const hints: [string, string][] = [
    ["achat", "achats"], ["commerc", "commercial"], ["comptab", "comptable"],
    ["opérat", "operations"], ["operat", "operations"], ["contrôle", "controle"], ["controle", "controle"],
    ["secrét", "secretariat_general"], ["secret", "secretariat_general"], ["ressource", "rh"], ["rh", "rh"],
    ["transit", "transitaire"], ["projet", "projets_marches"], ["marché", "projets_marches"], ["marche", "projets_marches"],
    ["adjoint", "dga"], ["général", "dg"], ["general", "dg"],
  ];
  for (const [mot, service] of hints) if (p.includes(mot)) return service;
  return "non_renseigne";
}

export function ouvrirFicheEmploye(ref: string) {
  sessionStorage.setItem(FICHE_KEY, ref);
  go("rh_fiche", ref);
}

function compteLie(e: any) {
  if (e?.id) {
    const byId = (DATA.profilesComptes || []).find((c: any) => c.employee_id === e.id && c.actif !== false);
    if (byId) return byId;
  }
  const nom = String(e?.nom || "").trim().toLowerCase();
  return (DATA.profilesComptes || []).find((c: any) => String(c.full_name || "").trim().toLowerCase() === nom && c.actif !== false);
}

function lignesEmploye(nom: string) {
  const lignes: { famille: string; ref: string; titre: string; statut: string; ouvert: boolean; quand: string }[] = [];
  const push = (famille: string, ref: string, titre: string, statut: string, quand: string) => {
    lignes.push({ famille, ref: ref || "—", titre: titre || "—", statut: statut || "—", ouvert: OUVERT.test(statut || ""), quand: quand || "" });
  };
  (DATA.demandes || []).forEach((d: any) => {
    if (meme(d.demandeur, nom) || meme(d.creePar, nom)) push("Achat", d.ref, d.titre, d.statut, d.dateCreation);
  });
  (DATA.decaissements || []).forEach((d: any) => {
    if (meme(d.demandeur, nom) || meme(d.creePar, nom)) push("Décaissement", d.ref, d.objet, d.statut, d.dateCreation);
  });
  (DATA.conges || []).forEach((c: any) => {
    if (meme(c.employeNom, nom)) push("Congé", c.ref, c.type, c.statut, c.dateDebut);
  });
  (DATA.pointages || []).forEach((p: any) => {
    if (meme(p.employeNom, nom)) push("Pointage", "", p.type === "absence" ? "Absence" : `Retard ${p.minutesRetard || 0} min`, "enregistré", p.date);
  });
  (DATA.performances || []).forEach((p: any) => {
    if (meme(p.employeNom, nom)) push("Performance", p.ref, p.mois, "enregistré", p.dateCreation);
  });
  (DATA.demandesImpression || []).forEach((d: any) => {
    if (meme(d.demandeur, nom) || meme(d.creePar, nom)) push("Impression", d.ref, d.document, d.statut, d.dateCreation);
  });
  (DATA.contratsTravail || []).forEach((c: any) => {
    if (meme(c.employeNom, nom)) push("Contrat", c.ref, c.typeContrat, c.statut, c.dateDebut);
  });
  return lignes.sort((a, b) => String(b.quand).localeCompare(String(a.quand)));
}

export function ViewEffectifs() {
  useData();
  const [secteur, setSecteur] = useState("tous");
  const employes = DATA.employes || [];
  const tabs = [...SECTEURS, "non_renseigne"];
  const list = secteur === "tous"
    ? employes
    : employes.filter((e: any) => serviceEmploye(e) === secteur);
  const label = secteur === "tous"
    ? "Tous les employés"
    : secteur === "non_renseigne"
      ? "Direction non renseignée"
      : DIRECTION_LABELS[secteur];
  return (
    <div>
      <div className="row wrap" style={{ gap: 8, marginBottom: 14 }}>
        <button type="button" className={`btn sm ${secteur === "tous" ? "gold" : "ghost"}`} onClick={() => setSecteur("tous")}>
          Tous les employés ({employes.length})
        </button>
        {tabs.map((id) => {
          const n = employes.filter((e: any) => serviceEmploye(e) === id).length;
          const nom = id === "non_renseigne" ? "Non renseignée" : DIRECTION_LABELS[id];
          return (
            <button key={id} type="button" className={`btn sm ${secteur === id ? "gold" : "ghost"}`} onClick={() => setSecteur(id)}>
              {nom} ({n})
            </button>
          );
        })}
      </div>
      <Panel title={label} count={`${list.length} employé${list.length > 1 ? "s" : ""}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Nom</th><th>Poste</th><th>Contrat</th><th>Congés</th><th>Statut</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={7}>Aucun employé dans cette direction.</EmptyRow> : null}
              {list.map((e: any) => (
                <tr key={e.id || e.ref}>
                  <td className="ref">{e.ref}</td>
                  <td className="rowtitle">{e.nom}</td>
                  <td>{e.poste}</td>
                  <td>{e.typeContrat}</td>
                  <td>{e.soldeConges ?? 0} j</td>
                  <td>{e.statutValidationDG}</td>
                  <td><button type="button" className="btn gold sm" onClick={() => ouvrirFicheEmploye(e.ref)}>Ouvrir la fiche</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </div>
  );
}

function suiviDe(ref: string) {
  return (DATA.suiviEmploye || []).filter((s: any) => s.employeRef === ref);
}

async function ajouterSuivi(employeRef: string, type: "note" | "tache", titre: string, contenu: string, statut: string, echeance: string) {
  const row: any = {
    employeRef, type, titre, contenu, statut, echeance, creePar: currentPerson(), filiale: FILIALE, createdAt: new Date().toISOString(),
  };
  DATA.suiviEmploye = [row, ...(DATA.suiviEmploye || [])];
  commit();
  const inserted = await dbInsert("suivi_employe", {
    employe_ref: employeRef, type, titre, contenu, statut, echeance: echeance || null, cree_par: row.creePar, filiale: FILIALE,
  });
  if (inserted) { row.id = (inserted as any).id; commit(); return true; }
  DATA.suiviEmploye = (DATA.suiviEmploye || []).filter((x: any) => x !== row);
  commit();
  toast("Enregistrement impossible.");
  return false;
}

async function majTache(item: any, statut: string) {
  const prev = item.statut;
  item.statut = statut;
  commit();
  const ok = item.id ? await dbUpdate("suivi_employe", item.id, { statut }, "id") : false;
  if (!ok) { item.statut = prev; toast("Le statut n'a pas été enregistré."); commit(); }
}

async function supprimerSuivi(item: any) {
  if (!item?.id) {
    toast("Impossible de supprimer cet enregistrement.");
    return;
  }

  const confirme = window.confirm(
    `Supprimer définitivement "${item.titre || item.contenu || "cet enregistrement"}" ?`
  );

  if (!confirme) return;

  const ok = await dbDelete("suivi_employe", item.id, "id");

  if (!ok) return;

  DATA.suiviEmploye = (DATA.suiviEmploye || []).filter(
    (s: any) => s.id !== item.id
  );

  commit();
  toast("Enregistrement supprimé.");
}

export function ViewFicheEmploye() {
  useData();
  const session = useSession();
  const ref = (typeof session.params === "string" && session.params) || sessionStorage.getItem(FICHE_KEY) || "";
  const e = (DATA.employes || []).find((x: any) => x.ref === ref);
  const [note, setNote] = useState("");
  const [tache, setTache] = useState("");
  const [echeance, setEcheance] = useState("");
  if (!e) {
    return (
      <Panel title="Fiche employé">
        <p className="rowsub">Choisissez un employé dans Tous les employés ou Effectifs par direction.</p>
        <button type="button" className="btn ghost" onClick={() => go("rh_effectifs")}>Retour aux effectifs</button>
      </Panel>
    );
  }
  const service = serviceEmploye(e);
  const lignes = lignesEmploye(e.nom);
  const ouverts = lignes.filter((l) => l.ouvert);
  const clos = lignes.filter((l) => !l.ouvert);
  const suivi = suiviDe(e.ref);
  const taches = suivi.filter((s) => s.type === "tache");
  const notes = suivi.filter((s) => s.type === "note");
  const aLivrer = taches.filter((t) => t.statut === "a_livrer");
  const enCours = taches.filter((t) => t.statut === "en_cours");
  const terminees = taches.filter((t) => t.statut === "terminee");
  const progression = taches.length ? Math.round((terminees.length / taches.length) * 100) : 0;
  const compte = compteLie(e);
  const moi = currentProfile()?.id;
  return (
    <div>
      <div className="row wrap" style={{ justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
        <div>
          <h1 style={{ margin: 0 }}>{e.nom}</h1>
          <p className="rowsub">{e.ref} · {e.poste} · {service === "non_renseigne" ? "Direction non renseignée" : DIRECTION_LABELS[service]}</p>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn ghost" onClick={() => go("rh_effectifs")}>Retour</button>
          <button type="button" className="btn gold" disabled={!compte || compte.id === moi} onClick={() => compte && ouvrirConversation(compte.id)}>
            {compte ? "Écrire à cet employé" : "Aucun compte de connexion"}
          </button>
        </div>
      </div>

      <div className="kpi-grid" style={{ marginBottom: 14 }}>
        <div className="kpi"><div className="lbl">Contrat</div><div className="val" style={{ fontSize: 18 }}>{e.typeContrat || "—"}</div><div className="sub">Embauche {e.dateEmbauche || "—"}{e.dateFinEssai ? ` · essai jusqu'au ${e.dateFinEssai}` : ""}</div></div>
        <div className="kpi"><div className="lbl">Salaire de base</div><div className="val" style={{ fontSize: 18 }}>{fmtGNF(e.salaireBase || 0)}</div></div>
        <div className="kpi"><div className="lbl">Congés restants</div><div className="val">{e.soldeConges ?? 0} j</div></div>
        <div className="kpi"><div className="lbl">Avancement des tâches</div><div className="val">{progression}%</div><div className="sub">{terminees.length} terminée{terminees.length > 1 ? "s" : ""} / {taches.length}</div></div>
      </div>

      <Panel title="Documents RH" count={`${(DATA.employeDocuments || []).filter((d: any) => d.employeRef === e.ref).length}`}
        sub={<button type="button" className="btn ghost sm" onClick={() => go("rh_documents")}>Gérer les documents</button>}>
        <TableWrap>
          <table>
            <thead><tr><th>Type</th><th>Expiration</th><th>Fichier</th></tr></thead>
            <tbody>
              {(DATA.employeDocuments || []).filter((d: any) => d.employeRef === e.ref).length === 0
                ? <EmptyRow cols={3}>Aucun document — ouvrir Documents employés pour en ajouter.</EmptyRow>
                : (DATA.employeDocuments || []).filter((d: any) => d.employeRef === e.ref).map((d: any) => (
                  <tr key={d.id}><td>{d.typeDocument}</td><td className="rowsub">{d.dateExpiration || "—"}</td><td>{d.fichier ? <PJ value={d.fichier} /> : "—"}</td></tr>
                ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel title="Dossiers encore entre ses mains" count={`${ouverts.length}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Famille</th><th>Référence</th><th>Objet</th><th>Statut</th></tr></thead>
            <tbody>
              {ouverts.length === 0 ? <EmptyRow cols={4}>Aucun dossier ouvert à son nom.</EmptyRow> : null}
              {ouverts.map((l, i) => (
                <tr key={l.famille + l.ref + i}><td>{l.famille}</td><td className="ref">{l.ref}</td><td className="rowtitle">{l.titre}</td><td>{l.statut}</td></tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel title="Tâches à livrer et en cours">
        <div className="row wrap" style={{ gap: 8, marginBottom: 12 }}>
          <input className="field-input" style={{ flex: 1, minWidth: 180 }} placeholder="Nouvelle tâche" value={tache} onChange={(ev) => setTache(ev.target.value)} />
          <input type="date" className="field-input" style={{ maxWidth: 180 }} value={echeance} onChange={(ev) => setEcheance(ev.target.value)} />
          <button type="button" className="btn gold" onClick={async () => {
            if (!tache.trim()) { toast("Indiquez la tâche."); return; }
            const ok = await ajouterSuivi(e.ref, "tache", tache.trim(), "", "a_livrer", echeance);
            if (ok) { setTache(""); setEcheance(""); toast("Tâche enregistrée."); }
          }}>Ajouter</button>
        </div>
        {[{ titre: "À livrer", rows: aLivrer, next: "en_cours", action: "Démarrer" }, { titre: "En cours", rows: enCours, next: "terminee", action: "Marquer livrée" }].map((bloc) => (
          <div key={bloc.titre} style={{ marginBottom: 12 }}>
            <div className="field-label">{bloc.titre}</div>
            {bloc.rows.length === 0 ? <p className="rowsub">Aucune.</p> : bloc.rows.map((t: any) => (
              <div key={t.id || t.titre + t.createdAt} className="row" style={{ justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
                <span>{t.titre}{t.echeance ? ` · échéance ${t.echeance}` : ""} <span className="rowsub">· {t.creePar}</span></span>
                <div className="row" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() => majTache(t, bloc.next)}
                  >
                    {bloc.action}
                  </button>
                  <button
                    type="button"
                    className="btn danger sm"
                    onClick={() => supprimerSuivi(t)}
                  >
                    Supprimer
                  </button>
                </div>
              </div>
            ))}
          </div>
        ))}
        <div className="field-label">Terminées</div>
        {terminees.length === 0 ? <p className="rowsub">Aucune tâche livrée.</p> : terminees.map((t: any) => (
          <div
            key={t.id || t.createdAt}
            className="row"
            style={{ justifyContent: "space-between", gap: 8, marginBottom: 6 }}
          >
            <span className="rowsub">{t.titre} · {t.creePar}</span>
            <button
              type="button"
              className="btn danger sm"
              onClick={() => supprimerSuivi(t)}
            >
              Supprimer
            </button>
          </div>
        ))}
      </Panel>

      <Panel title="Note sur l'employé">
        <Field label="Appréciation, rappel ou compte rendu">
          <textarea className="field-input" rows={4} value={note} onChange={(ev) => setNote(ev.target.value)} />
        </Field>
        <button type="button" className="btn gold" style={{ marginTop: 8 }} onClick={async () => {
          if (!note.trim()) { toast("Écrivez la note."); return; }
          const ok = await ajouterSuivi(e.ref, "note", "Note", note.trim(), "publiee", "");
          if (ok) { setNote(""); toast("Note enregistrée."); }
        }}>Enregistrer la note</button>
        <div style={{ marginTop: 12 }}>
          {notes.length === 0 ? <p className="rowsub">Aucune note pour le moment.</p> : notes.map((n: any) => (
            <div key={n.id || n.createdAt} style={{ marginBottom: 8 }}>
              <div className="rowtitle">{n.creePar}</div>
              <div>{n.contenu}</div>
              <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <div className="rowsub">{String(n.createdAt || "").slice(0, 16).replace("T", " ")}</div>
                <button
                  type="button"
                  className="btn danger sm"
                  onClick={() => supprimerSuivi(n)}
                >
                  Supprimer
                </button>
              </div>
            </div>
          ))}
        </div>
      </Panel>

      <Panel title="Activité" count={`${clos.length} dossier${clos.length > 1 ? "s" : ""} clos · ${lignes.length} mouvement${lignes.length > 1 ? "s" : ""}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Famille</th><th>Référence</th><th>Objet</th><th>Statut</th><th>Date</th></tr></thead>
            <tbody>
              {lignes.length === 0 ? <EmptyRow cols={5}>Aucune activité enregistrée à ce nom.</EmptyRow> : null}
              {lignes.slice(0, 40).map((l, i) => (
                <tr key={l.famille + l.ref + i}><td>{l.famille}</td><td className="ref">{l.ref}</td><td>{l.titre}</td><td>{l.statut}</td><td className="rowsub">{l.quand}</td></tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </div>
  );
}
