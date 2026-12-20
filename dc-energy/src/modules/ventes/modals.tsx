import { useState } from "react";
import { Plus, Printer, X } from "lucide-react";
import { DATA, commit, useData } from "@/store/data";
import { dbUpdate } from "@/lib/db";
import { Modal, closeModal, openModal, toast } from "@/lib/ui";
import { PJ } from "@/lib/documents";
import { fmtGNF } from "@/lib/format";
import { controleSeuilsCommande } from "@/store/clientSettings";
import { FileDrop, MoneyInput } from "@/components/kit";
import { SectionVisasVerrouilles } from "@/components/SectionVisasVerrouilles";
import { transporteurBloque } from "@/modules/achats";
import { transporteurDepasseSeuil, transporteurNbIncidents } from "@/modules/dg";
import {
  blAjouterCiterne, blImprimer, blQuantiteRepartie, blQuantiteTotale, blReporterReliquat, blSetChamp, blSetQuantite,
  blSupprimerCiterne, blToggleLivre, commercialRejeterCommande, comptableConfirmerCommandeClient,
  comptableRefuserCommandeClient, comptableTransmettreDepassementSeuil,
  controleRejeterCommandeClientVente, controleRejeterSeuilDepasse,
  dgRejeterCommandeClient, migrerCommandeVersNouveauCircuit, operationsPriseEnCharge,
} from "./actions";

const labelStyle = { fontSize: 12, color: "var(--text-2)", fontWeight: 600, display: "block", marginTop: 10 } as const;

function findCommande(id: string): any {
  return DATA.commandesClients.find((x: any) => x.id === id);
}
function nomTransporteur(t: any): string {
  return `${t.nom}${t.prenom ? " " + t.prenom : ""}`;
}

/* ---- Rejet / refus d'une commande ---- */
const REJECT_TITLES: Record<string, string> = {
  commercial: "Rejeter la commande", dg: "Refuser la commande", controle: "Refuser la commande",
  controle_seuil: "Refuser le dépassement de seuil",
};
const REJECT_MOTIF_TXT: Record<string, string> = {
  commercial: "(transmis au client)", dg: "(retour aux Opérations)", controle: "(retour aux Opérations)",
  controle_seuil: "(retour à la Direction Commerciale)",
};
function RejectCommandeModal({ commandeId, kind }: { commandeId: string; kind: string }) {
  const c = findCommande(commandeId);
  const [motif, setMotif] = useState("");
  const submit = () => {
    const m = motif.trim();
    if (!m) { toast("Un motif est requis."); return; }
    if (kind === "commercial") commercialRejeterCommande(commandeId, m);
    else if (kind === "dg") dgRejeterCommandeClient(commandeId, m);
    else if (kind === "controle") controleRejeterCommandeClientVente(commandeId, m);
    else if (kind === "controle_seuil") controleRejeterSeuilDepasse(commandeId, m);
    else comptableRefuserCommandeClient(commandeId, m);
  };
  if (!c) return null;
  return (
    <Modal
      title={`${REJECT_TITLES[kind] || "Refuser la commande"} — ${c.ref}`}
      sub={`${c.client} · ${c.objet}`}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn danger" onClick={submit}>Confirmer</button></>}
    >
      <label className="field-label">Motif {REJECT_MOTIF_TXT[kind] || "(transmis à la Direction Commerciale)"}</label>
      <textarea className="field-input" rows={3} placeholder="Précisez le motif..." value={motif} onChange={(e) => setMotif(e.target.value)} />
    </Modal>
  );
}
/** kind: "commercial", "seuil", "controle", "controle_seuil" ou "dg". */
export function openRejectCommandeModal(commandeId: string, kind: string) {
  openModal(<RejectCommandeModal commandeId={commandeId} kind={kind} />);
}

