/* Référentiel permanent des documents administratifs (cautions, quitus, bilans…). */
import { useState } from "react";
import { Plus } from "lucide-react";
import { DATA, commit, useData } from "@/store/data";
import { currentPerson } from "@/store/session";
import { dbInsert } from "@/lib/db";
import { closeModal, confirmerSuppression, Modal, toast } from "@/lib/ui";
import { uid } from "@/lib/format";
import { EmptyRow, FileDrop, Panel, TableWrap } from "@/components/kit";
import { PJ } from "@/lib/documents";
import { DOCUMENT_TYPES_ADMIN, docAdminStatut, findDocAdmin } from "./helpers";
import { ModalLabel, StatutTag, showModal, supprimerDeCollection } from "./internal";

export function ViewProjetsMarches_documentsAdmin() {
  useData();
  const list = (DATA.documentsAdministratifs || []).slice().sort((a: any, b: any) => new Date(b.dateAjout).getTime() - new Date(a.dateAjout).getTime());
  const expirantBientot = list.filter((d: any) => {
    const s = docAdminStatut(d);
    return s.l.includes("Expire") || s.l === "Expiré";
  });
  const n = expirantBientot.length;
  return (
    <Panel
      title="Gestion des documents administratifs"
      actions={<button className="btn gold sm" onClick={() => openDocAdminModal()}><Plus size={14} /> Nouveau document</button>}
    >
      <div className="rowsub" style={{ marginBottom: 12 }}>
        Référentiel permanent des pièces administratives de l'entreprise (caution, attestations, bilans, catalogues, quitus...) — utilisé automatiquement dans la préparation des dossiers d'appel d'offre.
      </div>
      {n > 0 ? (
        <div className="row wrap" style={{ gap: 8, color: "var(--red-dark)", marginBottom: 12, alignItems: "center" }}>
          <span className="rowsub" style={{ color: "var(--red-dark)" }}>
            ⚠ {n} document{n > 1 ? "s" : ""} expiré{n > 1 ? "s" : ""} ou à renouveler bientôt : {expirantBientot.map((d: any) => d.nom).join(", ")}
          </span>
          <button type="button" className="btn gold sm" onClick={() => openDocAdminModal(expirantBientot[0].type)}>
            Renouveler le 1er ({expirantBientot[0].type})
          </button>
        </div>
      ) : null}
      <TableWrap>
        <table>
          <thead><tr><th>Type</th><th>Nom du document</th><th>Émis le</th><th>Expire le</th><th>Statut</th><th></th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={7}>Aucun document enregistré.</EmptyRow> : null}
            {list.map((d: any) => {
              const st = docAdminStatut(d);
              return (
                <tr key={d.id}>
                  <td><span className="tag tag-neutral">{d.type}</span></td>
                  <td>
                    <div className="rowtitle">{d.nom}</div>
                    <div className="rowsub"><PJ value={d.fichier} /></div>
                  </td>
                  <td className="rowsub">{d.dateEmission || "—"}</td>
                  <td className="rowsub">{d.dateExpiration || "—"}</td>
                  <td><StatutTag x={st} /></td>
                  <td><button className="btn ghost sm" onClick={() => openDocAdminModal(d.type)}>Renouveler</button></td>
                  <td><button className="btn danger sm" onClick={() => supprimerDocAdmin(d.id)}>Supprimer</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export function supprimerDocAdmin(id: any) {
  const d = findDocAdmin(id);
  if (!d) return;
  confirmerSuppression(`Supprimer « ${d.nom} » ?`, "", () => {
    supprimerDeCollection("documentsAdministratifs", id, { label: d.nom, dbTable: "documents_administratifs", dbRefField: "id", dbRefCol: "id" });
  });
}

function DocAdminModal({ prefillType }: { prefillType?: string }) {
  const [type, setType] = useState(prefillType || DOCUMENT_TYPES_ADMIN[0]);
  const [nom, setNom] = useState("");
  const [dateEmission, setDateEmission] = useState("");
  const [dateExpiration, setDateExpiration] = useState("");
  const [fichier, setFichier] = useState("");
  return (
    <Modal
      title={prefillType ? `Renouveler — ${prefillType}` : "Nouveau document administratif"}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <button className="btn gold" onClick={() => docAdminSubmit({ type, nom, dateEmission, dateExpiration, fichier })}>Enregistrer</button>
        </>
      }
    >
      <ModalLabel>Type de document</ModalLabel>
      <select
        className="field-input"
        value={type}
        disabled={!!prefillType}
        onChange={(e) => setType(e.target.value)}
        style={{ marginBottom: 14 }}
      >
        {DOCUMENT_TYPES_ADMIN.map((t) => <option key={t} value={t}>{t}</option>)}
      </select>
      <ModalLabel>Nom / précision du document</ModalLabel>
      <input type="text" className="field-input" placeholder="Ex : Quitus Fiscal 2026" value={nom} onChange={(e) => setNom(e.target.value)} />
      <ModalLabel>Date d'émission</ModalLabel>
      <input type="text" className="field-input" placeholder="Ex : 10 janvier 2026" value={dateEmission} onChange={(e) => setDateEmission(e.target.value)} />
      <ModalLabel>Date d'expiration (laisser vide si permanent)</ModalLabel>
      <input type="text" className="field-input" placeholder="Ex : 31 décembre 2026" value={dateExpiration} onChange={(e) => setDateExpiration(e.target.value)} />
      <ModalLabel>Copie du document</ModalLabel>
      <FileDrop folder="documents-administratifs" value={fichier} onChange={(stored) => setFichier(stored)} label="Cliquer pour charger le document" />
    </Modal>
  );
}
export function openDocAdminModal(prefillType?: string) {
  showModal(<DocAdminModal prefillType={prefillType} />);
}

export function docAdminSubmit(v: { type: string; nom: string; dateEmission: string; dateExpiration: string; fichier: string }) {
  const type = v.type;
  const nom = String(v.nom || "").trim();
  const dateEmission = String(v.dateEmission || "").trim();
  const dateExpiration = String(v.dateExpiration || "").trim();
  const fichier = v.fichier;
  if (!nom || !dateEmission || !fichier) { toast("Merci de compléter le nom, la date d'émission et de charger le document."); return; }
  const newD: any = {
    id: uid("doca"), type, nom, fichier, dateEmission, dateExpiration: dateExpiration || null,
    creePar: currentPerson(), dateAjout: DATA.today,
  };
  DATA.documentsAdministratifs = DATA.documentsAdministratifs || [];
  DATA.documentsAdministratifs.push(newD);
  closeModal();
  toast(`${nom} enregistré dans le référentiel documentaire.`);
  commit();
  dbInsert("documents_administratifs", {
    type, nom, fichier, date_emission: dateEmission, date_expiration: newD.dateExpiration,
    cree_par: newD.creePar, date_ajout: newD.dateAjout,
  }).then((inserted) => {
    if (inserted) { newD.id = inserted.id; commit(); }
    else {
      DATA.documentsAdministratifs = (DATA.documentsAdministratifs || []).filter((x: any) => x !== newD);
      toast(`Échec de l'enregistrement de ${nom} — réessaie de l'ajouter.`);
      commit();
    }
  });
}
