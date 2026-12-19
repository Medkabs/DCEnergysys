import { Check, Plus, Printer, X } from "lucide-react";
import { getAppConfig } from "@/store/appConfig";
import { DATA, commit, currentFiliale, scoped, useData } from "@/store/data";
import { canPerformAs, currentPerson, currentPersonIdentity, currentProfile, currentRole } from "@/store/session";
import { dbInsert, dbUpdate, insertAvecRefUnique, nextRefFrais } from "@/lib/db";
import { promptDialog, toast } from "@/lib/ui";
import { printHtml } from "@/lib/documents";
import { escapeHtml, fmtGNF, todayISOGuinee, uid } from "@/lib/format";
import { CATEGORIES, CATEGORIES_RESERVEES_ROLE, demandeStatutDetaille, demandeStatutDetailleClass } from "@/lib/statuts";
import { EmptyRow, FileDrop, Panel, TableWrap } from "@/components/kit";
import { PJ } from "@/lib/documents";
import { createDraftStore } from "./draftStore";

/* ---------------------------------------------------------------------- */
/* VUE PARTAGÉE — EXPRESSION DE BESOIN                                      */
/* ---------------------------------------------------------------------- */
function freshEbDraft(): any {
  return {
    categorie: "", typeAchat: "local", urgence: "normal", filiale: "", objet: "", demandeur: "",
    lignes: [{ designation: "", quantite: "" }], dateBesoin: "", pays: "", incoterm: "", devise: "",
    tauxChange: "", montantDevise: "", delaiDouaneEstime: "", transitaire: "", projetRef: "",
    piecesJointes: [] as string[],
    submitting: false, errors: {}, success: null,
  };
}
export let ebDraft: any = freshEbDraft();
const ebStore = createDraftStore();

export function resetEbDraft() { ebDraft = freshEbDraft(); ebStore.notify(); }
export const INCOTERMS = ["EXW", "FOB", "CIF", "CFR", "DAP", "DDP"];

/** Inputs are controlled and write straight into `ebDraft`; kept for parity with the original API. */
export function ebCaptureFields() { return ebDraft; }
function ebInput(key: string, val: any) { ebDraft[key] = val; ebStore.notify(); }
export function ebSetField(key: string, val: any) { ebDraft[key] = val; if (ebDraft.errors[key]) delete ebDraft.errors[key]; ebStore.notify(); }
export function ebAjouterLigne() { ebDraft.lignes.push({ designation: "", quantite: "" }); if (ebDraft.errors.lignes) delete ebDraft.errors.lignes; ebStore.notify(); }
export function ebSupprimerLigne(i: number) { if (ebDraft.lignes.length > 1) ebDraft.lignes.splice(i, 1); ebStore.notify(); }