function MigrerCommandeModal({ commandeId }: { commandeId: string }) {
  const c = findCommande(commandeId);
  const [motif, setMotif] = useState("");
  const [submitting, setSubmitting] = useState(false);
  if (!c) return null;

  const submit = async () => {
    const trimmedMotif = motif.trim();
    if (trimmedMotif.length < 5) {
      toast("Un motif de migration d'au moins 5 caractères est obligatoire.");
      return;
    }
    if (submitting) return;

    setSubmitting(true);
    try {
      const migrated = await migrerCommandeVersNouveauCircuit(commandeId, trimmedMotif);
      if (migrated) closeModal();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={`Migrer vers le nouveau circuit — ${c.ref}`}
      sub={`${c.client} · ${c.objet}`}
      footer={
        <>
          <button className="btn ghost" onClick={closeModal} disabled={submitting}>Annuler</button>
          <button className="btn gold" onClick={submit} disabled={submitting}>
            {submitting ? "Migration…" : "Confirmer la migration"}
          </button>
        </>
      }
    >
      <label className="field-label">Motif de migration (5 caractères minimum)</label>
      <textarea
        className="field-input"
        rows={3}
        placeholder="Saisissez le motif de migration..."
        value={motif}
        onChange={(e) => setMotif(e.target.value)}
      />
    </Modal>
  );
}

export function openMigrerCommandeModal(commandeId: string) {
  openModal(<MigrerCommandeModal commandeId={commandeId} />);
}

/* ---- Vérification du seuil de créance (Comptabilité) ---- */
function SeuilModal({ commandeId }: { commandeId: string }) {
  useData();
  const c = findCommande(commandeId);
  const [justification, setJustification] = useState(c?.justificationSeuil || "");
  if (!c) return null;
  const cl = DATA.clients[c.client] || { seuilCredit: 100000000, encours: 0 };
  const total = cl.encours + c.montant;
  const ctl = controleSeuilsCommande(c);
  const depasse = ctl.depasse;
  const pct = cl.seuilCredit > 0 ? Math.min(100, Math.round((total / cl.seuilCredit) * 100)) : total > 0 ? 100 : 0;
  return (
    <Modal
      title={`Vérification du seuil de créance — ${c.ref}`}
      sub={`${c.client} · ${c.objet}`}
      footer={
        <>
          <button className="btn danger" onClick={() => { closeModal(); openRejectCommandeModal(commandeId, "seuil"); }}>Refuser</button>
          {depasse ? (
            <button className="btn gold" disabled={justification.trim().length < 10} onClick={() => void comptableTransmettreDepassementSeuil(commandeId, justification)}>
              Transmettre au DG/DGA
            </button>
          ) : (
            <button className="btn gold" onClick={() => comptableConfirmerCommandeClient(commandeId)}>
              Confirmer la commande
            </button>
          )}
        </>
      }
    >
      {c.pieceJointe ? <div style={{ marginBottom: 10 }}><span className="attachment-chip"><PJ value={c.pieceJointe} /> — bon de commande client</span></div> : null}
      <div className="stat-row"><span>Encours actuel du client</span><span className="v">{fmtGNF(cl.encours)}</span></div>
      <div className="stat-row"><span>Montant de cette commande</span><span className="v" style={{ color: "var(--gold-dark)" }}>{fmtGNF(c.montant)}</span></div>
      <div className="stat-row"><span>Total après commande</span><span className="v">{fmtGNF(total)}</span></div>
      <div className="stat-row"><span>Seuil de créance autorisé</span><span className="v">{fmtGNF(cl.seuilCredit)}</span></div>
      <div className="seuilbar"><div className="fill" style={{ width: `${pct}%`, background: depasse ? "var(--red)" : "var(--green)" }} /></div>
      <div className="seuilbar-labels">
        <span style={{ color: depasse ? "var(--red-dark)" : "var(--green-dark)", fontWeight: 700 }}>{pct}% du seuil utilisé</span>
        <span>Seuil : {fmtGNF(cl.seuilCredit)}</span>
      </div>
      {depasse ? (
        <div className="alert-item" style={{ border: "1px solid var(--red)", borderRadius: 8, padding: 10, marginTop: 10, background: "var(--red-bg)" }}>
          <span className="ic warn">!</span>
          <div>
            <div className="tt">
              {ctl.creanceDepassee ? `Dépassement du seuil de créance de ${fmtGNF(total - cl.seuilCredit)}` : null}
              {ctl.creanceDepassee && ctl.engagementDepasse ? " · " : null}
              {ctl.engagementDepasse ? `Seuil d'engagement du client (${fmtGNF(ctl.seuilEngagement)}) dépassé de ${fmtGNF(c.montant - ctl.seuilEngagement)}` : null}
            </div>
            <div className="ds">Une justification est obligatoire. La commande part ensuite au DG/DGA pour validation. Le Contrôle Interne ne valide plus ce dépassement.</div>
          </div>
        </div>
      ) : (
        <div className="alert-item" style={{ border: "1px solid var(--green)", borderRadius: 8, padding: 10, marginTop: 10, background: "var(--green-bg)" }}>
          <span className="ic ok">✓</span>
          <div><div className="tt">Client dans la limite de son seuil autorisé</div></div>
        </div>
      )}
      {depasse ? (
        <div style={{ marginTop: 12 }}>
          <label style={labelStyle}>Justification du dépassement *</label>
          <textarea
            className="field-input"
            rows={3}
            value={justification}
            onChange={(e) => setJustification(e.target.value)}
            placeholder="Motif du dépassement — 10 caractères minimum"
          />
        </div>
      ) : null}
    </Modal>
  );
}
export function openSeuilModal(commandeId: string) {
  openModal(<SeuilModal commandeId={commandeId} />);
}

/* ---- Prise en charge par les Opérations ---- */
const EQUIPES = ["Équipe Logistique Conakry", "Équipe Logistique Boffa", "Prestataire externe à désigner"];
function AssignerModal({ commandeId }: { commandeId: string }) {
  const c = findCommande(commandeId);
  const [equipe, setEquipe] = useState(EQUIPES[0]);
  if (!c) return null;
  let transport: string | null = null;
  if (c.transporteur === "client") transport = `${c.chauffeur} — ${c.camion} (client)`;
  else if (c.transporteur === "kourako" || c.transporteur === "logistique") transport = "Interne (à organiser)";
  else if (c.transporteur === "enregistre") transport = (c.transporteursNoms || []).join(", ");
  return (
    <Modal
      title={`Prise en charge — ${c.ref}`}
      sub={`${c.client} · ${c.objet} · ${fmtGNF(c.montant)}`}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" onClick={() => operationsPriseEnCharge(commandeId, equipe)}>Prendre en charge</button></>}
    >
      {c.pieceJointe ? <div style={{ marginBottom: 10 }}><span className="attachment-chip"><PJ value={c.pieceJointe} /></span></div> : null}
      {transport != null ? <div className="stat-row"><span>Transport</span><span className="v">{transport}</span></div> : null}
      <label style={labelStyle}>Assigner à</label>
      <select className="field-input" value={equipe} onChange={(e) => setEquipe(e.target.value)}>
        {EQUIPES.map((e) => <option key={e} value={e}>{e}</option>)}
      </select>
    </Modal>
  );
}
export function openAssignerModal(commandeId: string) {
  openModal(<AssignerModal commandeId={commandeId} />);
}

/* ---- Paramétrage des bons de livraison (citernes) ---- */
const champStyle = { border: "1px solid var(--gray-200)", borderRadius: 6, padding: "6px 8px", fontSize: 12 } as const;
function BLModal({ commandeId }: { commandeId: string }) {
  useData();
  const [reportRef, setReportRef] = useState("");
  const c = findCommande(commandeId);
  if (!c) return null;
  const totalCmd = blQuantiteTotale(c);
  const repartie = blQuantiteRepartie(c);
  const reliquat = totalCmd - repartie;
  const depasse = reliquat < 0;
  const champ = (ct: any, i: number, key: string, placeholder: string) => (
    <input
      key={`${ct.ref}-${key}`}
      type="text" className="field-input" style={champStyle} placeholder={placeholder} defaultValue={ct[key] || ""}
      onBlur={(e) => { if ((e.target.value.trim()) !== (ct[key] || "")) blSetChamp(commandeId, i, key, e.target.value.trim()); }}
    />
  );
  return (
    <Modal
      width={760}
      title={`Paramétrage des bons de livraison — ${c.ref}`}
      sub={`${c.client} · ${c.objet} · ${c.quantite} commandés`}
      footer={<button className="btn ghost" onClick={closeModal}>Fermer</button>}
    >
      <div className="rowsub" style={{ marginBottom: 10 }}>Une citerne = un BL, 40 000 L maximum. Ajoutez autant de citernes que nécessaire : la livraison peut être partielle. Dès qu’une quantité est saisie, le BL apparaît dans Suivi BL.</div>
      <div>
        {c.citernes.map((ct: any, i: number) => (
          <div key={ct.ref} style={{ border: "1px solid var(--gray-100)", borderRadius: 8, padding: 10, marginBottom: 8 }}>
            <div className="citerne-row" style={{ marginBottom: 6 }}>
              <div className="citerne-num">{ct.numero}</div>
              <input
                key={`${ct.ref}-q-${ct.quantite}`}
                type="text" inputMode="numeric" className="citerne-input field-input" placeholder="Quantité — Ex : 38 000"
                defaultValue={ct.quantite ? Number(ct.quantite).toLocaleString("fr-FR") : ""}
                onBlur={(e) => {
                  const v = e.target.value.replace(/\s/g, "");
                  if (v.replace(/\D/g, "") !== String(ct.quantite || "")) blSetQuantite(commandeId, i, v);
                }}
              />
              <button className="btn ghost sm" onClick={() => blImprimer(commandeId, i)} disabled={!ct.quantite}><Printer size={14} /> Imprimer</button>
              <button className="btn danger sm" onClick={() => blSupprimerCiterne(commandeId, i)} aria-label="Supprimer"><X size={14} /></button>
            </div>
            <div className="r-grid" style={{ gap: 8 }}>
              <select className="field-input" style={champStyle} value={ct.transporteurNom || ""} onChange={(e) => { blSetChamp(commandeId, i, "transporteurNom", e.target.value.trim()); commit(); }}>
                <option value="">Transporteur (par défaut : celui de la commande)</option>
                {(DATA.fournisseursTransport || []).map((t: any) => {
                  const nomComplet = nomTransporteur(t);
                  const bloque = transporteurBloque(t);
                  return (
                    <option key={t.id || nomComplet} value={nomComplet} disabled={bloque}>
                      {nomComplet}{bloque ? " — quitus expiré" : transporteurDepasseSeuil(t) ? ` — ⚠ ${transporteurNbIncidents(t)} incidents` : ""}
                    </option>
                  );
                })}
              </select>
              {champ(ct, i, "chauffeur", "Nom du chauffeur")}
              {champ(ct, i, "camion", "Immatriculation du camion")}
              {champ(ct, i, "telephoneChauffeur", "Téléphone chauffeur")}
              {champ(ct, i, "numeroBLReel", "N° BL réel (papier SGP/SONAP)")}
              {champ(ct, i, "depotChargement", "Dépôt de chargement")}
            </div>
          </div>
        ))}
      </div>
      <button className="btn ghost sm" style={{ marginBottom: 10 }} onClick={() => blAjouterCiterne(commandeId)}><Plus size={14} /> Ajouter une citerne</button>
      <div className="stat-row"><span>Quantité commandée</span><span className="v">{totalCmd.toLocaleString("fr-FR")} L</span></div>
      <div className="stat-row"><span>Quantité répartie</span><span className="v">{repartie.toLocaleString("fr-FR")} L</span></div>
      <div className="stat-row">
        <span>{depasse ? "Dépassement" : "Reliquat restant"}</span>
        <span className="v" style={{ color: reliquat === 0 ? "var(--green-dark)" : depasse ? "var(--red-dark)" : "var(--gold-dark)" }}>{Math.abs(reliquat).toLocaleString("fr-FR")} L</span>
      </div>
      {reliquat > 0 ? (
        <>
          <div className="reliquat-box" style={{ background: "var(--gold-light)", color: "var(--gold-dark)" }}>
            <span>Reliquat de {reliquat.toLocaleString("fr-FR")} L à reporter, en accord avec le client :</span>
          </div>
          <input type="text" className="field-input" style={{ marginTop: 6 }} placeholder="Référence du nouveau bon de commande (ex : VT-2026-0221)" value={reportRef} onChange={(e) => setReportRef(e.target.value)} />
          <button className="btn ghost sm" style={{ marginTop: 6 }} onClick={() => { const r = reportRef.trim(); if (r) blReporterReliquat(commandeId, r); else toast("Indiquez une référence."); }}>Confirmer le report</button>
        </>
      ) : null}
      {depasse ? (
        <div className="alert-item" style={{ border: "1px solid var(--red)", borderRadius: 8, padding: 10, marginTop: 10, background: "var(--red-bg)" }}>
          <span className="ic warn">!</span>
          <div><div className="tt">La quantité répartie dépasse le bon de commande</div><div className="ds">Corrigez avant impression</div></div>
        </div>
      ) : null}
    </Modal>
  );
}
export function openBLModal(commandeId: string) {
  openModal(<BLModal commandeId={commandeId} />);
}

/* ---- Confirmation de livraison d'un BL (destination réelle + BL signé obligatoire) ---- */
function DestinationLivraisonModal({ commandeId, idx }: { commandeId: string; idx: number }) {
  const c = findCommande(commandeId);
  const ct = c?.citernes[idx];
  const destinationsConnues: string[] = [...new Set<string>((DATA.tarifsTransport || []).map((t: any) => t.destination))];
  const destinationInitiale = c?.destination || "—";
  const [sel, setSel] = useState(destinationInitiale);
  const [autre, setAutre] = useState("");
  const [fichier, setFichier] = useState<string | null>(ct?.blSigneUrl || null);
  const [quantiteLivree, setQuantiteLivree] = useState(String(ct?.quantiteLivree || ""));
  if (!c || !ct) return null;
  const confirmer = () => {
    if (!fichier) { toast("Le scan du BL signé est obligatoire pour déclarer la livraison."); return; }
    const destinationReelle = sel === "__autre__" ? autre.trim() : sel;
    if (!destinationReelle) { toast("Merci de préciser la destination réelle."); return; }
    blToggleLivre(commandeId, idx, destinationReelle, fichier, quantiteLivree);
  };
  return (
    <Modal
      title={`Confirmer la livraison — ${ct.ref}`}
      sub={`${c.client} · ${ct.quantite ? Number(ct.quantite).toLocaleString("fr-FR") + " L" : ""}`}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" disabled={!fichier} onClick={confirmer}>Confirmer la livraison</button></>}
    >
      <div className="stat-row"><span>Destination initiale (bon de commande)</span><span className="v">{destinationInitiale}</span></div>
      <label style={labelStyle}>Quantité réellement livrée (L) — obligatoire</label>
      <input
        type="text"
        inputMode="decimal"
        className="field-input"
        style={{ marginTop: 4, marginBottom: 10 }}
        placeholder={`Quantité prévue : ${ct.quantite || "—"} L`}
        value={quantiteLivree}
        onChange={(e) => setQuantiteLivree(e.target.value)}
      />
      <label style={{ ...labelStyle, color: undefined }}>Destination réelle de livraison</label>
      <select className="field-input" style={{ marginTop: 4, marginBottom: 6 }} value={sel} onChange={(e) => setSel(e.target.value)}>
        <option value={destinationInitiale}>{destinationInitiale} (conforme à la destination initiale)</option>
        {destinationsConnues.filter((d) => d !== destinationInitiale).map((d) => <option key={d} value={d}>{d}</option>)}
        <option value="__autre__">Autre (préciser)...</option>
      </select>
      {sel === "__autre__" ? <input type="text" className="field-input" style={{ marginBottom: 10 }} placeholder="Préciser la destination" value={autre} onChange={(e) => setAutre(e.target.value)} /> : null}
      <div className="rowsub" style={{ marginBottom: 10 }}>La facturation transport utilisera cette destination réelle, conformément à la structure des prix transport, si elle diffère de la destination initiale.</div>
      <label style={labelStyle}>BL signé (chauffeur + client, visa douane si applicable) — obligatoire</label>
      <div className="rowsub" style={{ margin: "2px 0 6px" }}>La livraison ne peut être déclarée, et la facture client ne peut être générée, sans le scan du bon de livraison réellement signé sur le terrain.</div>
      <FileDrop
        folder="bl-signes" value={fichier}
        label={fichier ? "Remplacer le fichier" : "Joindre le BL signé (PDF, Word, Excel, photo…)"}
        onChange={(stored) => setFichier(stored)}
      />
      {!fichier ? <div className="rowsub" style={{ color: "var(--red-dark)", marginTop: 6 }}>Aucun BL signé joint — obligatoire</div> : null}
    </Modal>
  );
}
export function openDestinationLivraisonModal(commandeId: string, idx: number) {
  openModal(<DestinationLivraisonModal commandeId={commandeId} idx={idx} />);
}

/* ---- Modification d'une commande client (et correction d'un BC refusé) ---- */
function CommandeClientEditModal({ idOrRef }: { idOrRef: string }) {
  useData();
  const c = DATA.commandesClients.find((x: any) => (x.id && x.id === idOrRef) || x.ref === idOrRef);
  const [f, setF] = useState(() => ({
    objet: c?.objet || "", description: c?.description || "", quantite: c?.quantite || "", montant: String(c?.montant || 0),
    destination: c?.destination || "", lieuLivraison: c?.lieuLivraison || "", regime: c?.regime || "",
  }));
  const [nouveauBc, setNouveauBc] = useState<string | null>(null);
  if (!c) return null;
  const estBcRefusee = c.statut === "refusee_bc";
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const submit = () => {
    c.objet = f.objet.trim();
    c.description = f.description.trim();
    c.quantite = f.quantite.trim();
    c.montant = parseInt(f.montant.replace(/\D/g, ""), 10) || 0;
    const patch: any = { objet: c.objet, description: c.description, quantite: c.quantite, montant: c.montant };
    if (c.type === "produit") {
      c.destination = f.destination.trim();
      c.lieuLivraison = f.lieuLivraison.trim();
      c.regime = f.regime.trim();
      patch.destination = c.destination; patch.lieu_livraison = c.lieuLivraison; patch.regime = c.regime;
    }
    if (nouveauBc) { c.pieceJointe = nouveauBc; patch.piece_jointe = c.pieceJointe; }
    if (estBcRefusee) {
      c.statut = "attente_comptable_seuil"; c.motif = null; c.jours = 0;
      patch.statut = c.statut; patch.motif = c.motif; patch.jours = c.jours;
      toast(`${c.ref} corrigée — renvoyée à la Comptabilité pour une nouvelle vérification.`);
    } else {
      toast(`${c.ref} mis à jour.`);
    }
    closeModal();
    commit();
    dbUpdate("commandes_clients", c.ref, patch);
  };
  return (
    <Modal
      width={600}
      title={`Modifier — ${c.ref}`}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" onClick={submit}>{estBcRefusee ? "Corriger & renvoyer à la Comptabilité" : "Enregistrer"}</button></>}
    >
      {estBcRefusee ? (
        <div style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 8, background: "var(--red-bg)", color: "var(--red-dark)", fontSize: 13 }}>
          <strong>Bon de commande refusé par le Contrôle Interne :</strong> {c.motif || "non conforme"}.<br />Corrige les informations ci-dessous et joins un bon de commande corrigé avant de renvoyer.
        </div>
      ) : null}
      <label className="field-label">Objet</label>
      <input type="text" className="field-input" value={f.objet} onChange={set("objet")} />
      <label className="field-label">Description</label>
      <textarea className="field-input" rows={2} value={f.description} onChange={set("description")} />
      <div className="r-grid" style={{ gap: 10 }}>
        <div><label className="field-label">Quantité</label><input type="text" className="field-input" value={f.quantite} onChange={set("quantite")} /></div>
        <div><label className="field-label">Montant (GNF)</label><MoneyInput className="field-input" value={f.montant} onValueChange={(montant) => setF({ ...f, montant })} /></div>
      </div>
      {c.type === "produit" ? (
        <>
          <div className="r-grid" style={{ gap: 10 }}>
            <div><label className="field-label">Destination (péréquation)</label><input type="text" className="field-input" value={f.destination} onChange={set("destination")} /></div>
            <div><label className="field-label">Lieu de livraison</label><input type="text" className="field-input" value={f.lieuLivraison} onChange={set("lieuLivraison")} /></div>
          </div>
          <label className="field-label">Régime</label>
          <input type="text" className="field-input" value={f.regime} onChange={set("regime")} />
        </>
      ) : null}
      <label className="field-label" style={{ marginTop: 10, display: "block" }}>{estBcRefusee ? "Bon de commande corrigé" : "Pièce jointe (bon de commande)"}</label>
      {!nouveauBc && c.pieceJointe ? <div className="rowsub" style={{ marginBottom: 6 }}>Actuel : <PJ value={c.pieceJointe} /> — joindre un fichier pour remplacer</div> : null}
      <FileDrop
        folder="commandes-clients" value={nouveauBc}
        label={nouveauBc ? "Remplacer le fichier joint" : "Joindre un fichier"}
        onChange={(stored) => setNouveauBc(stored)}
      />
      <SectionVisasVerrouilles
        tableName="commandes_clients"
        record={c}
        onRefresh={() => commit()}
      />
    </Modal>
  );
}
export function openCommandeClientEditModal(idOrRef: string) {
  openModal(<CommandeClientEditModal idOrRef={idOrRef} />);
}
