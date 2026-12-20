import { useState } from "react";
import { Check, Paperclip, X } from "lucide-react";
import { EmptyRow, Panel, TableWrap } from "@/components/kit";
import { DATA, commit, currentFiliale, scoped, useData } from "@/store/data";
import { currentPerson, currentPersonIdentity, currentProfile, currentRole } from "@/store/session";
import { dbUpdate, insertAvecRefUnique, sb } from "@/lib/db";
import { ACCEPT_DOCUMENTS, PJ, uploadAttachment } from "@/lib/documents";
import { fmtGNF, todayISOGuinee, uid } from "@/lib/format";
import { Modal, closeModal, openModal, promptDialog, toast } from "@/lib/ui";
import { fromDbDemandeDecaissement } from "@/store/mappers";
import { sortieCaisseDecaissement } from "@/modules/manuel/manuelViews";

type MoyenPaiement = "especes" | "cheque" | "virement";
const MOYENS_PAIEMENT: Record<MoyenPaiement, string> = {
  especes: "Espèces",
  cheque: "Chèque",
  virement: "Virement",
};
function libelleMoyenPaiement(value: string | null | undefined, parBanque: boolean): string {
  if (value === "especes" || value === "cheque" || value === "virement") return MOYENS_PAIEMENT[value];
  return parBanque ? "Banque" : "Espèces";
}

const ROLES_VOIR_TOUT = new Set([
  "comptable",
  "comptabilite",
  "daf",
  "dg",
  "dga",
  "controle",
  "administrateur",
]);
const STATUTS: Record<string, string> = {
  attente_comptable: "À valider — Comptabilité",
  attente_controle: "À valider — Contrôle Interne",
  attente_dg: "À valider — DG/DGA",
  attente_decaissement: "À décaisser — Comptabilité",
  decaisse: "Décaissée",
  refusee: "Refusée",
};

function isComptabiliteRole(): boolean {
  const role = currentRole();
  const profileRole = currentProfile()?.role?.toLowerCase();
  return role?.key === "comptable" && ["comptable", "comptabilite"].includes(profileRole || "");
}

function estMaDemande(d: any): boolean {
  const myId = currentProfile()?.id;
  if (myId && d.createdByProfileId) return d.createdByProfileId === myId;
  const me = currentPersonIdentity().trim().toLowerCase();
  return !!me && String(d.creePar || "").trim().toLowerCase() === me;
}

async function dossierUploadDemandeDecaissement(): Promise<string> {
  const { data: { user }, error } = await sb.auth.getUser();

  if (error || !user?.id) {
    throw new Error("Utilisateur non authentifié. Reconnectez-vous.");
  }

  return `demandes-decaissement-urgence/${user.id}`;
}

async function changerStatut(d: any, statut: string, patch: Record<string, any>, localPatch: Record<string, any>, message: string) {
  const ok = await dbUpdate("demandes_decaissement", d.ref, { statut, ...patch });
  if (!ok) return false;
  Object.assign(d, { statut, ...localPatch });
  commit();
  toast(message);
  return true;
}

async function validerEtape(d: any) {
  const role = currentRole()?.key;
  const isComptabilite = isComptabiliteRole();
  const today = todayISOGuinee();
  const actor = currentPerson();
  if (estMaDemande(d)) {
    toast("Vous ne pouvez pas valider votre propre demande.");
    return;
  }
  if (isComptabilite && d.statut === "attente_comptable") {
    await changerStatut(d, "attente_controle", {}, { comptableValidePar: actor, comptableValideLe: today }, `${d.ref} validée par la Comptabilité — transmise au Contrôle Interne.`);
  } else if (role === "controle" && d.statut === "attente_controle") {
    await changerStatut(d, "attente_dg", {}, { controleValidePar: actor, controleValideLe: today }, `${d.ref} validée par le Contrôle Interne — transmise au DG/DGA.`);
  } else if ((role === "dg" || role === "dga") && d.statut === "attente_dg") {
    await changerStatut(d, "attente_decaissement", {}, { dgValidePar: actor, dgValideLe: today }, `${d.ref} validée par la Direction — renvoyée à la Comptabilité pour décaissement.`);
  }
}