export async function ebSubmit() {
  const objet = ebDraft.objet.trim();
  const demandeur = ebDraft.demandeur.trim();
  const lignes = ebDraft.lignes.map((l: any) => ({ designation: (l.designation || "").trim(), quantite: (l.quantite || "").trim() })).filter((l: any) => l.designation || l.quantite);
  const dateBesoin = ebDraft.dateBesoin;
  const pays = ebDraft.pays.trim();
  const isIntl = ebDraft.typeAchat === "international";
  const montantRaw = String(ebDraft.montantDevise ?? "").trim();
  const montantSaisi = Number(montantRaw.replace(/\s/g, "").replace(",", "."));
  const deviseSaisie = isIntl ? String(ebDraft.devise || "").trim().toUpperCase() : "GNF";
  const tauxChangeSaisi = isIntl
    ? Number(String(ebDraft.tauxChange ?? "").trim().replace(/\s/g, "").replace(",", "."))
    : 1;
  const montantGNF = montantSaisi * tauxChangeSaisi;

  const errors: any = {};
  if (!objet) errors.objet = true;
  if (!ebDraft.categorie) errors.categorie = true;
  if (!demandeur) errors.demandeur = true;
  if (!lignes.length || lignes.some((l: any) => !l.designation || !l.quantite)) errors.lignes = true;
  if (!dateBesoin) errors.dateBesoin = true;
  const filiale = currentFiliale() || ebDraft.filiale;
  if (!filiale) errors.filiale = true;
  if (isIntl && !pays) errors.pays = true;
  if (!montantRaw || !Number.isFinite(montantSaisi) || montantSaisi <= 0) errors.montantDevise = true;
  if (isIntl && !deviseSaisie) errors.devise = true;
  if (isIntl && (!Number.isFinite(tauxChangeSaisi) || tauxChangeSaisi <= 0)) errors.tauxChange = true;
  if (!Number.isFinite(montantGNF) || montantGNF <= 0) errors.montantDevise = true;

  if (Object.keys(errors).length) {
    ebDraft.errors = errors;
    ebStore.notify();
    return;
  }

  ebDraft.submitting = true; ebStore.notify();
  const directComptable = canPerformAs("projets_marches");
  const titre = objet, service = currentRole().label, urgence = ebDraft.urgence, categorie = ebDraft.categorie;
  const statut = directComptable ? "attente_comptable_pm" : "attente_achats";
  const typeAchat = ebDraft.typeAchat;
  const montant = montantGNF;
  const montantDevise = isIntl ? montantSaisi : null;
  const paysVal = isIntl ? pays : null;
  const incoterm = isIntl ? (ebDraft.incoterm || null) : null;
  const devise = isIntl ? deviseSaisie : null;
  const tauxChange = isIntl ? tauxChangeSaisi : null;
  const delaiDouaneEstime = isIntl ? (ebDraft.delaiDouaneEstime.trim() || `${getAppConfig().delaiDouaneJours || 15} jours`) : null;
  const transitaire = isIntl ? (ebDraft.transitaire.trim() || null) : null;
  // date_creation is a real "date" column for this table: Postgres rejects the French long date.
  const dateCreation = todayISOGuinee(), creePar = currentPerson();
  const createdByProfileId = currentProfile()?.id || null;

  const projetRef = ebDraft.projetRef || null;
  const piecesJointes = (ebDraft.piecesJointes || []).filter(Boolean);
  const { ref, data } = await insertAvecRefUnique("demandes_achat", "DA-2026-", DATA.demandes, (ref) => ({
    ref, titre, service, filiale, demandeur, lignes, date_besoin: dateBesoin, urgence,
    categorie, montant, montant_devise: montantDevise, statut, jours: 0,
    type_achat: typeAchat, pays_fournisseur: paysVal,
    incoterm, devise, taux_change: tauxChange,
    delai_douane_estime: delaiDouaneEstime, transitaire,
    date_creation: dateCreation, cree_par: creePar, projet_ref: projetRef,
    pieces_jointes: piecesJointes.length ? piecesJointes : null,
  }));
  ebDraft.submitting = false;
  if (!ref) { ebStore.notify(); return; }

  const newDemande = {
    id: data ? data.id : uid("d"), ref, titre, service, filiale, demandeur, lignes, dateBesoin, urgence,
    categorie, montant, montantDevise, statut, jours: 0, offreRetenue: null,
    typeAchat, pays: paysVal, incoterm, devise, tauxChange, delaiDouaneEstime, transitaire,
    receptionStatut: null, receptionDate: null, receptionCommentaire: null, economieRealisee: null,
    dateCreation, creePar, createdByProfileId, projetRef, piecesJointes: piecesJointes.length ? piecesJointes : null,
  };
  DATA.demandes.push(newDemande);

  resetEbDraft();
  ebDraft.success = ref;
  toast(directComptable ? `${ref} transmise directement à la Comptabilité.` : `${ref} envoyée à la Direction des Achats — ${filiale}.`);
  ebStore.notify();
  commit();
}

