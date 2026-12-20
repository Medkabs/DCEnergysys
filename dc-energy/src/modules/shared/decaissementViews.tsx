import { Check, Paperclip, Plus, Printer, X } from "lucide-react";
import { DATA, scoped, useData } from "@/store/data";
import { FILIALE } from "@/lib/config";
import { PJ, ACCEPT_DOCUMENTS } from "@/lib/documents";
import { fmtGNF } from "@/lib/format";
import { statutDecaissementLabel, statutLabel, statutTagClass } from "@/lib/statuts";
import { DIRECTION_LABELS } from "@/store/roles";
import { canRequestDeletion } from "@/lib/deletionRequests";
import { EmptyRow, Panel, TableWrap } from "@/components/kit";
import { openDemanderJustificatifAchatsModal } from "@/modules/achats";
import { Modal, closeModal, openModal } from "@/lib/ui";
import { DelaiCI } from "@/modules/manuel/manuelViews";
import {
  CATEGORIES_DECAISSEMENT, comptableConfirmerDecaissement, controleRejeterDecaissement, controleVerifierDecaissement,
  dcAjouterCategorie, dcAjouterLigne, dcDraft, dcFileChange, dcInput, dcRetirerFichier, dcSetField, dcStore, dcSubmit,
  dcSupprimerLigne, decaissementHistoriqueModal, dgRejeterDecaissement, dgValiderDecaissement, imprimerDecaissement,
  openDecaisserModal, openRenseignerMontantDecaissementModal, openSupprimerDecaissementModal, resetDcDraft,
} from "./decaissement";

function ExamenDecaissementModal({ id }: { id: string }) {
  const d = (DATA.decaissements || []).find((x: any) => x.id === id);
  if (!d) return null;
  const lignes = d.lignes || [];
  const info = (label: string, value: any) => <div className="stat-row"><span>{label}</span><span className="v">{value || "—"}</span></div>;
  return (
    <Modal title={`Examiner & vérifier — ${d.ref}`} sub={`${d.objet} · ${fmtGNF(d.montant)}`} width={620}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Fermer</button>
        <button className="btn danger" onClick={() => { closeModal(); void controleRejeterDecaissement(d.id); }}>Refuser</button>
        <button className="btn gold" onClick={() => { closeModal(); controleVerifierDecaissement(d.id); }}>Conforme — transmettre au DG/DGA</button>
      </>}>
      {info("Demandeur", d.demandeur)}
      {info("Service", d.service)}
      {info("Filiale", d.filiale)}
      {info("Catégorie", catLabel(d.categorie))}
      {info("Date du besoin", d.dateBesoin)}
      {info("Montant", fmtGNF(d.montant))}
      {d.montantRenseignePar ? info("Montant complété par", `${d.montantRenseignePar} — ${d.montantRenseigneLe || ""} (doit être justifié par une pièce)`) : null}
      {info("Confirmé par la Comptabilité", d.comptableConfirmePar ? `${d.comptableConfirmePar} — ${d.comptableConfirmeLe || ""}` : null)}
      <div className="rowsub" style={{ margin: "12px 0 6px", fontWeight: 700 }}>Lignes saisies par le demandeur</div>
      {lignes.length === 0 ? <div className="lateflag">⚠ Aucune ligne détaillée — refuser</div> : (
        <TableWrap>
          <table>
            <thead><tr><th>Désignation</th><th>Quantité</th></tr></thead>
            <tbody>{lignes.map((l: any, i: number) => <tr key={i}><td>{l.designation}</td><td>{l.quantite}</td></tr>)}</tbody>
          </table>
        </TableWrap>
      )}
      <div className="rowsub" style={{ margin: "12px 0 6px", fontWeight: 700 }}>Justificatif</div>
      {d.pieceJointe ? <PJ value={d.pieceJointe} /> : <div className="lateflag">⚠ Aucun justificatif — refuser</div>}
    </Modal>
  );
}