async function refuserDemande(d: any) {
  const role = currentRole()?.key;
  const isAssignedStage =
    (isComptabiliteRole() && d.statut === "attente_comptable") ||
    (role === "controle" && d.statut === "attente_controle") ||
    ((role === "dg" || role === "dga") && d.statut === "attente_dg");
  if (!isAssignedStage || estMaDemande(d)) {
    toast("Vous ne pouvez pas refuser cette demande.");
    return;
  }
  const motif = await promptDialog({
    title: `Refuser — ${d.ref}`,
    label: "Motif du refus (visible par le demandeur) :",
    multiline: true,
    confirmLabel: "Refuser",
    danger: true,
  });
  if (motif === null) return;
  if (!motif.trim()) {
    toast("Le refus exige un motif.");
    return;
  }
  const refusePar = currentPerson();
  const refuseLe = todayISOGuinee();
  await changerStatut(
    d,
    "refusee",
    { motif_refus: motif.trim() },
    { motifRefus: motif.trim(), refusePar, refuseLe },
    `${d.ref} refusée — le demandeur pourra consulter le motif.`,
  );
}

const demandesDecaissementEnCours = new Set<string>();

async function marquerDecaissee(id: string, preuve: string, moyenPaiement: MoyenPaiement, referencePaiement: string | null) {
  if (demandesDecaissementEnCours.has(id)) return;
  demandesDecaissementEnCours.add(id);
  try {
    const d = (DATA.demandesDecaissement || []).find((item: any) => item.id === id);
    if (!d || d.statut !== "attente_decaissement" || !isComptabiliteRole() || estMaDemande(d)) {
      toast("Cette demande ne peut pas être marquée comme décaissée.");
      return;
    }
    if (!preuve) {
      toast("Joignez une preuve du décaissement.");
      return;
    }
    const parBanque = moyenPaiement !== "especes";
    if (parBanque && !referencePaiement?.trim()) {
      toast("Saisissez la référence bancaire du chèque ou du virement.");
      return;
    }
    if (!(await sortieCaisseDecaissement(d.ref, Number(d.montant) || 0, parBanque))) return;

    const decaissePar = currentPerson();
    const decaisseLe = todayISOGuinee();
    const ok = await changerStatut(
      d,
      "decaisse",
      { preuve_decaissement: preuve, paye_par_banque: parBanque, moyen_paiement: moyenPaiement, reference_paiement: parBanque ? referencePaiement?.trim() : null },
      { preuveDecaissement: preuve, decaissePar, decaisseLe, payeParBanque: parBanque, moyenPaiement, referencePaiement: parBanque ? referencePaiement?.trim() : null },
      `${d.ref} marqué comme décaissé (${MOYENS_PAIEMENT[moyenPaiement]}).`,
    );
    if (ok) closeModal();
  } catch (error) {
    console.error("[confirmation du décaissement]", error);
    toast("Le décaissement n'a pas pu être finalisé. Vérifiez son statut avant de réessayer.");
  } finally {
    demandesDecaissementEnCours.delete(id);
  }
}