export async function comptableEmettrePaiementPM(demandeId: string) {
  const d = DATA.demandes.find((x: any) => x.id === demandeId);
  if (!d) return;
  const fournisseur = await promptDialog({ title: "Émettre l'autorisation de paiement", label: "Nom du fournisseur / bénéficiaire pour ce paiement :", defaultValue: d.titre });
  if (!fournisseur) return;
  const montantRaw = await promptDialog({ title: "Émettre l'autorisation de paiement", label: "Montant à payer (GNF) :", defaultValue: d.montant ? String(d.montant) : "" });
  if (montantRaw === null) return;
  const montantPM = parseInt((montantRaw || "").replace(/\D/g, ""), 10);
  if (!montantPM) { toast("Montant invalide."); return; }
  const ref = await nextRefFrais("autorisations_paiement", "AP-2026-", DATA.paiements);
  const newPaiement: any = {
    id: uid("p"), ref, dossierRef: d.ref, fournisseur: fournisseur.trim(), filiale: d.filiale, categorie: d.categorie,
    montant: montantPM, statut: "attente_controle_interne", jours: 0, ecart: false, motif: null,
  };
  DATA.paiements.push(newPaiement);
  const prevStatutDemande = d.statut, prevMontantDemande = d.montant;
  d.statut = "transmis_paiement";
  d.montant = montantPM;
  toast(`Autorisation ${ref} émise pour ${d.ref} — transmise au Contrôle Interne pour vérification.`);
  commit();
  dbUpdate("demandes_achat", d.ref, { statut: d.statut, montant: d.montant }).then((ok) => {
    if (!ok) { d.statut = prevStatutDemande; d.montant = prevMontantDemande; toast(`Échec — le passage en paiement de ${d.ref} n'a pas été enregistré, réessaie.`); commit(); }
  });
  dbInsert("autorisations_paiement", {
    ref, dossier_ref: d.ref, fournisseur: newPaiement.fournisseur, filiale: newPaiement.filiale, categorie: newPaiement.categorie,
    montant: newPaiement.montant, statut: "attente_controle_interne", jours: 0, ecart: false,
  }).then((inserted) => {
    if (inserted) { newPaiement.id = inserted.id; commit(); }
    else {
      DATA.paiements = (DATA.paiements || []).filter((x: any) => x !== newPaiement);
      toast(`Échec de l'enregistrement de l'autorisation ${ref} — réessaie d'émettre le paiement pour ${d.ref}.`);
      commit();
    }
  });
}