const req = (on: any) => (on ? <span style={{ color: "var(--red)" }}>*</span> : null);
const errStyle = (on: any) => (on ? { borderColor: "var(--red)" } : undefined);
const catLabel = (c: string) => CATEGORIES_DECAISSEMENT[c] || c;
const pjCell = (raw: any, none: any = <span style={{ color: "var(--text-3)" }}>Aucun</span>) => (raw ? <PJ value={raw} /> : none);

/** Only DC Energy rows are ever visible (original: filialeVisiblePourRole with currentFiliale() set). */
function filialeVisiblePourRole(filiale: string) {
  return filiale === FILIALE;
}

export function ViewDecaissement() {
  const data = useData();
  dcStore.use();

  if (dcDraft.success) {
    const ref = dcDraft.success;
    return (
      <div className="panel" style={{ maxWidth: 520 }}>
        <div style={{ textAlign: "center", padding: "14px 10px" }}>
          <div style={{ width: 52, height: 52, borderRadius: "50%", background: "var(--green-bg)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 14px", color: "var(--green-dark)" }}><Check size={24} /></div>
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".05em", color: "var(--text-3)", marginBottom: 6 }}>Décaissement enregistré</div>
          <h3 style={{ margin: "0 0 6px" }}>{ref}</h3>
          <div className="rowsub" style={{ marginBottom: 18 }}>Transmis à la Comptabilité pour confirmation.</div>
          <button className="btn gold" onClick={() => resetDcDraft()}>Nouveau décaissement</button>
        </div>
      </div>
    );
  }

  const err = dcDraft.errors || {};
  return (
    <>
      <div className="panel" style={{ maxWidth: 640 }}>
        <div className="panel-head"><h3>Décaissement</h3></div>
        <div className="rowsub" style={{ marginBottom: 16 }}>Réservé aux charges liées à l'État — Douane, Commissions, Impôts, Transport pour dépôt de dossiers. Circuit dédié : Comptabilité → Contrôle interne → DG/DGA → retour à la Comptabilité pour décaissement. Ne passe jamais par les Achats.</div>

        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Identité du demandeur {req(err.demandeur)}</div>
          <input type="text" className="field-input" style={errStyle(err.demandeur)} placeholder="Nom et prénom" value={dcDraft.demandeur || ""} onChange={(e) => dcInput("demandeur", e.target.value)} />
        </div>

        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Objet {req(err.objet)}</div>
          <input type="text" className="field-input" style={errStyle(err.objet)} placeholder="Ex : Dépôt de dossier douane — conteneur n°..." value={dcDraft.objet || ""} onChange={(e) => dcInput("objet", e.target.value)} />
        </div>

        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Catégorie {req(err.categorie)}</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            {Object.keys(CATEGORIES_DECAISSEMENT).map((k) => (
              <button key={k} type="button" className={`btn ${dcDraft.categorie === k ? "gold" : "ghost"} sm`} onClick={() => dcSetField("categorie", k)}>{CATEGORIES_DECAISSEMENT[k]}</button>
            ))}
            {(data.categoriesDecaissementPerso || []).map((c: any) => (
              <button key={c.id} type="button" className={`btn ${dcDraft.categorie === c.label ? "gold" : "ghost"} sm`} onClick={() => dcSetField("categorie", c.label || "")}>{c.label}</button>
            ))}
            {dcDraft.showAjoutCategorie ? (
              <>
                <input type="text" className="field-input" style={{ width: 180, display: "inline-block" }} placeholder="Nouvelle catégorie..." value={dcDraft.nouvelleCategorie || ""} onChange={(e) => dcInput("nouvelleCategorie", e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") dcAjouterCategorie(); }} autoFocus />
                <button type="button" className="btn gold sm" disabled={dcDraft.ajoutCategorieEnCours} onClick={dcAjouterCategorie}>{dcDraft.ajoutCategorieEnCours ? "Ajout..." : "Ajouter"}</button>
                <button type="button" className="btn ghost sm" onClick={() => dcInput("showAjoutCategorie", false)}>Annuler</button>
              </>
            ) : (
              <button type="button" className="btn ghost sm" onClick={() => dcInput("showAjoutCategorie", true)}><Plus size={14} /> Ajouter une catégorie</button>
            )}
          </div>
        </div>

        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Désignation et quantité {req(err.lignes)}</div>
          <TableWrap>
            <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 8 }}>
              <thead><tr><th style={{ width: "10%" }}>N°</th><th style={{ width: "60%" }}>Désignation</th><th style={{ width: "22%" }}>Quantité</th><th style={{ width: "8%" }}></th></tr></thead>
              <tbody>
                {dcDraft.lignes.map((l: any, i: number) => (
                  <tr key={i}>
                    <td className="rowsub" style={{ textAlign: "center" }}>{String(i + 1).padStart(2, "0")}</td>
                    <td><input type="text" className="field-input" style={errStyle(err.lignes)} placeholder="Ex : Frais de dépôt dossier" value={l.designation || ""} onChange={(e) => { l.designation = e.target.value; dcStore.notify(); }} /></td>
                    <td><input type="text" className="field-input" style={errStyle(err.lignes)} placeholder="Ex : 1" value={l.quantite || ""} onChange={(e) => { l.quantite = e.target.value; dcStore.notify(); }} /></td>
                    <td style={{ textAlign: "center" }}>{dcDraft.lignes.length > 1 ? <button type="button" className="btn ghost sm" onClick={() => dcSupprimerLigne(i)} title="Supprimer la ligne"><X size={14} /></button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <button type="button" className="btn ghost sm" onClick={dcAjouterLigne}><Plus size={14} /> Ajouter une ligne</button>
        </div>

        <div className="r-grid" style={{ gap: 12, marginBottom: 14 }}>
          <div>
            <div className="field-label">Date du besoin {req(err.dateBesoin)}</div>
            <input type="date" className="field-input" style={errStyle(err.dateBesoin)} value={dcDraft.dateBesoin || ""} onChange={(e) => dcInput("dateBesoin", e.target.value)} />
          </div>
          <div>
            <div className="field-label">Montant (GNF) <span style={{ fontWeight: 400, color: "var(--text-3)" }}>— optionnel, sinon renseigné par la Comptabilité</span></div>
            <input type="text" inputMode="numeric" className="field-input" placeholder="Laisser vide si inconnu" value={dcDraft.montant || ""} onChange={(e) => dcInput("montant", e.target.value)} />
          </div>
        </div>

        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Document justificatif (optionnel)</div>
          <label className="file-drop" style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 6, cursor: "pointer" }}>
            <Paperclip size={16} />
            <span>{dcDraft.uploading ? "Envoi en cours..." : (dcDraft.pieceJointe ? "Remplacer le fichier joint" : "Cliquer pour joindre un justificatif (PDF, Word, Excel, CSV, photo…) — facultatif")}</span>
            <input type="file" accept={ACCEPT_DOCUMENTS} style={{ display: "none" }} disabled={dcDraft.uploading} onChange={(e) => { const input = e.target; dcFileChange(input.files && input.files[0]).finally(() => { input.value = ""; }); }} />
          </label>
          {dcDraft.pieceJointe ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span className="attachment-chip"><PJ value={dcDraft.pieceJointe} /></span>
              <button type="button" className="btn danger sm" onClick={dcRetirerFichier} title="Retirer ce fichier (ex. mauvais fichier joint par erreur)"><X size={14} /> Retirer</button>
            </div>
          ) : null}
        </div>

        <button className="btn gold" disabled={dcDraft.submitting} onClick={dcSubmit}>{dcDraft.submitting ? "Envoi en cours..." : "Soumettre le décaissement"}</button>
      </div>
      {suiviDecaissementPanel()}
    </>
  );
}