function PreuveDecaissementModal({ id }: { id: string }) {
  const d = (DATA.demandesDecaissement || []).find((item: any) => item.id === id);
  const [preuve, setPreuve] = useState("");
  const [referencePaiement, setReferencePaiement] = useState("");
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const mouvementCaisseExistant = d && DATA.caisse?.mouvements?.some((m: any) => m.dossier === d.ref && m.sens === "sortie");
  const [moyenPaiement, setMoyenPaiement] = useState<MoyenPaiement | null>(() => mouvementCaisseExistant ? "especes" : null);
  if (!d) return null;
  return (
    <Modal title={`Confirmer le décaissement — ${d.ref}`} sub={`${d.raison} · ${fmtGNF(d.montant)}`} width={540}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={!preuve || moyenPaiement === null || (moyenPaiement !== "especes" && !referencePaiement.trim()) || uploading || submitting}
          onClick={() => {
            if (moyenPaiement === null) return;
            setSubmitting(true);
            void marquerDecaissee(id, preuve, moyenPaiement, moyenPaiement === "especes" ? null : referencePaiement.trim()).finally(() => setSubmitting(false));
          }}>
          {submitting ? "Enregistrement..." : "Marquer comme décaissée"}
        </button>
      </>}>
      <div className="field-label" style={{ marginTop: 10 }}>Moyen de paiement <span style={{ color: "var(--red)" }}>*</span></div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input type="radio" name={`moyen-paiement-${id}`} checked={moyenPaiement === "especes"} onChange={() => setMoyenPaiement("especes")} />
          Espèces — enregistrer une sortie de caisse
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input type="radio" name={`moyen-paiement-${id}`} checked={moyenPaiement === "cheque"} disabled={!!mouvementCaisseExistant}
            onChange={() => setMoyenPaiement("cheque")} />
          Chèque — sortie des banques
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input type="radio" name={`moyen-paiement-${id}`} checked={moyenPaiement === "virement"} disabled={!!mouvementCaisseExistant}
            onChange={() => setMoyenPaiement("virement")} />
          Virement — sortie des banques
        </label>
        {mouvementCaisseExistant ? <div className="rowsub">Une sortie de caisse existe déjà pour cette référence ; le moyen de paiement est fixé à espèces.</div> : null}
      </div>
      {moyenPaiement !== null && moyenPaiement !== "especes" ? (
        <div style={{ marginBottom: 14 }}>
          <label className="field-label" htmlFor={`reference-paiement-${id}`}>
            Référence du {moyenPaiement === "cheque" ? "chèque" : "virement"} fournie par la banque <span style={{ color: "var(--red)" }}>*</span>
          </label>
          <input
            id={`reference-paiement-${id}`}
            className="field-input"
            value={referencePaiement}
            onChange={(event) => setReferencePaiement(event.target.value)}
            placeholder={moyenPaiement === "cheque" ? "Numéro / référence du chèque" : "Référence de l'opération bancaire"}
            required
          />
        </div>
      ) : null}
      <div className="field-label" style={{ marginTop: 10 }}>Preuve du décaissement <span style={{ color: "var(--red)" }}>*</span></div>
      <label className="file-drop" style={{ marginBottom: 10 }}>
        <input type="file" accept={ACCEPT_DOCUMENTS} style={{ display: "none" }} disabled={uploading} onChange={async (event) => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          input.value = "";
          if (!file) return;
          setUploading(true);
          try {
            const stored = await uploadAttachment(file, await dossierUploadDemandeDecaissement());
            if (!stored) {
              toast("La preuve du décaissement n'a pas pu être téléversée.");
              return;
            }
            setPreuve(stored);
          } catch (error) {
            console.error("[preuve décaissement urgence]", error);
            toast("La preuve du décaissement n'a pas pu être téléversée.");
          } finally {
            setUploading(false);
          }
        }} />
        <Paperclip size={16} />
        <span>{uploading ? "Téléversement en cours..." : preuve ? "Remplacer la preuve" : "Joindre le reçu, bordereau ou preuve de paiement"}</span>
      </label>
      <div className="rowsub" style={{ marginBottom: 8 }}>
        Joignez un justificatif du paiement effectué : confirmation de virement ou Mobile Money, reçu de caisse signé
        pour un paiement en espèces, ou reçu signé / preuve de remise pour un chèque. Le document doit permettre de
        vérifier le montant et le bénéficiaire. Un devis ou une demande de paiement ne constitue pas une preuve.
      </div>
      {preuve ? <PJ value={preuve} /> : null}
    </Modal>
  );
}

function ActionsDemande({ demande }: { demande: any }) {
  const role = currentRole()?.key;
  const own = estMaDemande(demande);
  const isComptable = isComptabiliteRole() && !own;
  const canApprove =
    !own && (
      (isComptabiliteRole() && demande.statut === "attente_comptable") ||
      (role === "controle" && demande.statut === "attente_controle") ||
      ((role === "dg" || role === "dga") && demande.statut === "attente_dg")
    );
  const canPay = isComptable && demande.statut === "attente_decaissement";
  if (!canApprove && !canPay) return <span className="rowsub">—</span>;
  return (
    <>
      {canApprove ? <button className="btn gold sm validate-action" onClick={() => void validerEtape(demande)}>Valider</button> : null}{" "}
      {canApprove ? <button className="btn danger sm" onClick={() => void refuserDemande(demande)}>Refuser</button> : null}
      {canPay ? <button className="btn gold sm" onClick={() => openModal(<PreuveDecaissementModal id={demande.id} />)}>Décaisser</button> : null}
    </>
  );
}

