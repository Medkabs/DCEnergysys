/* Contrats de la Direction des Projets & Marchés — liste, édition, rentabilité. */
import { useState } from "react";
import { Plus } from "lucide-react";
import { DATA, commit, scoped, useData } from "@/store/data";
import { dbUpdate } from "@/lib/db";
import { closeModal, Modal, openErrorBanner, toast } from "@/lib/ui";
import { fmtGNF, parseMontant } from "@/lib/format";
import { EmptyRow, MoneyInput, Panel, TableWrap } from "@/components/kit";
import { contratStatutBadge } from "@/modules/commercial/contrats";
import { findContrat, margeContrat } from "./helpers";
import { ModalLabel, ModeReglementCheckboxes, showModal } from "./internal";

const pl = (n: number, s = "s") => (n > 1 ? s : "");

export function ViewProjetsMarches_contrats() {
  useData();
  const list = scoped(DATA.contrats || []);
  return (
    <Panel title="Gestion des contrats" count={`${list.length} contrat${pl(list.length)}`}>
      <div className="rowsub" style={{ marginBottom: 12 }}>
        Tous les contrats enregistrés apparaissent ici — ceux créés automatiquement à partir d'un marché, ainsi que ceux saisis directement (Commercial, Achats...).
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Date</th><th>N° référence contrat</th><th>Objet</th><th>Attribué à</th><th>Activité</th><th>Mode de règlement</th><th>Montant</th><th>Marché lié</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={11}>Aucun contrat enregistré pour le moment.</EmptyRow> : null}
            {list.map((c: any) => (
              <tr key={c.id || c.ref}>
                <td className="ref">{c.ref}</td>
                <td className="rowsub">{c.dateCreation || "—"}</td>
                <td>{c.numeroReferenceContrat || "—"}</td>
                <td className="rowtitle">{c.objet}</td>
                <td>{c.client}</td>
                <td className="rowsub">{c.activiteConcernee || "—"}</td>
                <td className="rowsub">{c.modeReglement && c.modeReglement.length ? c.modeReglement.join(", ") : "—"}</td>
                <td className="amount">{c.montant != null ? fmtGNF(c.montant) : "—"}</td>
                <td className="rowsub">{c.marcheRef || "—"}</td>
                <td>{contratStatutBadge(c.statut)}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button className="btn ghost sm" onClick={() => openContratEditModal(c.id)}>Modifier</button>{" "}
                  <button className="btn ghost sm" onClick={() => openContratRentabiliteModal(c.id)}>Rentabilité</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

function ContratEditModal({ idOrRef }: { idOrRef: any }) {
  const c = findContrat(idOrRef);
  const [v, setV] = useState<any>(() => ({
    numeroReferenceContrat: c.numeroReferenceContrat || "",
    objet: c.objet || "",
    montant: String(c.montant || 0),
    modeReglement: [...(c.modeReglement || [])],
  }));
  const set = (k: string) => (e: any) => setV({ ...v, [k]: e.target.value });
  return (
    <Modal
      title={`Modifier — ${c.ref}`}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <button className="btn gold" onClick={() => contratEditSubmit(idOrRef, v)}>Enregistrer</button>
        </>
      }
    >
      <ModalLabel>N° de référence du contrat</ModalLabel>
      <input type="text" className="field-input" value={v.numeroReferenceContrat} onChange={set("numeroReferenceContrat")} />
      <ModalLabel>Objet</ModalLabel>
      <input type="text" className="field-input" value={v.objet} onChange={set("objet")} />
      <ModalLabel>Montant (GNF)</ModalLabel>
      <MoneyInput className="field-input" value={v.montant} onValueChange={(montant) => setV({ ...v, montant })} />
      <div style={{ marginTop: 12 }}>
        <ModalLabel>Mode de règlement</ModalLabel>
        <ModeReglementCheckboxes value={v.modeReglement} onChange={(modes) => setV({ ...v, modeReglement: modes })} />
      </div>
    </Modal>
  );
}
export function openContratEditModal(idOrRef: any) {
  if (!findContrat(idOrRef)) return;
  showModal(<ContratEditModal idOrRef={idOrRef} />);
}

export function contratEditSubmit(idOrRef: any, v: any) {
  const c = findContrat(idOrRef);
  if (!c) return;
  const prev = {
    numeroReferenceContrat: c.numeroReferenceContrat, objet: c.objet, montant: c.montant,
    modeReglement: c.modeReglement, activiteConcernee: c.activiteConcernee, statut: c.statut, controleMotif: c.controleMotif,
  };
  c.numeroReferenceContrat = String(v.numeroReferenceContrat || "").trim() || null;
  c.objet = String(v.objet || "").trim();
  c.montant = parseMontant(v.montant);
  c.modeReglement = v.modeReglement || [];
  const patch: any = {
    numero_reference_contrat: c.numeroReferenceContrat, objet: c.objet, montant: c.montant,
    mode_reglement: c.modeReglement, activite_concernee: c.activiteConcernee,
  };
  if (c.statut === "rejete") {
    c.statut = "attente_controle";
    c.controleMotif = null;
    patch.statut = c.statut;
    patch.controle_motif = null;
  }
  toast(`${c.ref} — enregistrement en cours...`);
  dbUpdate("contrats", c.ref, patch).then((success) => {
    if (!success) { Object.assign(c, prev); openErrorBanner(`Échec de l'enregistrement de ${c.ref} — rien n'a été transmis à la base.`); commit(); return; }
    toast(`${c.ref} mis à jour${patch.statut ? " — transmis au Contrôle Interne pour nouvelle vérification" : ""}.`);
    closeModal();
    commit();
  });
}

export function ViewProjetsMarches_rentabilite() {
  useData();
  const list = scoped(DATA.contrats || []);
  return (
    <Panel title="Suivi de la rentabilité des appels d'offre" count={`${list.length} contrat${pl(list.length)}`}>
      <div className="rowsub" style={{ marginBottom: 12 }}>
        Tous les contrats enregistrés apparaissent ici. Renseigne pour chacun les postes de charges et de produits — la marge se calcule automatiquement.
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Objet</th><th>Produits</th><th>Charges</th><th>Marge</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={6}>Aucun contrat enregistré pour le moment.</EmptyRow> : null}
            {list.map((c: any) => {
              const m = margeContrat(c);
              return (
                <tr key={c.id || c.ref}>
                  <td className="ref">{c.ref}</td>
                  <td className="rowtitle">{c.objet}</td>
                  <td className="amount" style={{ color: "var(--green-dark)" }}>{fmtGNF(m.produits)}</td>
                  <td className="amount" style={{ color: "var(--red-dark)" }}>{fmtGNF(m.charges)}</td>
                  <td className="amount" style={{ fontWeight: 700, color: m.marge >= 0 ? "var(--green-dark)" : "var(--red-dark)" }}>{fmtGNF(m.marge)}</td>
                  <td><button className="btn gold sm" onClick={() => openContratRentabiliteModal(c.id)}>Détails / Modifier</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

function ContratRentabiliteModal({ idOrRef }: { idOrRef: any }) {
  useData();
  const [type, setType] = useState("produit");
  const [description, setDescription] = useState("");
  const [montant, setMontant] = useState("");
  const c = findContrat(idOrRef);
  if (!c) return <Modal title="Contrat introuvable" />;
  const lignes: any[] = c.lignesRentabilite || [];
  const m = margeContrat(c);
  const ajouter = () => {
    if (rentabAjouterLigne(c.id, type, description, montant)) {
      setDescription("");
      setMontant("");
    }
  };
  return (
    <Modal
      title={`Rentabilité — ${c.ref}`}
      sub={`${c.objet} · ${c.client}`}
      width={640}
      footer={<button className="btn ghost" onClick={closeModal}>Fermer</button>}
    >
      <TableWrap>
        <table>
          <thead><tr><th>Type</th><th>Description</th><th>Montant</th><th></th></tr></thead>
          <tbody>
            {lignes.length === 0 ? <EmptyRow cols={4}>Aucun poste renseigné.</EmptyRow> : null}
            {lignes.map((l, i) => (
              <tr key={i}>
                <td><span className="tag" style={{ color: l.type === "produit" ? "var(--green-dark)" : "var(--red-dark)", background: "var(--gray-50)" }}>{l.type === "produit" ? "Produit" : "Charge"}</span></td>
                <td>{l.description}</td>
                <td className="amount">{fmtGNF(l.montant)}</td>
                <td><button className="btn danger sm" onClick={() => rentabSupprimerLigne(c.id, i)}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <div className="stat-row" style={{ marginTop: 8 }}><span>Total produits</span><span className="v" style={{ color: "var(--green-dark)" }}>{fmtGNF(m.produits)}</span></div>
      <div className="stat-row"><span>Total charges</span><span className="v" style={{ color: "var(--red-dark)" }}>{fmtGNF(m.charges)}</span></div>
      <div className="stat-row"><span>Marge dégagée</span><span className="v" style={{ fontWeight: 700, color: m.marge >= 0 ? "var(--green-dark)" : "var(--red-dark)" }}>{fmtGNF(m.marge)}</span></div>
      <div style={{ borderTop: "1px solid var(--gray-100)", marginTop: 12, paddingTop: 12 }}>
        <div className="r-grid" style={{ gap: 8, marginBottom: 8 }}>
          <select className="field-input" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="produit">Produit</option>
            <option value="charge">Charge</option>
          </select>
          <input type="text" className="field-input" placeholder="Description du poste" value={description} onChange={(e) => setDescription(e.target.value)} />
          <MoneyInput className="field-input" placeholder="Montant (GNF)" value={montant} onValueChange={setMontant} />
        </div>
        <button className="btn ghost sm" onClick={ajouter}><Plus size={14} /> Ajouter le poste</button>
      </div>
    </Modal>
  );
}
export function openContratRentabiliteModal(idOrRef: any) {
  const c = findContrat(idOrRef);
  if (!c) return;
  if (!c.lignesRentabilite) c.lignesRentabilite = [];
  showModal(<ContratRentabiliteModal idOrRef={idOrRef} />);
}

export function rentabAjouterLigne(idOrRef: any, type: string, descriptionSaisie: string, montantSaisi: string): boolean {
  const c = findContrat(idOrRef);
  if (!c) return false;
  const description = String(descriptionSaisie || "").trim();
  const montant = parseMontant(montantSaisi);
  if (!description || !montant) { toast("Renseigne la description et le montant."); return false; }
  c.lignesRentabilite = c.lignesRentabilite || [];
  c.lignesRentabilite.push({ type, description, montant });
  commit();
  dbUpdate("contrats", c.ref, { lignes_rentabilite: c.lignesRentabilite }).then((ok) => {
    if (!ok) {
      c.lignesRentabilite.pop();
      toast(`Échec — le poste n'a pas pu être ajouté à ${c.ref}, réessaie.`);
      commit();
    }
  });
  return true;
}

export function rentabSupprimerLigne(idOrRef: any, idx: number) {
  const c = findContrat(idOrRef);
  if (!c?.lignesRentabilite) return;
  const [removed] = c.lignesRentabilite.splice(idx, 1);
  commit();
  dbUpdate("contrats", c.ref, { lignes_rentabilite: c.lignesRentabilite }).then((ok) => {
    if (!ok) {
      c.lignesRentabilite.splice(idx, 0, removed);
      toast(`Échec — le poste n'a pas pu être supprimé de ${c.ref}, réessaie.`);
      commit();
    }
  });
}