export function suiviDecaissementPanel() {
  const list = scoped(DATA.decaissements || []).slice().sort((a: any, b: any) => (b.dateCreation || "").localeCompare(a.dateCreation || "")).slice(0, 25);
  return (
    <Panel title="Suivi des décaissements" count={`${list.length} récents`} style={{ maxWidth: 640 }}
      sub="Traçabilité des décaissements émis — référence, date d'émission et filiale d'origine.">
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Objet</th><th>Filiale</th><th>Date d'émission</th><th>Statut</th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={5}>Aucun décaissement pour l'instant.</EmptyRow> : null}
            {list.map((d: any) => (
              <tr key={d.id}>
                <td className="ref">{d.ref}</td>
                <td><div className="rowtitle">{d.objet}</div><div className="rowsub">{d.demandeur || ""}</div></td>
                <td><span className="tag tag-neutral">{d.filiale || "—"}</span></td>
                <td className="rowsub">{d.dateCreation || "—"}</td>
                <td><span className={`tag ${statutTagClass(d.statut)}`}>{statutDecaissementLabel(d.statut)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export function ViewComptable_decaissementsAConfirmer() {
  const data = useData();
  const list = scoped(data.decaissements || []).filter((d: any) => d.statut === "attente_comptable");
  return (
    <Panel title="Décaissements à confirmer" count={`${list.length} en attente`}>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Objet</th><th>Catégorie</th><th>Demandeur</th><th>Justificatif</th><th>Montant</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={7}>Aucun décaissement en attente.</EmptyRow> : null}
            {list.map((d: any) => (
              <tr key={d.id}>
                <td className="ref">{d.ref}</td>
                <td className="rowtitle">{d.objet}{d.motif ? <div className="rowsub" style={{ color: "var(--red-dark)" }}>{d.motif}</div> : null}</td>
                <td><span className="tag tag-neutral">{catLabel(d.categorie)}</span></td>
                <td className="rowsub">{d.demandeur}</td>
                <td className="rowsub">{pjCell(d.pieceJointe)}</td>
                <td className="amount">{d.montant ? fmtGNF(d.montant) : <span style={{ color: "var(--red-dark)", fontWeight: 600 }}>Non renseigné</span>}</td>
                <td>
                  {d.montant
                    ? <button className="btn gold sm" onClick={() => comptableConfirmerDecaissement(d.id)}>Confirmer</button>
                    : <button className="btn gold sm" onClick={() => openRenseignerMontantDecaissementModal(d.id)}>Renseigner le montant</button>}{" "}
                  {d.motif && (d.service || "").startsWith(DIRECTION_LABELS.achats)
                    ? <><button className="btn ghost sm" onClick={() => openDemanderJustificatifAchatsModal(d.id, "decaissement")}>Demander la facture aux Achats</button>{" "}</>
                    : null}
                  <button className="btn ghost sm" onClick={() => imprimerDecaissement(d.id)}><Printer size={14} /> Imprimer</button>{" "}
                  <button className="btn ghost sm" onClick={() => decaissementHistoriqueModal(d.id)}>Historique</button>{" "}
                  {canRequestDeletion("decaissements") ? <button className="btn danger sm" onClick={() => openSupprimerDecaissementModal(d.id)}>Demander la suppression</button> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export function ViewControle_decaissementsAVerifier() {
  const data = useData();
  const list = scoped(data.decaissements || []).filter((d: any) => d.statut === "attente_controle");
  const historique = scoped(data.decaissements || []).filter((d: any) => d.controleVerifiePar).slice().sort((a: any, b: any) => (b.controleVerifieLe || "").localeCompare(a.controleVerifieLe || ""));
  return (
    <>
      <Panel title="Décaissements à vérifier" count={`${list.length} en attente`}
        sub="Confirmés par la Comptabilité — à vérifier avant transmission au DG/DGA pour validation finale.">
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Objet</th><th>Catégorie</th><th>Demandeur</th><th>Justificatif</th><th>Montant</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={7}>Aucun décaissement en attente de vérification.</EmptyRow> : null}
              {list.map((d: any) => (
                <tr key={d.id}>
                  <td className="ref">{d.ref}</td>
                  <td className="rowtitle">{d.objet}<DelaiCI depuis={d.comptableConfirmeLe || d.dateCreation} delai="48h" /></td>
                  <td><span className="tag tag-neutral">{catLabel(d.categorie)}</span></td>
                  <td className="rowsub">{d.demandeur}</td>
                  <td className="rowsub">{pjCell(d.pieceJointe)}</td>
                  <td className="amount">{fmtGNF(d.montant)}</td>
                  <td>
                    <button className="btn gold sm" onClick={() => openModal(<ExamenDecaissementModal id={d.id} />)}>Examiner &amp; vérifier</button>{" "}
                    <button className="btn danger sm" onClick={() => controleRejeterDecaissement(d.id)}>Refuser</button>{" "}
                    <button className="btn ghost sm" onClick={() => decaissementHistoriqueModal(d.id)}>Historique</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Historique — tous les décaissements vérifiés" count={historique.length}
        sub="Tous les décaissements déjà vérifiés par le Contrôle Interne, quel que soit leur statut actuel (chez le DG, décaissé, ou retourné à la Comptabilité après refus du DG).">
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Objet</th><th>Filiale</th><th>Montant</th><th>Vérifié par</th><th>Le</th><th>Statut actuel</th><th></th></tr></thead>
            <tbody>
              {historique.length === 0 ? <EmptyRow cols={8}>Aucun historique pour l'instant.</EmptyRow> : null}
              {historique.map((d: any) => (
                <tr key={d.id}>
                  <td className="ref">{d.ref}</td>
                  <td className="rowtitle">{d.objet}</td>
                  <td><span className="tag tag-neutral">{d.filiale || "—"}</span></td>
                  <td className="amount">{fmtGNF(d.montant)}</td>
                  <td className="rowsub">{d.controleVerifiePar}</td>
                  <td className="rowsub">{d.controleVerifieLe || "—"}</td>
                  <td><span className={`tag ${statutTagClass(d.statut)}`}>{statutLabel(d.statut)}</span></td>
                  <td><button className="btn ghost sm" onClick={() => decaissementHistoriqueModal(d.id)}>Historique</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

export function ViewComptable_decaissementsAExecuter() {
  const data = useData();
  const list = scoped(data.decaissements || []).filter((d: any) => d.statut === "attente_decaissement");
  const historique = scoped(data.decaissements || []).filter((d: any) => d.statut === "decaisse").slice().reverse();
  return (
    <>
      <Panel title="Décaissements à exécuter" count={`${list.length} en attente`}
        sub="Validés par le DG/DGA — dernière étape avant décaissement effectif. Un justificatif (preuve du décaissement) est obligatoire.">
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Objet</th><th>Catégorie</th><th>Montant</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={5}>Aucun décaissement à exécuter.</EmptyRow> : null}
              {list.map((d: any) => (
                <tr key={d.id}>
                  <td className="ref">{d.ref}</td>
                  <td className="rowtitle">{d.objet}</td>
                  <td><span className="tag tag-neutral">{catLabel(d.categorie)}</span></td>
                  <td className="amount">{fmtGNF(d.montant)}</td>
                  <td>
                    <button className="btn gold sm" onClick={() => openDecaisserModal(d.id)}>Décaisser</button>{" "}
                    <button className="btn ghost sm" onClick={() => imprimerDecaissement(d.id)}><Printer size={14} /> Imprimer</button>{" "}
                    <button className="btn ghost sm" onClick={() => decaissementHistoriqueModal(d.id)}>Historique</button>{" "}
                    {canRequestDeletion("decaissements") ? <button className="btn danger sm" onClick={() => openSupprimerDecaissementModal(d.id)}>Demander la suppression</button> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Historique" count={`${historique.length} décaissé${historique.length > 1 ? "s" : ""}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Objet</th><th>Montant</th><th>Décaissé par</th><th>Date</th><th>Justificatif</th><th></th></tr></thead>
            <tbody>
              {historique.length === 0 ? <EmptyRow cols={7}>Aucun historique pour l'instant.</EmptyRow> : null}
              {historique.map((d: any) => (
                <tr key={d.id}>
                  <td className="ref">{d.ref}</td>
                  <td className="rowsub">{d.objet}</td>
                  <td className="amount">{fmtGNF(d.montant)}</td>
                  <td className="rowsub">{d.decaissePar || "—"}</td>
                  <td className="rowsub">{d.decaisseLe || "—"}</td>
                  <td className="rowsub">{pjCell(d.pieceJointe, "—")}</td>
                  <td>
                    <button className="btn ghost sm" onClick={() => imprimerDecaissement(d.id)}><Printer size={14} /> Imprimer</button>{" "}
                    <button className="btn ghost sm" onClick={() => decaissementHistoriqueModal(d.id)}>Historique</button>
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

export function ViewComptable_decaissementsSupprimes() {
  const data = useData();
  const list = scoped(data.decaissementsSupprimes || []).slice().sort((a: any, b: any) => (b.supprimeLe || "").localeCompare(a.supprimeLe || ""));
  return (
    <Panel title="Demande supprimer — décaissements" count={list.length}
      sub="Trace de tous les décaissements supprimés depuis « Décaissements à confirmer » ou « à exécuter » — qui, quand, pourquoi.">
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Objet</th><th>Catégorie</th><th>Montant</th><th>Motif</th><th>Supprimé par</th><th>Le</th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={7}>Aucun décaissement supprimé pour l'instant.</EmptyRow> : null}
            {list.map((d: any) => (
              <tr key={d.id}>
                <td className="ref">{d.ref}</td>
                <td className="rowtitle">{d.objet}</td>
                <td><span className="tag tag-neutral">{catLabel(d.categorie)}</span></td>
                <td className="amount">{fmtGNF(d.montant || 0)}</td>
                <td className="rowsub">{d.motifSuppression || "—"}</td>
                <td className="rowsub">{d.supprimePar || "—"}</td>
                <td className="rowsub">{d.supprimeLe || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export function ViewDG_decaissementsAValider() {
  const data = useData();
  const list = (data.decaissements || []).filter((d: any) => d.statut === "attente_dg" && filialeVisiblePourRole(d.filiale));
  const historique = (data.decaissements || []).filter((d: any) => d.dgValidePar && filialeVisiblePourRole(d.filiale)).slice().sort((a: any, b: any) => (b.dgValideLe || "").localeCompare(a.dgValideLe || ""));
  return (
    <>
      <Panel title="Décaissements à valider" count={`${list.length} en attente`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Objet</th><th>Catégorie</th><th>Filiale</th><th>Justificatif</th><th>Montant</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={7}>Aucun décaissement en attente de validation.</EmptyRow> : null}
              {list.map((d: any) => (
                <tr key={d.id}>
                  <td className="ref">{d.ref}</td>
                  <td className="rowtitle">{d.objet}</td>
                  <td><span className="tag tag-neutral">{catLabel(d.categorie)}</span></td>
                  <td className="rowsub">{d.filiale}</td>
                  <td className="rowsub">{pjCell(d.pieceJointe)}</td>
                  <td className="amount">{fmtGNF(d.montant)}</td>
                  <td>
                    <button className="btn gold sm validate-action" onClick={() => dgValiderDecaissement(d.id)}>Valider</button>{" "}
                    <button className="btn danger sm" onClick={() => dgRejeterDecaissement(d.id)}>Refuser</button>{" "}
                    <button className="btn ghost sm" onClick={() => decaissementHistoriqueModal(d.id)}>Historique</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Historique — tous les décaissements validés" count={historique.length}
        sub="Tous les décaissements déjà validés par le DG/DGA, quel que soit leur statut actuel (en cours d'exécution, décaissé, ou revenu à la Comptabilité après un refus ultérieur).">
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Objet</th><th>Filiale</th><th>Montant</th><th>Validé par</th><th>Le</th><th>Statut actuel</th><th></th></tr></thead>
            <tbody>
              {historique.length === 0 ? <EmptyRow cols={8}>Aucun historique pour l'instant.</EmptyRow> : null}
              {historique.map((d: any) => (
                <tr key={d.id}>
                  <td className="ref">{d.ref}</td>
                  <td className="rowtitle">{d.objet}</td>
                  <td><span className="tag tag-neutral">{d.filiale || "—"}</span></td>
                  <td className="amount">{fmtGNF(d.montant)}</td>
                  <td className="rowsub">{d.dgValidePar}</td>
                  <td className="rowsub">{d.dgValideLe || "—"}</td>
                  <td><span className={`tag ${statutTagClass(d.statut)}`}>{statutLabel(d.statut)}</span></td>
                  <td><button className="btn ghost sm" onClick={() => decaissementHistoriqueModal(d.id)}>Historique</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}