function ViewDemandeDecaissement({ mode }: { mode: "new" | "others" }) {
  const data = useData();
  const [nom, setNom] = useState(currentPersonIdentity());
  const [raison, setRaison] = useState("");
  const [montant, setMontant] = useState("");
  const [pieces, setPieces] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState("");
  const [errors, setErrors] = useState<Record<string, boolean>>({});

  const submit = async () => {
    const nomVal = nom.trim();
    const raisonVal = raison.trim();
    const montantVal = Number(montant.trim().replace(/\s/g, "").replace(",", "."));
    const nextErrors = {
      nom: !nomVal,
      raison: !raisonVal,
      montant: !Number.isFinite(montantVal) || montantVal <= 0,
    };
    if (Object.values(nextErrors).some(Boolean)) {
      setErrors(nextErrors);
      toast("Renseignez le nom, la raison et un montant supérieur à zéro.");
      return;
    }

    setSubmitting(true);
    const filiale = currentFiliale() || "DC Energy";
    const service = currentRole()?.label || "";
    const creePar = currentPerson();
    const dateCreation = todayISOGuinee();
    try {
      const { ref, data: inserted } = await insertAvecRefUnique(
        "demandes_decaissement",
        `DDU-${new Date().getFullYear()}-`,
        DATA.demandesDecaissement || [],
        (uniqueRef) => ({
          ref: uniqueRef,
          filiale,
          nom: nomVal,
          raison: raisonVal,
          montant: montantVal,
          pieces_jointes: pieces,
          statut: "attente_comptable",
          cree_par: creePar,
          service,
          date_creation: dateCreation,
        }),
      );
      if (!ref) return;
      const row = inserted
        ? fromDbDemandeDecaissement(inserted)
        : {
            id: uid("dde"), ref, filiale, nom: nomVal, raison: raisonVal, montant: montantVal,
            piecesJointes: pieces, statut: "attente_comptable", creePar, service, dateCreation,
            createdByProfileId: currentProfile()?.id || null,
          };
      DATA.demandesDecaissement = DATA.demandesDecaissement || [];
      DATA.demandesDecaissement.push(row);
      commit();
      setSuccess(ref);
      setRaison("");
      setMontant("");
      setPieces([]);
      setErrors({});
    } catch (error) {
      console.error("[demande de décaissement]", error);
      toast("La demande de décaissement n'a pas pu être enregistrée.");
    } finally {
      setSubmitting(false);
    }
  };

  if (mode === "new" && success) {
    return (
      <div className="panel" style={{ maxWidth: 560 }}>
        <div style={{ textAlign: "center", padding: "14px 10px" }}>
          <div style={{ width: 52, height: 52, borderRadius: "50%", background: "var(--green-bg)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 14px", color: "var(--green-dark)" }}><Check size={24} /></div>
          <div className="rowsub" style={{ marginBottom: 6 }}>Demande transmise à la Comptabilité</div>
          <h3 style={{ margin: "0 0 16px" }}>{success}</h3>
          <button className="btn gold" onClick={() => setSuccess("")}>Nouvelle demande de décaissement</button>
        </div>
      </div>
    );
  }

  const canSeeOthers = mode === "others" && ROLES_VOIR_TOUT.has(currentRole()?.key || "");
  const demandes = scoped(data.demandesDecaissement || [])
    .filter((d: any) => mode === "new"
      ? estMaDemande(d)
      : canSeeOthers && !estMaDemande(d))
    .slice()
    .sort((a: any, b: any) => (b.dateCreation || "").localeCompare(a.dateCreation || ""));

  return (
    <>
      {mode === "new" ? (
      <div className="panel" style={{ maxWidth: 640 }}>
        <div className="panel-head"><h3>Demande de décaissement</h3></div>
        <div className="rowsub" style={{ marginBottom: 16 }}>
          Pour les besoins urgents. La demande suit le circuit Comptabilité, Contrôle Interne, DG/DGA, puis revient à la Comptabilité pour le décaissement.
        </div>
        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Nom du demandeur *</div>
          <input className="field-input" value={nom} onChange={(event) => { setNom(event.target.value); setErrors((previous) => ({ ...previous, nom: false })); }} style={errors.nom ? { borderColor: "var(--red)" } : undefined} placeholder="Nom et prénom" />
        </div>
        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Montant demandé (GNF) *</div>
          <input className="field-input" type="text" inputMode="decimal" value={montant} onChange={(event) => { setMontant(event.target.value); setErrors((previous) => ({ ...previous, montant: false })); }} style={errors.montant ? { borderColor: "var(--red)" } : undefined} placeholder="Ex. 1 500 000" />
        </div>
        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Raison de la demande *</div>
          <textarea className="field-input" rows={4} value={raison} onChange={(event) => { setRaison(event.target.value); setErrors((previous) => ({ ...previous, raison: false })); }} style={{ ...(errors.raison ? { borderColor: "var(--red)" } : {}), resize: "vertical" }} placeholder="Expliquez le besoin urgent et la raison du décaissement." />
        </div>
        <div style={{ marginBottom: 16 }}>
          <div className="field-label">Documents justificatifs <span className="rowsub">(optionnels, plusieurs fichiers possibles)</span></div>
          <label className="file-drop" style={{ marginBottom: 8 }}>
            <input type="file" multiple accept={ACCEPT_DOCUMENTS} style={{ display: "none" }} disabled={uploading} onChange={async (event) => {
              const input = event.currentTarget;
              const files = Array.from(input.files || []);
              input.value = "";
              if (!files.length) return;
              setUploading(true);
              try {
                const uploaded = await Promise.all(files.map(async (file) => {
                  try {
                    const stored = await uploadAttachment(file, await dossierUploadDemandeDecaissement());
                    if (!stored) throw new Error("Téléversement sans fichier enregistré.");
                    return stored;
                  } catch (error) {
                    console.error("[document demande de décaissement]", { file: file.name, error });
                    toast(`Le fichier « ${file.name} » n'a pas pu être joint.`);
                    return null;
                  }
                }));
                setPieces((previous) => [...previous, ...uploaded.filter((value): value is string => !!value)]);
              } finally {
                setUploading(false);
              }
            }} />
            <Paperclip size={16} />
            <span>{uploading ? "Téléversement en cours..." : "Joindre un ou plusieurs documents"}</span>
          </label>
          {pieces.map((piece, index) => (
            <div key={`${index}-${piece}`} style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
              <PJ value={piece} />
              <button type="button" className="btn ghost sm" onClick={() => setPieces((previous) => previous.filter((_, i) => i !== index))}><X size={14} /> Retirer</button>
            </div>
          ))}
        </div>
        <button className="btn gold" disabled={submitting || uploading} onClick={() => void submit()}>
          {submitting ? "Envoi en cours..." : "Soumettre la demande"}
        </button>
      </div>
      ) : null}

      <Panel title={canSeeOthers ? "Suivi des demandes des autres" : "Mes demandes de décaissement"} count={`${demandes.length} demande${demandes.length === 1 ? "" : "s"}`} style={{ maxWidth: 980 }}
        sub={canSeeOthers ? "Demandes créées par les autres utilisateurs de votre filiale." : "Suivi des demandes créées par votre compte."}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Demandeur / raison</th><th>Montant</th><th>Documents</th><th>Statut</th><th></th></tr></thead>
            <tbody>
              {demandes.length === 0 ? <EmptyRow cols={6}>Aucune demande de décaissement pour l'instant.</EmptyRow> : null}
              {demandes.map((d: any) => (
                <tr key={d.id}>
                  <td className="ref">{d.ref}<div className="rowsub">{d.dateCreation || "—"}</div></td>
                  <td>
                    <div className="rowtitle">{d.nom || "—"}</div>
                    <div className="rowsub">{d.service || ""} · Créée par {d.creePar || "—"}</div>
                    <div className="rowsub" style={{ whiteSpace: "pre-wrap" }}>{d.raison}</div>
                    {d.motifRefus ? <div className="rowsub" style={{ color: "var(--red-dark)" }}>Motif du refus : {d.motifRefus}</div> : null}
                  </td>
                  <td className="amount">{fmtGNF(d.montant)}</td>
                  <td>{(d.piecesJointes || []).length ? (d.piecesJointes as string[]).map((piece, index) => <div key={`${d.id}-pj-${index}`}><PJ value={piece} /></div>) : <span className="rowsub">Aucun</span>}</td>
                  <td>
                    <span className={`tag ${d.statut === "refusee" ? "tag-danger" : d.statut === "decaisse" ? "tag-complete" : "tag-transport"}`}>{STATUTS[d.statut] || d.statut}</span>
                    {d.comptableValidePar ? <div className="rowsub">Comptabilité : {d.comptableValidePar}</div> : null}
                    {d.controleValidePar ? <div className="rowsub">Contrôle : {d.controleValidePar}</div> : null}
                    {d.dgValidePar ? <div className="rowsub">DG/DGA : {d.dgValidePar}</div> : null}
                    {d.decaissePar ? <div className="rowsub">Décaissée par : {d.decaissePar}</div> : null}
                    {d.statut === "decaisse" ? <div className="rowsub">Paiement : {libelleMoyenPaiement(d.moyenPaiement, d.payeParBanque)}</div> : null}
                    {d.statut === "decaisse" && d.payeParBanque && d.referencePaiement ? <div className="rowsub">Référence bancaire : {d.referencePaiement}</div> : null}
                    {d.preuveDecaissement ? <div><PJ value={d.preuveDecaissement} /></div> : null}
                  </td>
                  <td><ActionsDemande demande={d} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

export function ViewNouvelleDemandeDecaissement() {
  return <ViewDemandeDecaissement mode="new" />;
}

export function ViewSuiviDemandesDecaissement() {
  return <ViewDemandeDecaissement mode="others" />;
}