export function ViewComptable_ebProjetsMarches() {
  const data = useData();
  const list = scoped(data.demandes).filter((d: any) => d.statut === "attente_comptable_pm");
  return (
    <Panel title="Expressions de besoin — Direction Projets & Marchés" count={`${list.length} en attente`}
      sub="Ces demandes sont transmises directement par la Direction Projets & Marchés, sans passer par les Achats.">
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Objet</th><th>Catégorie</th><th>Montant</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={5}>Aucune expression de besoin en attente.</EmptyRow> : null}
            {list.map((d: any) => (
              <tr key={d.id}>
                <td className="ref">{d.ref}</td>
                <td className="rowtitle">{d.titre}</td>
                <td>{d.categorie}</td>
                <td className="amount">{fmtGNF(d.montant)}</td>
                <td><button className="btn gold sm" onClick={() => comptableEmettrePaiementPM(d.id)}>Émettre l'autorisation de paiement</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

const req = (on: any) => (on ? <span style={{ color: "var(--red)" }}>*</span> : null);
const errStyle = (on: any) => (on ? { borderColor: "var(--red)" } : undefined);

export function ViewExpressionBesoin({ showTracking = true }: { showTracking?: boolean } = {}) {
  useData();
  ebStore.use();

  if (ebDraft.success) {
    const ref = ebDraft.success;
    return (
      <div className="panel" style={{ maxWidth: 520 }}>
        <div style={{ textAlign: "center", padding: "14px 10px" }}>
          <div style={{ width: 52, height: 52, borderRadius: "50%", background: "var(--green-bg)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 14px", color: "var(--green-dark)" }}><Check size={24} /></div>
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".05em", color: "var(--text-3)", marginBottom: 6 }}>Demande enregistrée</div>
          <h3 style={{ margin: "0 0 6px" }}>{ref}</h3>
          <div className="rowsub" style={{ marginBottom: 18 }}>Transmise à la Direction des Achats pour validation.</div>
          <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
            <button className="btn ghost" onClick={() => imprimerExpressionBesoin(ref)}>Imprimer la fiche</button>
            <button className="btn gold" onClick={() => resetEbDraft()}>Nouvelle expression de besoin</button>
          </div>
        </div>
      </div>
    );
  }

  const direction = currentRole()?.direction;
  // "divers" only exists to categorise suppliers, not purchase requests.
  const cats = Object.keys(CATEGORIES).filter((k) => k !== "divers" && (!CATEGORIES_RESERVEES_ROLE[k] || CATEGORIES_RESERVEES_ROLE[k] === direction));
  const err = ebDraft.errors || {};
  const suiviMode: ExpressionTrackingMode = ["comptable", "dg", "dga", "administrateur", "achats"].includes(currentRole()?.key || "")
    ? "all"
    : "mine";
  const tauxPreview = Number(String(ebDraft.tauxChange ?? "").trim().replace(/\s/g, "").replace(",", "."));
  const tauxPreviewValide =
    !!ebDraft.devise?.trim() &&
    Number.isFinite(tauxPreview) &&
    tauxPreview > 0;
  const montantDevisePreview = Number(String(ebDraft.montantDevise ?? "").trim().replace(/\s/g, "").replace(",", "."));
  const montantGnfPreview = montantDevisePreview * tauxPreview;
  const montantGnfPreviewValide =
    Number.isFinite(montantDevisePreview) &&
    montantDevisePreview > 0 &&
    tauxPreviewValide &&
    Number.isFinite(montantGnfPreview) &&
    montantGnfPreview > 0;

  return (
    <>
      <div className="panel" style={{ maxWidth: 640 }}>
        <div className="panel-head"><h3>Expression de besoin</h3></div>
        <div className="rowsub" style={{ marginBottom: 16 }}>Soumettez un besoin d'achat — il sera transmis à la Direction des Achats de l'activité concernée pour validation.</div>

        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Service demandeur</div>
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--navy-800)" }}>{currentRole()?.label}</div>
        </div>

        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Identité du demandeur {req(err.demandeur)}</div>
          <input type="text" className="field-input" style={errStyle(err.demandeur)} placeholder="Nom et prénom" value={ebDraft.demandeur || ""} onChange={(e) => ebInput("demandeur", e.target.value)} />
        </div>

        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Activité</div>
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--navy-800)" }}>{currentFiliale()}</div>
        </div>

        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Objet de la demande {req(err.objet)}</div>
          <input type="text" className="field-input" style={errStyle(err.objet)} placeholder="Ex : Renouvellement licences bureautiques" value={ebDraft.objet || ""} onChange={(e) => ebInput("objet", e.target.value)} />
        </div>

        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Catégorie de charge {req(err.categorie)}</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {cats.map((k) => (
              <button key={k} type="button" className={`btn ${ebDraft.categorie === k ? "gold" : "ghost"} sm`} onClick={() => ebSetField("categorie", k)}>{CATEGORIES[k].label}</button>
            ))}
          </div>
        </div>

        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Type d'achat</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className={`btn ${ebDraft.typeAchat === "local" ? "gold" : "ghost"} sm`} onClick={() => ebSetField("typeAchat", "local")}>Local</button>
            <button type="button" className={`btn ${ebDraft.typeAchat === "international" ? "gold" : "ghost"} sm`} onClick={() => ebSetField("typeAchat", "international")}>International</button>
          </div>
        </div>

        {ebDraft.typeAchat === "international" ? (
          <>
            <div style={{ marginBottom: 14 }}>
              <div className="field-label">Pays fournisseur {req(err.pays)}</div>
              <input type="text" className="field-input" style={errStyle(err.pays)} placeholder="Ex : Chine" value={ebDraft.pays || ""} onChange={(e) => ebInput("pays", e.target.value)} />
            </div>
            <div style={{ marginBottom: 14 }}>
              <div className="field-label">Incoterm</div>
              <select className="field-input" value={ebDraft.incoterm || ""} onChange={(e) => ebSetField("incoterm", e.target.value)}>
                <option value="">Non défini</option>
                {INCOTERMS.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div className="r-grid" style={{ gap: 12, marginBottom: 14 }}>
              <div>
                <div className="field-label">Devise étrangère {req(err.devise)}</div>
                <input
                  type="text"
                  className="field-input"
                  style={errStyle(err.devise)}
                  placeholder="Ex : USD, EUR, CNY"
                  value={ebDraft.devise || ""}
                  onChange={(e) => ebSetField("devise", e.target.value.toUpperCase())}
                />
                {err.devise ? (
                  <div style={{ color: "var(--red)", fontSize: 12, marginTop: 5 }}>
                    Veuillez renseigner la devise avant de continuer.
                  </div>
                ) : null}
              </div>
              <div>
                <div className="field-label">Taux de change (GNF) {req(err.tauxChange)}</div>
                <input
                  type="number"
                  className="field-input"
                  style={errStyle(err.tauxChange)}
                  placeholder="Ex : 10400"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={ebDraft.tauxChange || ""}
                  onChange={(e) => ebSetField("tauxChange", e.target.value)}
                />
                {err.tauxChange ? (
                  <div style={{ color: "var(--red)", fontSize: 12, marginTop: 5 }}>
                    Veuillez renseigner un taux de change numérique supérieur à zéro.
                  </div>
                ) : null}
              </div>
            </div>
            <div
              style={{
                marginBottom: 14,
                padding: "10px 12px",
                background: "var(--gray-50)",
                borderRadius: 8,
                fontSize: 13,
              }}
            >
              <div className="field-label">Aperçu du taux de change</div>
              {tauxPreviewValide ? (
                <strong>
                  1 {ebDraft.devise.trim().toUpperCase()} ={" "}
                  {new Intl.NumberFormat("fr-FR", {
                    maximumFractionDigits: 6,
                  }).format(tauxPreview)} GNF
                </strong>
              ) : (
                <span className="rowsub">
                  Renseignez la devise et le taux numérique pour afficher l'équivalence.
                </span>
              )}
            </div>
            <div className="r-grid" style={{ gap: 12, marginBottom: 14 }}>
              <div>
                <div className="field-label">Délai douane estimé</div>
                <input type="text" className="field-input" placeholder="Ex : 15 jours" value={ebDraft.delaiDouaneEstime || ""} onChange={(e) => ebInput("delaiDouaneEstime", e.target.value)} />
              </div>
              <div>
                <div className="field-label">Transitaire assigné</div>
                <input type="text" className="field-input" placeholder="Nom du transitaire / agent en douane" value={ebDraft.transitaire || ""} onChange={(e) => ebInput("transitaire", e.target.value)} />
              </div>
            </div>
          </>
        ) : null}

        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Désignation et quantité {req(err.lignes)}</div>
          <div className="rowsub" style={{ marginBottom: 8 }}>Une ligne par article ou prestation — comme sur le formulaire papier.</div>
          <TableWrap>
            <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 8 }}>
              <thead><tr>
                <th style={{ width: "10%" }}>N°</th><th style={{ width: "60%" }}>Désignation</th><th style={{ width: "22%" }}>Quantité</th><th style={{ width: "8%" }}></th>
              </tr></thead>
              <tbody>
                {ebDraft.lignes.map((l: any, i: number) => (
                  <tr key={i}>
                    <td className="rowsub" style={{ textAlign: "center" }}>{String(i + 1).padStart(2, "0")}</td>
                    <td><input type="text" className="field-input" style={errStyle(err.lignes)} placeholder="Ex : Avance sur commission..." value={l.designation || ""} onChange={(e) => { l.designation = e.target.value; ebStore.notify(); }} /></td>
                    <td><input type="text" className="field-input" style={errStyle(err.lignes)} placeholder="Ex : 10 unités" value={l.quantite || ""} onChange={(e) => { l.quantite = e.target.value; ebStore.notify(); }} /></td>
                    <td style={{ textAlign: "center" }}>{ebDraft.lignes.length > 1 ? <button type="button" className="btn ghost sm" onClick={() => ebSupprimerLigne(i)} title="Supprimer la ligne"><X size={14} /></button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <button type="button" className="btn ghost sm" onClick={ebAjouterLigne}><Plus size={14} /> Ajouter une ligne</button>
        </div>

        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Besoin pour le {req(err.dateBesoin)}</div>
          <input type="date" className="field-input" style={errStyle(err.dateBesoin)} value={ebDraft.dateBesoin || ""} onChange={(e) => ebInput("dateBesoin", e.target.value)} />
        </div>
        {ebDraft.typeAchat === "international" ? (
          <div style={{ marginBottom: 14 }}>
            <div className="field-label">Montant estimatif dans la devise fournisseur {req(err.montantDevise)}</div>
            <input
              type="text"
              inputMode="decimal"
              className="field-input"
              style={errStyle(err.montantDevise)}
              placeholder="Ex : 1 250,50"
              value={ebDraft.montantDevise || ""}
              onChange={(e) => ebSetField("montantDevise", e.target.value)}
            />
            {err.montantDevise ? (
              <div style={{ color: "var(--red)", fontSize: 12, marginTop: 5 }}>
                Veuillez renseigner un montant numérique supérieur à zéro.
              </div>
            ) : null}
            <div style={{ marginTop: 10, padding: "10px 12px", background: "var(--gray-50)", borderRadius: 8, fontSize: 13 }}>
              <div className="field-label">Équivalent estimatif en GNF</div>
              {montantGnfPreviewValide ? (
                <strong>
                  {new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(montantGnfPreview)} GNF
                </strong>
              ) : (
                <span className="rowsub">Renseignez le montant, la devise et le taux pour afficher l'équivalent en GNF.</span>
              )}
            </div>
          </div>
        ) : (
          <div style={{ marginBottom: 14 }}>
            <div className="field-label">Montant estimatif (GNF) {req(err.montantDevise)}</div>
            <input
              type="text"
              inputMode="decimal"
              className="field-input"
              style={errStyle(err.montantDevise)}
              placeholder="Ex : 10 400 000"
              value={ebDraft.montantDevise || ""}
              onChange={(e) => ebSetField("montantDevise", e.target.value)}
            />
            {err.montantDevise ? (
              <div style={{ color: "var(--red)", fontSize: 12, marginTop: 5 }}>
                Veuillez renseigner un montant numérique supérieur à zéro.
              </div>
            ) : null}
          </div>
        )}

        <div style={{ marginBottom: 14 }}>
          <div className="field-label">Documents justificatifs <span className="rowsub">(optionnel)</span></div>
          <div className="rowsub" style={{ marginBottom: 8 }}>Devis, cahier des charges, photos, ou tout autre document utile — aucun fichier n'est obligatoire.</div>
          {(ebDraft.piecesJointes || []).length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 8 }}>
              {ebDraft.piecesJointes.map((piece: string, i: number) => (
                <div key={`${i}-${piece}`} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <PJ value={piece} />
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() => {
                      ebDraft.piecesJointes = (ebDraft.piecesJointes || []).filter((_: string, idx: number) => idx !== i);
                      ebStore.notify();
                    }}
                  >
                    Retirer
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          <FileDrop
            folder="expressions-besoin"
            label="Joindre un document (PDF, Word, Excel, photo…)"
            onChange={(stored) => {
              if (!stored) return;
              ebDraft.piecesJointes = [...(ebDraft.piecesJointes || []), stored];
              ebStore.notify();
            }}
          />
        </div>

        <div style={{ marginBottom: 18 }}>
          <div className="field-label">Niveau d'urgence</div>
          <div style={{ display: "flex", gap: 8 }}>
            {["normal", "urgent", "critique"].map((u) => (
              <button key={u} type="button" className={`btn ${ebDraft.urgence === u ? "gold" : "ghost"} sm`} onClick={() => ebSetField("urgence", u)}>{u.charAt(0).toUpperCase() + u.slice(1)}</button>
            ))}
          </div>
        </div>

        <button className="btn gold" disabled={ebDraft.submitting} onClick={ebSubmit}>{ebDraft.submitting ? "Envoi en cours..." : "Soumettre la demande"}</button>
      </div>
      {showTracking ? suiviExpressionBesoinPanel(suiviMode) : null}
    </>
  );
}

export function ViewSuiviExpressionBesoin() {
  useData();
  return suiviExpressionBesoinPanel();
}

export function ViewMesExpressionsBesoin() {
  useData();
  return suiviExpressionBesoinPanel("mine");
}

export function ViewAutresExpressionsBesoin() {
  useData();
  return suiviExpressionBesoinPanel("others");
}

type ExpressionTrackingMode = "all" | "mine" | "others";

export function suiviExpressionBesoinPanel(mode: ExpressionTrackingMode = "all") {
  const profileId = currentProfile()?.id || "";
  const person = currentPersonIdentity().trim().toLowerCase();
  const list = scoped(DATA.demandes || [])
    .filter((d: any) => {
      if (mode === "all") return true;
      const mine = Boolean(
        profileId && d.createdByProfileId
          ? d.createdByProfileId === profileId
          : person && String(d.creePar || "").trim().toLowerCase() === person
      );
      return mode === "mine" ? mine : !mine;
    })
    .slice()
    .sort((a: any, b: any) => (b.dateCreation || "").localeCompare(a.dateCreation || ""))
    .slice(0, 25);
  const title = mode === "mine" ? "Mes expressions de besoin" : "Suivi des expressions de besoin";
  const subtitle = mode === "mine"
    ? "Traçabilité des demandes créées par votre compte."
    : mode === "others"
      ? "Suivi des demandes créées par les autres demandeurs."
      : "Traçabilité des demandes émises — référence, date d'émission et filiale d'origine.";
  const emptyMessage = mode === "mine"
    ? "Vous n'avez pas encore créé d'expression de besoin."
    : mode === "others"
      ? "Aucune expression de besoin créée par un autre demandeur."
      : "Aucune expression de besoin pour l'instant.";
  return (
    <Panel title={title} count={`${list.length} récentes`} style={{ maxWidth: 640 }} sub={subtitle}>
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Objet</th><th>Filiale</th><th>Date d'émission</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={6}>{emptyMessage}</EmptyRow> : null}
            {list.map((d: any) => (
              <tr key={d.id}>
                <td className="ref">{d.ref}</td>
                <td>
                  <div className="rowtitle">{d.titre}</div>
                  <div className="rowsub">{d.service} — {d.demandeur || ""}</div>
                  {mode === "others" ? <div className="rowsub">Créée par : {d.creePar || "—"}</div> : null}
                  {(d.piecesJointes || []).length > 0 ? (
                    <div className="rowsub" style={{ marginTop: 4, display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {(d.piecesJointes as string[]).map((piece, i) => <PJ key={`${d.id}-pj-${i}`} value={piece} />)}
                    </div>
                  ) : null}
                </td>
                <td><span className="tag tag-neutral">{d.filiale || "—"}</span></td>
                <td className="rowsub">{d.dateCreation || d.dateBesoin || "—"}</td>
                <td><span className={`tag ${demandeStatutDetailleClass(d)}`}>{demandeStatutDetaille(d)}</span></td>
                <td><button className="btn ghost sm" onClick={() => imprimerExpressionBesoin(d.ref)}><Printer size={14} /> Imprimer</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export function imprimerExpressionBesoin(ref: string) {
  const d = (DATA.demandes || []).find((x: any) => x.ref === ref);
  if (!d) return;
  const e = escapeHtml;
  const lignes = (d.lignes && d.lignes.length) ? d.lignes : [{ designation: d.titre || "", quantite: "" }];
  const lignesAffichees = lignes.slice();
  while (lignesAffichees.length < 8) lignesAffichees.push({ designation: "", quantite: "" });
  const corps = `
    <div style="text-align:center;background:#1a2133;color:#fff;font-weight:700;font-size:13px;padding:6px;margin-bottom:14px;letter-spacing:.03em;">
      FORMULAIRE D'EXPRESSION DES BESOINS &nbsp;&nbsp;N° ${e(d.ref)}
    </div>
    <table style="width:100%;border-collapse:collapse;font-size:11.5px;margin-bottom:14px;">
      <tr>
        <td style="border:1px solid #333;padding:6px 8px;width:30%;"><b>DATE DE LA DEMANDE :</b></td>
        <td style="border:1px solid #333;padding:6px 8px;width:35%;">${e(d.dateBesoin || DATA.today || "")}</td>
        <td rowspan="2" style="border:1px solid #333;padding:6px 8px;width:35%;vertical-align:top;"><b>Observations</b><br/>${(d.urgence || "").toUpperCase() !== "NORMAL" && d.urgence ? `Urgence : ${e(d.urgence)}` : ""}</td>
      </tr>
      <tr>
        <td style="border:1px solid #333;padding:6px 8px;"><b>IDENTITE DU DEMANDEUR :</b></td>
        <td style="border:1px solid #333;padding:6px 8px;">${e(d.demandeur || "")}</td>
      </tr>
      <tr>
        <td style="border:1px solid #333;padding:6px 8px;"><b>ACTIVITÉ :</b></td>
        <td style="border:1px solid #333;padding:6px 8px;" colspan="2">${e(d.filiale || "")} — ${e(d.titre || "")}</td>
      </tr>
    </table>
    <table style="width:100%;border-collapse:collapse;font-size:11.5px;margin-bottom:14px;">
      <tr style="background:#f2f2f2;">
        <td style="border:1px solid #333;padding:6px 8px;width:10%;text-align:center;"><b>N°</b></td>
        <td style="border:1px solid #333;padding:6px 8px;width:65%;"><b>Désignation</b></td>
        <td style="border:1px solid #333;padding:6px 8px;width:25%;text-align:center;"><b>Quantité</b></td>
      </tr>
      ${lignesAffichees.map((l: any, i: number) => `
      <tr>
        <td style="border:1px solid #333;padding:6px 8px;text-align:center;height:22px;">${l.designation ? String(i + 1).padStart(2, "0") : ""}</td>
        <td style="border:1px solid #333;padding:6px 8px;">${e(l.designation || "")}</td>
        <td style="border:1px solid #333;padding:6px 8px;text-align:center;">${e(l.quantite || "")}</td>
      </tr>`).join("")}
    </table>
    ${(d.piecesJointes || []).length ? `
    <div style="font-size:11.5px;margin-bottom:10px;"><b>Documents joints :</b> ${(d.piecesJointes as string[]).map((p) => {
      try { const o = typeof p === "string" ? JSON.parse(p) : p; return e(o?.name || "Document"); } catch { return e(String(p)); }
    }).join(", ")}</div>` : ""}
    <div style="font-style:italic;font-size:10.5px;margin-bottom:6px;">Obligatoire</div>
    <table style="width:100%;border-collapse:collapse;font-size:11.5px;margin-bottom:18px;">
      <tr>
        <td style="border:1px solid #333;padding:6px 8px;width:70%;"><b>Date de livraison souhaitée :</b></td>
        <td style="border:1px solid #333;padding:6px 8px;width:30%;text-align:center;" rowspan="4"><b>STATUT</b></td>
      </tr>
      <tr><td style="border:1px solid #333;padding:6px 8px;"><b>Adresse de livraison :</b></td></tr>
      <tr><td style="border:1px solid #333;padding:6px 8px;"><b>Contact du livreur :</b></td></tr>
      <tr><td style="border:1px solid #333;padding:6px 8px;"><b>Contact lieu de livraison :</b></td></tr>
    </table>
    <table style="width:100%;border-collapse:collapse;font-size:11.5px;">
      <tr style="background:#f2f2f2;">
        <td style="border:1px solid #333;padding:6px 8px;width:34%;text-align:center;"><b>Signature du responsable de service</b></td>
        <td style="border:1px solid #333;padding:6px 8px;width:34%;text-align:center;"><b>Signature du directeur des achats (DA)</b></td>
        <td style="border:1px solid #333;padding:6px 8px;width:32%;text-align:center;"><b>Approbation Direction DG/DGA</b></td>
      </tr>
      <tr>
        <td style="border:1px solid #333;padding:6px 8px;height:70px;"></td>
        <td style="border:1px solid #333;padding:6px 8px;"></td>
        <td style="border:1px solid #333;padding:0;">
          <table style="width:100%;height:100%;border-collapse:collapse;font-size:11px;">
            <tr><td style="border-bottom:1px solid #333;padding:4px 8px;width:20%;"></td><td style="border-bottom:1px solid #333;padding:4px 8px;">Demande acceptée</td></tr>
            <tr><td style="padding:4px 8px;"></td><td style="padding:4px 8px;">Demande refusée</td></tr>
          </table>
        </td>
      </tr>
    </table>`;
  printHtml(`
    <html><head><meta charset="utf-8"><title>${e(d.ref)}</title><style>
      @page { size: A4; margin: 0; }
      body{font-family:Arial,Helvetica,sans-serif;margin:0;color:#1a2133;}
      .gapd-page{position:relative;width:210mm;min-height:297mm;overflow:hidden;}
      .gapd-content{position:relative;z-index:1;padding:20mm 16mm 0 16mm;}
    </style></head><body onload="window.print()">
      <div class="gapd-page">
        <div class="gapd-content">${corps}</div>
      </div>
    </body></html>`);
}
