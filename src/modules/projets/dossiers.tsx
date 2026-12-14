/* Préparation des dossiers d'appel d'offre — sommaire, pièces, dossier imprimable. */
import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { DATA, commit, useData } from "@/store/data";
import { currentPerson } from "@/store/session";
import { dbInsert, dbUpdate, nextRefFrais } from "@/lib/db";
import { closeModal, confirmerSuppression, Modal, openErrorBanner, toast } from "@/lib/ui";
import { parsePJ, printHtml, PJ, uploadAttachment, ACCEPT_DOCUMENTS } from "@/lib/documents";
import { escapeHtml, uid } from "@/lib/format";
import { AsyncButton, EmptyRow, Panel, TableWrap } from "@/components/kit";
import {
  SOMMAIRE_TEMPLATE_DEFAULT, docAdminLePlusRecent, dossierAOAvancement, findDocAdmin, findDossierAO, matchDocAdminType,
} from "./helpers";
import { ModalLabel, ModeReglementCheckboxes, ProgressBar, showModal, supprimerDeCollection } from "./internal";

/* ---------------------------------------------------------------------- */
/* Liste                                                                    */
/* ---------------------------------------------------------------------- */
export function ViewProjetsMarches_dossiersAO() {
  useData();
  const [incomplets, setIncomplets] = useState(true);
  let list = (DATA.dossiersAO || []).slice().reverse();
  list = list.slice().sort((a: any, b: any) => dossierAOAvancement(a) - dossierAOAvancement(b));
  if (incomplets) list = list.filter((d: any) => dossierAOAvancement(d) < 100);
  return (
    <Panel
      title="Préparation des appels d'offre"
      actions={<button className="btn gold sm" onClick={() => openNouveauDossierAOModal()}><Plus size={14} /> Nouveau dossier</button>}
    >
      <div className="rowsub" style={{ marginBottom: 12 }}>
        Préparez l'offre technique, financière et administrative d'un appel d'offre, pièce par pièce, puis générez le dossier complet prêt pour signature.
      </div>
      <div className="row wrap" style={{ gap: 8, marginBottom: 10 }}>
        <button type="button" className={`btn sm ${incomplets ? "gold" : "ghost"}`} onClick={() => setIncomplets(true)}>Incomplets d'abord</button>
        <button type="button" className={`btn sm ${!incomplets ? "gold" : "ghost"}`} onClick={() => setIncomplets(false)}>Tous</button>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Date</th><th>Intitulé</th><th>Autorité contractante</th><th>Avancement</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={6}>Aucun dossier en préparation.</EmptyRow> : null}
            {list.map((d: any) => {
              const avg = dossierAOAvancement(d);
              return (
                <tr key={d.id || d.ref} style={avg < 100 ? { background: avg < 50 ? "var(--red-bg)" : "var(--gold-light)" } : undefined}>
                  <td className="ref">{d.ref}</td>
                  <td className="rowsub">{d.dateCreation || "—"}</td>
                  <td className="rowtitle">{d.intitule}</td>
                  <td className="rowsub">{d.autoriteContractante}</td>
                  <td><ProgressBar pct={avg} /><div className="rowsub">{avg}%</div></td>
                  <td>
                    <button className="btn gold sm" onClick={() => openDossierAOModal(d.id)}>Ouvrir</button>{" "}
                    {avg >= 80 ? <button className="btn ghost sm" onClick={() => genererDossierAO(d.id)}>Générer</button> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

/* ---------------------------------------------------------------------- */
/* Nouveau dossier                                                          */
/* ---------------------------------------------------------------------- */
function NouveauDossierAOModal() {
  const [intitule, setIntitule] = useState("");
  const [autoriteContractante, setAutorite] = useState("");
  const [modeReglement, setModeReglement] = useState<string[]>([]);
  return (
    <Modal
      title="Nouveau dossier d'appel d'offre"
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <AsyncButton onClick={() => dossierAOSubmit({ intitule, autoriteContractante, modeReglement })}>Créer le dossier</AsyncButton>
        </>
      }
    >
      <ModalLabel>Intitulé de l'appel d'offre</ModalLabel>
      <input type="text" className="field-input" placeholder="Ex : Fourniture de mobilier de bureau" value={intitule} onChange={(e) => setIntitule(e.target.value)} />
      <ModalLabel>Autorité contractante</ModalLabel>
      <input type="text" className="field-input" placeholder="Ex : Ministère de la Santé" value={autoriteContractante} onChange={(e) => setAutorite(e.target.value)} />
      <div style={{ marginTop: 12, marginBottom: 4 }}>
        <ModalLabel>Mode de règlement</ModalLabel>
        <ModeReglementCheckboxes value={modeReglement} onChange={setModeReglement} />
      </div>
      <div className="rowsub" style={{ marginTop: 6 }}>
        Le sommaire standard (Offre Financière, Documents Administratifs, Offre Technique) sera pré-rempli — vous pourrez ajouter ou retirer des pièces selon les exigences spécifiques de cet appel d'offre.
      </div>
    </Modal>
  );
}
export function openNouveauDossierAOModal() {
  showModal(<NouveauDossierAOModal />);
}

export async function dossierAOSubmit(v: { intitule: string; autoriteContractante: string; modeReglement: string[] }) {
  const intitule = String(v.intitule || "").trim();
  const autoriteContractante = String(v.autoriteContractante || "").trim();
  if (!intitule || !autoriteContractante) { toast("Merci de compléter l'intitulé et l'autorité contractante."); return; }
  const sections = Object.entries(SOMMAIRE_TEMPLATE_DEFAULT).map(([nom, pieces]) => ({
    nom, pieces: pieces.map((pnom) => ({ id: uid("piece"), nom: pnom, fichier: null, documentAdminId: null })),
  }));
  const ref = await nextRefFrais("dossiers_ao", "DOS-AO-2026-", DATA.dossiersAO);
  const newD: any = {
    id: uid("dosao"), ref, intitule, autoriteContractante,
    modeReglement: v.modeReglement || [], activiteConcernee: null, sections,
    creePar: currentPerson(), dateCreation: DATA.today,
  };
  DATA.dossiersAO = DATA.dossiersAO || [];
  DATA.dossiersAO.push(newD);
  closeModal();
  toast(`${ref} créé — sommaire standard pré-rempli.`);
  commit();
  dbInsert("dossiers_ao", {
    ref, intitule, autorite_contractante: autoriteContractante, mode_reglement: newD.modeReglement,
    activite_concernee: null, sections, cree_par: newD.creePar, date_creation: newD.dateCreation,
  }).then((inserted) => {
    if (inserted) { newD.id = inserted.id; commit(); }
    else {
      DATA.dossiersAO = (DATA.dossiersAO || []).filter((x: any) => x !== newD);
      toast(`Échec de l'enregistrement de ${ref} — réessaie de créer le dossier.`);
      commit();
    }
  });
}

export function supprimerDossierAO(id: any) {
  const dos = findDossierAO(id);
  if (!dos) return;
  confirmerSuppression(`Supprimer le dossier « ${dos.ref} — ${dos.intitule} » ?`, "", () => {
    closeModal();
    supprimerDeCollection("dossiersAO", id, { label: `Dossier ${dos.ref}`, dbTable: "dossiers_ao", dbRefField: "ref", dbRefCol: "ref" });
  });
}

/* ---------------------------------------------------------------------- */
/* Détail — pièces par section                                              */
/* ---------------------------------------------------------------------- */
function PieceUploadButton({ label, onUploaded }: { label: string; onUploaded: (stored: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button className="btn ghost sm" disabled={busy} onClick={() => inputRef.current?.click()}>
        {busy ? "Envoi…" : label}
      </button>
      <input
        ref={inputRef} type="file" accept={ACCEPT_DOCUMENTS} style={{ display: "none" }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          setBusy(true);
          try {
            const stored = await uploadAttachment(f, "dossiers-ao");
            if (stored) onUploaded(stored);
          } finally {
            setBusy(false);
            if (inputRef.current) inputRef.current.value = "";
          }
        }}
      />
    </>
  );
}

function DossierAOModal({ idOrRef }: { idOrRef: any }) {
  useData();
  const dos = findDossierAO(idOrRef);
  if (!dos) return <Modal title="Dossier introuvable" />;
  const avg = dossierAOAvancement(dos);
  const sections: any[] = dos.sections || [];
  return (
    <Modal
      title={`${dos.ref} — ${dos.intitule}`}
      sub={`${dos.autoriteContractante} · Avancement : ${avg}%`}
      width={720}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Fermer</button>
          <button className="btn ghost" onClick={() => openDossierAOEditModal(dos.id)}>Modifier</button>
          <button className="btn danger" onClick={() => supprimerDossierAO(dos.id)}>Supprimer</button>
          <button className="btn gold" onClick={() => genererDossierAO(dos.id)}>Générer le dossier (sommaire + pièces jointes)</button>
        </>
      }
    >
      <div style={{ maxHeight: "64vh", overflowY: "auto" }}>
        {sections.map((sec, si) => (
          <div key={sec.nom || si} style={{ marginTop: 16 }}>
            <div className="rowsub" style={{ fontWeight: 700, textTransform: "uppercase", fontSize: 11, letterSpacing: ".03em", marginBottom: 8 }}>{sec.nom}</div>
            {(sec.pieces || []).map((piece: any, pi: number) => {
              const suggestion = sec.nom === "Documents Administratifs" ? docAdminLePlusRecent(matchDocAdminType(piece.nom)) : null;
              return (
                <div key={piece.id || `${si}-${pi}`} style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 0", borderBottom: "1px solid var(--gray-100)" }}>
                  <span style={{ width: 16 }}>{piece.fichier ? "✅" : "⬜"}</span>
                  <span style={{ flex: 1, fontSize: 12.5 }}>{piece.nom}</span>
                  {piece.fichier ? (
                    <>
                      <span className="rowsub"><PJ value={piece.fichier} /></span>
                      <button className="btn ghost sm" onClick={() => dossierPieceRetirer(dos.id, si, pi)}>Retirer</button>
                    </>
                  ) : suggestion ? (
                    <>
                      <button className="btn gold sm" onClick={() => dossierPieceLierRepository(dos.id, si, pi, suggestion.id)}>Lier « {suggestion.nom} »</button>
                      <PieceUploadButton label="Autre fichier" onUploaded={(stored) => dossierPieceFileApply(dos.id, si, pi, stored)} />
                    </>
                  ) : (
                    <PieceUploadButton label="Charger" onUploaded={(stored) => dossierPieceFileApply(dos.id, si, pi, stored)} />
                  )}
                </div>
              );
            })}
            <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => openAjouterPieceModal(dos.id, si)}>+ Ajouter une pièce à cette section</button>
          </div>
        ))}
      </div>
    </Modal>
  );
}
export function openDossierAOModal(idOrRef: any) {
  if (!findDossierAO(idOrRef)) return;
  showModal(<DossierAOModal idOrRef={idOrRef} />);
}

function DossierAOEditModal({ idOrRef }: { idOrRef: any }) {
  const dos = findDossierAO(idOrRef);
  const [v, setV] = useState<any>(() => ({ intitule: dos.intitule || "", autoriteContractante: dos.autoriteContractante || "" }));
  const set = (k: string) => (e: any) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal
      title={`Modifier — ${dos.ref}`}
      footer={
        <>
          <button className="btn ghost" onClick={() => openDossierAOModal(dos.id)}>Annuler</button>
          <button className="btn gold" onClick={() => dossierAOEditSubmit(idOrRef, v)}>Enregistrer</button>
        </>
      }
    >
      <ModalLabel>Intitulé</ModalLabel>
      <input type="text" className="field-input" value={v.intitule} onChange={set("intitule")} />
      <ModalLabel>Autorité contractante</ModalLabel>
      <input type="text" className="field-input" value={v.autoriteContractante} onChange={set("autoriteContractante")} />
    </Modal>
  );
}
export function openDossierAOEditModal(idOrRef: any) {
  if (!findDossierAO(idOrRef)) return;
  showModal(<DossierAOEditModal idOrRef={idOrRef} />);
}

export function dossierAOEditSubmit(idOrRef: any, v: any) {
  const dos = findDossierAO(idOrRef);
  if (!dos) return;
  const prev = { intitule: dos.intitule, autoriteContractante: dos.autoriteContractante };
  dos.intitule = String(v.intitule || "").trim();
  dos.autoriteContractante = String(v.autoriteContractante || "").trim();
  toast(`${dos.ref} — enregistrement en cours...`);
  dbUpdate("dossiers_ao", dos.ref, { intitule: dos.intitule, autorite_contractante: dos.autoriteContractante }).then((success) => {
    if (!success) { Object.assign(dos, prev); openErrorBanner(`Échec de l'enregistrement de ${dos.ref} — rien n'a été transmis à la base.`); commit(); return; }
    toast(`${dos.ref} mis à jour et confirmé en base.`);
    commit();
    openDossierAOModal(idOrRef);
  });
}

function persistSections(dos: any, prevPiece: { fichier: any; documentAdminId: any }, si: number, pi: number, failMsg: string) {
  commit();
  dbUpdate("dossiers_ao", dos.ref, { sections: dos.sections }).then((ok) => {
    if (!ok) {
      Object.assign(dos.sections[si].pieces[pi], prevPiece);
      toast(failMsg);
      commit();
    }
  });
}

export function dossierPieceLierRepository(dosId: any, si: number, pi: number, docAdminId: any) {
  const dos = findDossierAO(dosId);
  const doc = findDocAdmin(docAdminId);
  if (!dos?.sections?.[si]?.pieces?.[pi] || !doc) return;
  const piece = dos.sections[si].pieces[pi];
  const prev = { fichier: piece.fichier, documentAdminId: piece.documentAdminId };
  piece.fichier = doc.fichier;
  piece.documentAdminId = docAdminId;
  toast(`« ${piece.nom} » liée au référentiel (${doc.nom}).`);
  persistSections(dos, prev, si, pi, `Échec — la liaison de la pièce n'a pas été enregistrée sur ${dos.ref}, réessaie.`);
}

export function dossierPieceFileApply(dosId: any, si: number, pi: number, fichier: string) {
  const dos = findDossierAO(dosId);
  if (!dos?.sections?.[si]?.pieces?.[pi] || !fichier) return;
  const piece = dos.sections[si].pieces[pi];
  const prev = { fichier: piece.fichier, documentAdminId: piece.documentAdminId };
  piece.fichier = fichier;
  piece.documentAdminId = null;
  toast(`« ${piece.nom} » chargée.`);
  persistSections(dos, prev, si, pi, `Échec — la pièce n'a pas pu être enregistrée sur ${dos.ref}, réessaie.`);
}

export function dossierPieceRetirer(dosId: any, si: number, pi: number) {
  const dos = findDossierAO(dosId);
  if (!dos?.sections?.[si]?.pieces?.[pi]) return;
  const piece = dos.sections[si].pieces[pi];
  const prev = { fichier: piece.fichier, documentAdminId: piece.documentAdminId };
  piece.fichier = null;
  piece.documentAdminId = null;
  persistSections(dos, prev, si, pi, `Échec — le retrait de la pièce n'a pas été enregistré sur ${dos.ref}, réessaie.`);
}

function AjouterPieceModal({ dosId, si }: { dosId: any; si: number }) {
  const [nom, setNom] = useState("");
  return (
    <Modal
      title="Ajouter une pièce"
      footer={
        <>
          <button className="btn ghost" onClick={() => openDossierAOModal(dosId)}>Annuler</button>
          <button className="btn gold" onClick={() => ajouterPieceSubmit(dosId, si, nom)}>Ajouter</button>
        </>
      }
    >
      <ModalLabel>Nom de la pièce</ModalLabel>
      <input type="text" className="field-input" placeholder="Ex : Formulaire technique spécifique" value={nom} onChange={(e) => setNom(e.target.value)} />
    </Modal>
  );
}
export function openAjouterPieceModal(dosId: any, si: number) {
  showModal(<AjouterPieceModal dosId={dosId} si={si} />);
}

export function ajouterPieceSubmit(dosId: any, si: number, nomSaisi: string) {
  const nom = String(nomSaisi || "").trim();
  if (!nom) { toast("Merci de saisir un nom."); return; }
  const dos = findDossierAO(dosId);
  if (!dos?.sections?.[si]) return;
  const piece = { id: uid("piece"), nom, fichier: null, documentAdminId: null };
  dos.sections[si].pieces.push(piece);
  toast(`« ${nom} » ajoutée à la section ${dos.sections[si].nom}.`);
  commit();
  openDossierAOModal(dosId);
  dbUpdate("dossiers_ao", dos.ref, { sections: dos.sections }).then((ok) => {
    if (!ok) {
      dos.sections[si].pieces = dos.sections[si].pieces.filter((x: any) => x !== piece);
      toast(`Échec — la pièce « ${nom} » n'a pas pu être ajoutée, réessaie.`);
      commit();
    }
  });
}

export function genererDossierAO(dosId: any) {
  const dos = findDossierAO(dosId);
  if (!dos) return;
  const sections: any[] = dos.sections || [];
  const totalPieces = sections.reduce((s, sec) => s + (sec.pieces || []).length, 0);
  const pieceManquantes = sections.reduce((s, sec) => s + (sec.pieces || []).filter((p: any) => !p.fichier).length, 0);
  const e = escapeHtml;
  const labelFichier = (raw: any) => e(parsePJ(raw)?.name || String(raw || ""));
  printHtml(`
    <html><head><title>${e(dos.ref)} — ${e(dos.intitule)}</title>
    <style>
      body{font-family:'Times New Roman',serif;padding:60px;color:#111;}
      h1{text-align:center;font-size:20px;text-transform:uppercase;margin-bottom:6px;}
      .sub{text-align:center;color:#555;margin-bottom:40px;}
      h2{font-size:15px;text-transform:uppercase;border-bottom:2px solid #111;padding-bottom:6px;margin-top:36px;}
      table{width:100%;border-collapse:collapse;margin-top:10px;}
      td{padding:8px 4px;border-bottom:1px solid #ddd;font-size:13px;}
      .ok{color:#0a7a2f;font-weight:bold;}
      .missing{color:#b00020;font-weight:bold;}
      .footer{margin-top:60px;display:flex;justify-content:space-between;font-size:13px;}
      @media print{ body{padding:20px;} }
    </style></head>
    <body>
      <h1>Dossier d'Appel d'Offre</h1>
      <div class="sub">${e(dos.ref)} — préparé le ${e(dos.dateCreation)} par ${e(dos.creePar)}</div>
      <table style="margin-bottom:30px;">
        <tr><td><b>Intitulé</b></td><td>${e(dos.intitule)}</td></tr>
        <tr><td><b>Autorité contractante</b></td><td>${e(dos.autoriteContractante)}</td></tr>
        <tr><td><b>Pièces jointes</b></td><td>${totalPieces - pieceManquantes} / ${totalPieces}${pieceManquantes > 0 ? ` — <span class="missing">${pieceManquantes} pièce(s) manquante(s)</span>` : ` — <span class="ok">dossier complet</span>`}</td></tr>
      </table>
      <h2 style="border:none;margin-top:0;">Sommaire</h2>
      ${sections.map((sec, si) => `
        <h2>${si + 1}. ${e(sec.nom)}</h2>
        <table>
          ${(sec.pieces || []).map((p: any) => `<tr><td>${e(p.nom)}</td><td style="text-align:right;">${p.fichier ? `<span class="ok">✓ Joint — ${labelFichier(p.fichier)}</span>` : `<span class="missing">✗ Manquant</span>`}</td></tr>`).join("")}
        </table>`).join("")}
      <div class="footer">
        <div>Fait à Conakry, le ${e(DATA.today)}</div>
        <div>Signature autorisée : ____________________</div>
      </div>
    </body></html>`);
  toast(`Sommaire du dossier ${dos.ref} généré — ${pieceManquantes > 0 ? `${pieceManquantes} pièce(s) encore manquante(s)` : "dossier complet, prêt à imprimer"}.`);
}
