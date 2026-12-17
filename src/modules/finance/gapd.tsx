import { useState } from "react";
import { Plus, Printer } from "lucide-react";
import { DATA, commit, useData } from "@/store/data";
import { currentPerson } from "@/store/session";
import { dbInsert, dbUpdate, nextRefFrais, sb } from "@/lib/db";
import { toast, openModal, closeModal, Modal, confirmerSuppression, openErrorBanner } from "@/lib/ui";
import { PJ, printHtml } from "@/lib/documents";
import { fmtGNF, fmtLitres, montantEnLettres, escapeHtml } from "@/lib/format";
import { Tag, TONES } from "@/lib/statuts";
import { letterheadAbsoluteUrl } from "@/lib/config";
import { Panel, EmptyRow, Field, Grid, FileDrop, TableWrap, AsyncButton } from "@/components/kit";
import { financeSupprimerDeCollection } from "./helpers";

const keyOf = (g: any) => g.id || g.ref;

/* ---------------------------------------------------------------------- */
/* Contrôle Interne — validation GAPD                                       */
/* ---------------------------------------------------------------------- */
export function ViewControle_gapd() {
  const data = useData();
  const dossiers = data.gapd || [];

  const list = dossiers.filter(
    (g: any) =>
      g.lettreStatut === "signee" &&
      g.controleStatut === "attente"
  );

  const traitees = dossiers
    .filter((g: any) =>
      ["valide", "rejete"].includes(g.controleStatut)
    )
    .sort(
      (a: any, b: any) =>
        new Date(b.controleValideLe || 0).getTime() -
        new Date(a.controleValideLe || 0).getTime(),
    );

  return (
    <>
      <Panel
        title="GAPD à valider"
        count={`${list.length} en attente`}
        sub="Dossiers signés par le Directeur Général, en attente de décision du Contrôle Interne."
      >
        <TableWrap>
          <table>
            <thead>
              <tr>
                <th>Référence</th>
                <th>Produit</th>
                <th>Facture SONAP</th>
                <th>Quantité garantie</th>
                <th>Restant garanti</th>
                <th>Montant</th>
                <th>Signé par le DG</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {list.length === 0 ? (
                <EmptyRow cols={8}>
                  Aucun dossier GAPD en attente de validation.
                </EmptyRow>
              ) : null}
              {list.map((g: any) => {
                const restant =
                  (g.quantiteLitres || 0) -
                  (g.quantiteMiseADispositionCumulee || 0);

                return (
                  <tr key={keyOf(g)}>
                    <td className="ref">{g.ref}</td>
                    <td>{g.typeProduit || "—"}</td>
                    <td className="rowsub">
                      {g.factureSonapRef || "—"}
                    </td>
                    <td className="amount">
                      {fmtLitres(g.quantiteLitres || 0)}
                    </td>
                    <td className="amount">
                      {restant > 0 ? fmtLitres(restant) : "Soldé"}
                    </td>
                    <td className="amount">
                      {fmtGNF(g.montant)}
                    </td>
                    <td>{g.dgSignePar || "—"}</td>
                    <td>
                      <button
                        className="btn gold sm"
                        onClick={() => void controleValiderGapd(g.id)}
                      >
                        Valider
                      </button>{" "}
                      <button
                        className="btn danger sm"
                        onClick={() => void controleRejeterGapd(g.id)}
                      >
                        Rejeter
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel
        title="Historique des validations GAPD"
        count={`${traitees.length} dossier(s) traité(s)`}
      >
        <TableWrap>
          <table>
            <thead>
              <tr>
                <th>Référence</th>
                <th>Produit</th>
                <th>Décision</th>
                <th>Date</th>
                <th>Traité par</th>
              </tr>
            </thead>
            <tbody>
              {traitees.length === 0 ? (
                <EmptyRow cols={5}>
                  Aucun dossier GAPD traité.
                </EmptyRow>
              ) : null}
              {traitees.map((g: any) => (
                <tr key={keyOf(g)}>
                  <td className="ref">{g.ref}</td>
                  <td>{g.typeProduit || "—"}</td>
                  <td>
                    {g.controleStatut === "valide" ? (
                      <Tag {...TONES.green}>Validée</Tag>
                    ) : (
                      <Tag {...TONES.red}>Rejetée</Tag>
                    )}
                  </td>
                  <td className="rowsub">
                    {g.controleValideLe
                      ? new Date(g.controleValideLe).toLocaleString("fr-FR")
                      : "—"}
                  </td>
                  <td>{g.controleValidePar || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

/* ---------------------------------------------------------------------- */
/* Comptabilité — gestion GAPD                                              */
/* ---------------------------------------------------------------------- */
export function ViewComptable_gapd() {
  const data = useData();
  const list = data.gapd || [];
  return (
    <Panel
      title="Gestion GAPD — Garanties autonomes de paiement différé"
      actions={<button className="btn gold sm" onClick={() => openGapdModal()}><Plus size={14} /> Nouveau dossier GAPD</button>}
    >
      <TableWrap>
        <table>
          <thead><tr><th>Référence</th><th>Produit</th><th>Facture SONAP</th><th>Quantité garantie</th><th>Mise à disposition</th><th>Restant garanti</th><th>Montant</th><th>Statut lettre</th><th></th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={10}>Aucun dossier GAPD enregistré.</EmptyRow> : null}
            {list.map((g: any) => {
              const restant = (g.quantiteLitres || 0) - (g.quantiteMiseADispositionCumulee || 0);
              return (
                <tr key={keyOf(g)}>
                  <td className="ref">{g.ref}</td>
                  <td>{g.typeProduit ? <span className="tag tag-neutral">{g.typeProduit}</span> : "—"}</td>
                  <td>{g.factureSonapRef}{g.pieceJointe ? <div className="rowsub"><PJ value={g.pieceJointe} /></div> : null}</td>
                  <td className="amount">{fmtLitres(g.quantiteLitres || 0)}</td>
                  <td className="amount">{fmtLitres(g.quantiteMiseADispositionCumulee || 0)}</td>
                  <td className="amount">
                    {restant > 0
                      ? <span style={{ color: "var(--gold-dark)", fontWeight: 700 }}>{fmtLitres(restant)}</span>
                      : <Tag {...TONES.green}>Soldé</Tag>}
                  </td>
                  <td className="amount">{fmtGNF(g.montant)}</td>
                  <td>{gapdLettreBadge(g)}</td>
                  <td>{gapdRowAction(g)}</td>
                  <td><button className="btn danger sm" onClick={() => supprimerGapd(keyOf(g))}>Supprimer</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export function supprimerGapd(idOrRef: string) {
  const g = findGapd(idOrRef);
  if (!g) return;
  confirmerSuppression(`Supprimer le dossier « ${g.ref} » ?`, "", () => {
    financeSupprimerDeCollection("gapd", idOrRef, { label: `Dossier ${g.ref}`, dbTable: "gapd_dossiers", dbRefField: "ref", dbRefCol: "ref" });
  });
}

export function gapdLettreBadge(g: any) {
  const s = g.lettreStatut || "non_redigee";
  if (s === "non_redigee") return <span className="tag tag-neutral">Lettre non rédigée</span>;
  if (s === "attente_signature_dg") return <Tag {...TONES.blue}>En attente signature DG</Tag>;
  return <Tag {...TONES.green}>Signée &amp; archivée</Tag>;
}

export function gapdRowAction(g: any) {
  const s = g.lettreStatut || "non_redigee";
  const k = keyOf(g);
  if (s === "non_redigee") return <button className="btn gold sm" onClick={() => openGapdLettreModal(k)}>Rédiger &amp; envoyer</button>;
  if (s === "attente_signature_dg") return (
    <>
      <button className="btn ghost sm" onClick={() => openGapdLettreModal(k, true)}>Aperçu</button>{" "}
      <button className="btn ghost sm" onClick={() => gapdAnnulerValidation(k)}>Annuler l'envoi</button>
    </>
  );
  return (
    <>
      <button className="btn ghost sm" onClick={() => openGapdLettreDocument(k)}><Printer size={14} /> Voir / imprimer (2 ex.)</button>{" "}
      <button className="btn ghost sm" onClick={() => gapdAnnulerValidation(k)}>Annuler la signature</button>
    </>
  );
}

function GapdAnnulerModal({ idOrRef }: { idOrRef: string }) {
  const g = findGapd(idOrRef);
  if (!g) return null;
  const etaitSignee = g.lettreStatut === "signee";
  return (
    <Modal
      title={`${etaitSignee ? "Annuler la signature" : "Annuler l'envoi au DG"} — ${g.ref}`}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn danger" onClick={async () => { closeModal(); await gapdReinitialiser(idOrRef); }}>Oui, réinitialiser le dossier</button>
      </>}
    >
      <div className="rowsub" style={{ margin: "10px 0 16px" }}>
        {etaitSignee
          ? "Le dossier repasse au statut « Lettre non rédigée ». La signature électronique du DG, le code de confirmation et la date d'envoi sont effacés. Il faudra refaire le circuit complet : rédaction, envoi au DG, puis signature du DG."
          : "Le dossier repasse au statut « Lettre non rédigée ». La date d'envoi au DG est effacée."}
      </div>
    </Modal>
  );
}

export function gapdAnnulerValidation(idOrRef: string) {
  const g = findGapd(idOrRef);
  if (!g) return;
  openModal(<GapdAnnulerModal idOrRef={idOrRef} />);
}

export async function gapdReinitialiser(idOrRef: string) {
  const g = findGapd(idOrRef);
  if (!g) return;
  const ok = await dbUpdate("gapd_dossiers", g.ref, {
    lettre_statut: "non_redigee",
    date_envoi_dg: null,
    dg_signe_par: null,
    dg_signe_le: null,
    dg_code: null,
    controle_statut: "attente",
    controle_valide_par: null,
    controle_valide_le: null,
  });
  if (!ok) {
    openErrorBanner(`Échec de la réinitialisation pour ${g.ref}. Rien n'a été modifié — ouvrez la console du navigateur (F12) pour voir le message d'erreur exact.`);
    return;
  }
  g.lettreStatut = "non_redigee";
  g.dateEnvoiDG = null;
  g.dgSignePar = null;
  g.dgSigneLe = null;
  g.dgCode = null;
  g.controleStatut = "attente";
  g.controleValidePar = null;
  g.controleValideLe = null;
  toast(`Dossier ${g.ref} réinitialisé — statut « Lettre non rédigée ». Tu peux refaire l'envoi au DG.`);
  commit();
}

export function findGapd(idOrRef: string): any {
  return (DATA.gapd || []).find((x: any) => (x.id && x.id === idOrRef) || x.ref === idOrRef);
}

/* ---- Corps du courrier GAPD, fidèle au modèle DC Energy (HTML) ---- */
export function gapdLettreCorps(g: any): string {
  const e = escapeHtml;
  const montantMots = montantEnLettres(g.montant);
  const produit = e((g.typeProduit || "").toLowerCase());
  return `
    <p><b>Conakry, le ${e(String(DATA.today || "").replace(/^\S+\s/, ""))}</b></p>
    <p><b>À l'attention de :</b><br/><b>Le Directeur Général ${e(g.banqueEmettrice)}</b></p>
    <p><b>Objet :</b> Demande d'émission d'une Garantie de Paiement à Première Demande (GAPD)</p>
    <p><b>Monsieur le Directeur Général,</b></p>
    <p>Par la présente, nous sollicitons l'émission d'une Garantie de Paiement à Première Demande (GAPD) en faveur de la <b>Société Nationale des Pétroles (SONAP)</b> pour un montant de <b>${fmtGNF(g.montant)}</b>, afin de couvrir une commande de <b>${produit}</b> effectuée auprès de ladite société.</p>
    <p>Cette garantie sera adossée au compte bancaire de <b>${e(g.titulaireCompte)}</b>, titulaire du compte n° <b>${e(g.numeroCompte)}</b> ouvert dans votre établissement.</p>
    <p><b>Détails de la garantie demandée :</b></p>
    <ul>
      <li><b>Bénéficiaire :</b> Société Nationale des Pétroles (SONAP)</li>
      <li><b>Banque bénéficiaire :</b> ${e(g.banqueBeneficiaire)}</li>
      <li><b>Montant :</b> ${fmtGNF(g.montant)} (${montantMots})</li>
      <li><b>Objet :</b> Garantie de paiement pour commande de ${produit} auprès de SONAP — Réf. facture ${e(g.factureSonapRef)}</li>
      <li><b>Durée :</b> ${e(g.duree)}</li>
      <li><b>Compte adossé :</b> Compte de ${e(g.titulaireCompte)}, domicilié chez ${e(g.banqueEmettrice)}</li>
    </ul>
    <p>Nous vous prions de bien vouloir procéder à l'émission de cette garantie dans les meilleurs délais et de nous transmettre les conditions générales ainsi que les frais y afférents pour validation.</p>
    <p>Dans l'attente de votre retour, nous restons à votre disposition pour toute information complémentaire ou document requis pour la finalisation de cette opération.</p>
    <p>Je vous prie d'agréer, Monsieur le Directeur Général, l'expression de mes salutations distinguées.</p>
  `;
}

const lettreBoxStyle = (maxHeight: number, fontSize: number) => ({
  maxHeight, overflowY: "auto" as const, border: "1px solid var(--gray-100)", borderRadius: 8, padding: "14px 16px",
  marginBottom: 14, background: "var(--gray-50)", fontSize, lineHeight: 1.6, color: "var(--text-1)",
});

function GapdLettreModal({ idOrRef, readOnly }: { idOrRef: string; readOnly?: boolean }) {
  useData();
  const g = findGapd(idOrRef);
  if (!g) return null;
  return (
    <Modal
      width={600}
      title={`${readOnly ? "Aperçu" : "Rédiger"} la demande GAPD — ${g.ref}`}
      sub={`${g.banqueEmettrice} · ${fmtGNF(g.montant)}`}
      footer={readOnly
        ? <button className="btn ghost" onClick={closeModal}>Fermer</button>
        : <>
          <button className="btn ghost" onClick={closeModal}>Annuler</button>
          <AsyncButton className="btn gold" busyLabel="Envoi en cours..." onClick={() => gapdEnvoyerAuDG(idOrRef)}>Envoyer au DG pour signature</AsyncButton>
        </>}
    >
      <div style={lettreBoxStyle(360, 12.5)} dangerouslySetInnerHTML={{ __html: gapdLettreCorps(g) }} />
      {readOnly
        ? <div className="rowsub">Cette demande a déjà été transmise au Directeur Général pour signature électronique.</div>
        : <div className="rowsub" style={{ marginBottom: 10 }}>Vérifiez le contenu ci-dessus (généré à partir du dossier). Une fois envoyée, la demande est transmise au Directeur Général en PDF pour signature électronique.</div>}
    </Modal>
  );
}

export function openGapdLettreModal(idOrRef: string, readOnly?: boolean) {
  if (!findGapd(idOrRef)) return;
  openModal(<GapdLettreModal idOrRef={idOrRef} readOnly={readOnly} />);
}

export async function gapdEnvoyerAuDG(idOrRef: string) {
  const g = findGapd(idOrRef);
  if (!g) return;
  const dateEnvoiDG = DATA.today;
  const ok = await dbUpdate("gapd_dossiers", g.ref, { lettre_statut: "attente_signature_dg", date_envoi_dg: dateEnvoiDG });
  if (!ok) {
    openErrorBanner(`Échec de l'enregistrement pour ${g.ref}. Rien n'a été transmis — ouvrez la console du navigateur (F12) pour voir le message d'erreur exact, ou vérifiez la table "gapd_dossiers" et sa policy RLS.`);
    return;
  }
  g.lettreStatut = "attente_signature_dg";
  g.dateEnvoiDG = dateEnvoiDG;
  closeModal();
  toast(`Demande GAPD ${g.ref} transmise et confirmée en base — en attente de signature du Directeur Général.`);
  commit();
}

/* ---------------------------------------------------------------------- */
/* DG — signature de la demande GAPD (code de confirmation)                 */
/* ---------------------------------------------------------------------- */
export function ViewDG_gapdSignature() {
  const data = useData();
  const list = (data.gapd || []).filter((g: any) => g.lettreStatut === "attente_signature_dg");
  const signes = (data.gapd || []).filter((g: any) => g.lettreStatut === "signee");
  return (
    <>
      <Panel title="Demandes GAPD à signer" count={`${list.length} demande${list.length > 1 ? "s" : ""} en attente`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Banque</th><th>Montant</th><th>Envoyée le</th><th></th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={5}>Aucune demande GAPD en attente de signature.</EmptyRow> : null}
              {list.map((g: any) => (
                <tr key={keyOf(g)}>
                  <td className="ref">{g.ref}</td>
                  <td className="rowtitle">{g.banqueEmettrice}</td>
                  <td className="amount">{fmtGNF(g.montant)}</td>
                  <td className="rowsub">{g.dateEnvoiDG}</td>
                  <td><button className="btn gold sm" onClick={() => openGapdSignatureModal(keyOf(g))}>Examiner &amp; signer</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Demandes signées & archivées" count={`${signes.length} demande${signes.length > 1 ? "s" : ""}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Banque</th><th>Signée le</th><th></th></tr></thead>
            <tbody>
              {signes.length === 0 ? <EmptyRow cols={4}>Aucune demande archivée.</EmptyRow> : null}
              {signes.map((g: any) => (
                <tr key={keyOf(g)}>
                  <td className="ref">{g.ref}</td>
                  <td className="rowtitle">{g.banqueEmettrice}</td>
                  <td className="rowsub">{g.dgSigneLe}</td>
                  <td><button className="btn ghost sm" onClick={() => openGapdLettreDocument(keyOf(g))}><Printer size={14} /> Voir / imprimer (2 ex.)</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

function GapdSignatureModal({ idOrRef }: { idOrRef: string }) {
  useData();
  const g = findGapd(idOrRef);
  if (!g) return null;
  return (
    <Modal
      width={600}
      title={`Signature de la demande GAPD — ${g.ref}`}
      sub={`${g.banqueEmettrice} · ${fmtGNF(g.montant)}`}
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <AsyncButton className="btn gold" busyLabel="Signature en cours..." onClick={() => gapdSigner(idOrRef, currentPerson())}>Signer la demande</AsyncButton>
      </>}
    >
      <div style={lettreBoxStyle(300, 12)} dangerouslySetInnerHTML={{ __html: gapdLettreCorps(g) }} />
    </Modal>
  );
}

export function openGapdSignatureModal(idOrRef: string) {
  if (!findGapd(idOrRef)) return;
  openModal(<GapdSignatureModal idOrRef={idOrRef} />);
}

export async function gapdSigner(idOrRef: string, code: string) {
  const g = findGapd(idOrRef);
  if (!g) return;
  const dgSignePar = currentPerson(), dgSigneLe = DATA.today;
  const ok = await dbUpdate("gapd_dossiers", g.ref, {
    lettre_statut: "signee",
    dg_signe_par: dgSignePar,
    dg_signe_le: dgSigneLe,
    dg_code: code,
    controle_statut: "attente",
    controle_valide_par: null,
    controle_valide_le: null,
  });
  if (!ok) {
    openErrorBanner(`Échec de l'enregistrement de la signature pour ${g.ref}. Rien n'a été validé — ouvrez la console du navigateur (F12) pour voir le message d'erreur exact.`);
    return;
  }
  g.lettreStatut = "signee";
  g.dgSignePar = dgSignePar;
  g.dgSigneLe = dgSigneLe;
  g.dgCode = code;
  g.controleStatut = "attente";
  g.controleValidePar = null;
  g.controleValideLe = null;
  closeModal();
  toast(`Demande GAPD ${g.ref} signée électroniquement, confirmée en base et archivée.`);
  commit();
}

async function traiterGapdControle(
  idOrRef: string,
  decision: "valide" | "rejete",
) {
  const g = findGapd(idOrRef);
  if (!g) return;

  if (
    g.lettreStatut !== "signee" ||
    g.controleStatut !== "attente"
  ) {
    toast("Ce dossier n'est plus en attente de validation.");
    return;
  }

  const { data, error } = await sb.rpc("traiter_gapd_controle", {
    p_ref: g.ref,
    p_decision: decision,
  });

  if (
    error ||
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    data.success !== true
  ) {
    console.error("Erreur validation GAPD :", error);
    toast(
      `Impossible de ${decision === "valide" ? "valider" : "rejeter"} ${g.ref}.`,
    );
    return;
  }

  g.controleStatut = decision;
  g.controleValidePar =
    typeof data.valide_par === "string" ? data.valide_par : currentPerson();
  g.controleValideLe =
    typeof data.valide_le === "string" ? data.valide_le : new Date().toISOString();

  toast(
    decision === "valide"
      ? `GAPD ${g.ref} validée par le Contrôle Interne.`
      : `GAPD ${g.ref} rejetée par le Contrôle Interne.`,
  );

  commit();
}

export async function controleValiderGapd(idOrRef: string) {
  await traiterGapdControle(idOrRef, "valide");
}

export async function controleRejeterGapd(idOrRef: string) {
  await traiterGapdControle(idOrRef, "rejete");
}

/* ---- Document imprimable — en-tête réel DC Energy, 2 exemplaires (dépôt physique banque) ---- */
export function openGapdLettreDocument(idOrRef: string) {
  const g = findGapd(idOrRef);
  if (!g) return;
  const corps = gapdLettreCorps(g);
  const letterhead = letterheadAbsoluteUrl();
  const signatureBlock = `
    <div style="margin-top:34px;">
      <div style="font-size:10.5px;color:#8a92a3;">Signé électroniquement par le Directeur Général — Réf. code : ${escapeHtml(g.dgCode)}</div>
      <div style="font-weight:700;font-size:13px;margin-top:4px;">${escapeHtml(g.dgSignePar)}</div>
      <div style="font-size:11px;color:#5c6577;">Directeur Général — DC Energy</div>
    </div>`;
  const pageHtml = (n: number) => `
    <div class="gapd-page">
      <img src="${letterhead}" class="gapd-bg" />
      <div class="gapd-content">
        ${corps}
        ${signatureBlock}
      </div>
      <div class="gapd-copy-label">Exemplaire ${n} / 2 — pour dépôt physique en banque</div>
    </div>`;
  printHtml(`
    <html><head><meta charset="utf-8"><title>${escapeHtml(g.ref)}</title><style>
      @page { size: A4; margin: 0; }
      body{font-family:Georgia,'Times New Roman',serif;margin:0;color:#1a2133;}
      .gapd-page{position:relative;width:210mm;height:297mm;page-break-after:always;overflow:hidden;}
      .gapd-page:last-child{page-break-after:auto;}
      .gapd-bg{position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;z-index:0;}
      .gapd-content{position:relative;z-index:1;padding:95mm 20mm 0 20mm;font-size:11.5px;line-height:1.55;}
      .gapd-content p{margin:0 0 10px;}
      .gapd-content ul{margin:0 0 10px;padding-left:20px;}
      .gapd-content li{margin-bottom:4px;}
      .gapd-copy-label{position:absolute;bottom:8mm;left:0;width:100%;text-align:center;font-size:9px;color:#b7bfca;z-index:1;}
      @media print { .gapd-copy-label{ color:#d7dbe2; } }
    </style></head><body onload="window.print()">
      ${pageHtml(1)}
      ${pageHtml(2)}
    </body></html>`);
}

/* ---------------------------------------------------------------------- */
/* Nouveau dossier GAPD                                                     */
/* ---------------------------------------------------------------------- */
let gapdPJ = "";
export function gapdFileChange(stored: string) {
  gapdPJ = stored || "";
}

const GAPD_EMPTY = {
  ref: "", typeProduit: "Gasoil", factureSonapRef: "", quantite: "", montant: "",
  banqueEmettrice: "", banqueBeneficiaire: "", taux: "", duree: "",
  titulaireCompte: "", numeroCompte: "",
};

function GapdModal() {
  const [f, setF] = useState<any>({ ...GAPD_EMPTY });
  const [pj, setPj] = useState("");
  const set = (k: string) => (e: any) =>
    setF((prev: any) => ({ ...prev, [k]: e.target.value }));

  const setInteger = (k: string) => (e: any) => {
    const value = e.target.value.replace(/\D/g, "");
    setF((prev: any) => ({ ...prev, [k]: value }));
  };

  const setDecimal = (k: string) => (e: any) => {
    let value = e.target.value.replace(",", ".");
    value = value.replace(/[^\d.]/g, "");

    const parts = value.split(".");
    if (parts.length > 2) {
      value = parts[0] + "." + parts.slice(1).join("");
    }

    setF((prev: any) => ({ ...prev, [k]: value }));
  };

  const txt = (k: string, label: string, placeholder: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <input type="text" className="field-input" value={f[k]} onChange={set(k)} placeholder={placeholder} />
    </Field>
  );

  const txtInteger = (
    k: string,
    label: string,
    placeholder: string,
    hint?: string,
    suffix?: string
  ) => (
    <Field label={label} hint={hint}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          className="field-input"
          value={f[k]}
          onChange={setInteger(k)}
          placeholder={placeholder}
        />
        {suffix && <span>{suffix}</span>}
      </div>
    </Field>
  );

  const txtDecimal = (k: string, label: string, placeholder: string) => (
    <Field label={label}>
      <input
        type="text"
        inputMode="decimal"
        className="field-input"
        value={f[k]}
        onChange={setDecimal(k)}
        placeholder={placeholder}
      />
    </Field>
  );

  return (
    <Modal
      title="Nouveau dossier GAPD"
      sub="Garantie autonome de paiement différé — institution bénéficiaire : SONAP"
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <AsyncButton
          className="btn gold"
          busyLabel="Enregistrement..."
          onClick={() => gapdSubmit(f)}
        >
          Enregistrer
        </AsyncButton>
      </>}
    >
      {txt("ref", "Numéro de référence du dossier", "Ex : GAPD-DCE-0142")}

      <Field label="Type de produit">
        <select className="field-input" value={f.typeProduit} onChange={set("typeProduit")}>
          <option value="Gasoil">Gasoil</option>
          <option value="Essence">Essence</option>
        </select>
      </Field>

      {txt("factureSonapRef", "Facture SONAP couverte (référence)", "Référence de la facture SONAP")}

      {txtInteger(
        "quantite",
        "Quantité garantie (litres)",
        "Ex : 150000",
        "Cette quantité rejoindra le stock « en attente de mise à disposition » — SONAP livre souvent en plusieurs fois, parfois en retard.",
        "L"
      )}

      <Field label="Copie de la facture SONAP">
        <FileDrop
          folder="gapd"
          value={pj}
          label="Cliquer pour joindre la facture SONAP (PDF, Word, Excel, CSV, photo…)"
          onChange={(stored) => {
            setPj(stored);
            gapdFileChange(stored);
          }}
          onClear={() => {
            setPj("");
            gapdFileChange("");
          }}
        />
      </Field>

      {txtInteger("montant", "Montant (GNF) — doit correspondre à la facture SONAP", "Ex : 250000000")}

      <Grid cols={2}>
        {txt("banqueEmettrice", "Banque émettrice", "Ex : Afriland First Bank")}
        {txt("banqueBeneficiaire", "Banque bénéficiaire", "Ex : NSIA Compte SONAP")}
        {txtDecimal("taux", "Taux (%)", "Ex : 2.5")}
        {txtInteger("duree", "Durée de la garantie", "Ex : 3", undefined, "mois")}
        {txt("titulaireCompte", "Titulaire du compte adossé", "Ex : Dr Moustapha DOUMBOUYA")}
        {txt("numeroCompte", "Numéro du compte adossé", "Ex : 0101114206")}
      </Grid>
    </Modal>
  );
}

export function openGapdModal() {
  gapdPJ = "";
  openModal(<GapdModal />);
}

export async function gapdSubmit(form: any) {
  const v = (k: string) => String(form[k] ?? "").trim();

  const refSaisie = v("ref");
  const typeProduit = form.typeProduit || "Gasoil";
  const factureSonapRef = v("factureSonapRef");
  const quantiteLitres = Number(v("quantite"));
  const montant = Number(v("montant"));
  const tauxPct = Number(v("taux").replace(",", "."));
  const dureeMois = Number(v("duree"));

  const banqueEmettrice = v("banqueEmettrice");
  const banqueBeneficiaire = v("banqueBeneficiaire");
  const titulaireCompte = v("titulaireCompte");
  const numeroCompte = v("numeroCompte");

  if (
    !factureSonapRef ||
    !v("quantite") ||
    !v("montant") ||
    !v("taux") ||
    !v("duree") ||
    !banqueEmettrice ||
    !banqueBeneficiaire ||
    !titulaireCompte ||
    !numeroCompte
  ) {
    toast("Merci de compléter tous les champs.");
    return;
  }

  if (!Number.isSafeInteger(quantiteLitres) || quantiteLitres <= 0) {
    toast("La quantité doit être un nombre entier de litres supérieur à zéro.");
    return;
  }

  if (!Number.isSafeInteger(montant) || montant <= 0) {
    toast("Le montant doit être un nombre entier positif.");
    return;
  }

  if (!Number.isFinite(tauxPct) || tauxPct < 0) {
    toast("Le taux doit être un nombre valide.");
    return;
  }

  if (!Number.isSafeInteger(dureeMois) || dureeMois <= 0) {
    toast("La durée doit être un nombre entier de mois, par exemple 3.");
    return;
  }

  const ref = refSaisie || await nextRefFrais("gapd_dossiers", "GAPD-2026-", DATA.gapd);

  if ((DATA.gapd || []).some((x: any) => x.ref === ref)) {
    toast(`La référence ${ref} existe déjà — choisis une référence différente ou laisse le champ vide pour une génération automatique.`);
    return;
  }

  const pieceJointe = gapdPJ || "";
  const newG: any = {
    ref,
    montant,
    factureSonapRef,
    quantiteLitres,
    quantiteMiseADispositionCumulee: 0,
    pieceJointe,
    typeProduit,
    banqueEmettrice,
    banqueBeneficiaire,
    tauxPct,
    duree: dureeMois,
    titulaireCompte,
    numeroCompte,
    institutionBeneficiaire: "SONAP",
    statut: "active",
    lettreStatut: "non_redigee",
    dateEnvoiDG: null,
    dgSignePar: null,
    dgSigneLe: null,
    dgCode: null,
  };

  const inserted = await dbInsert("gapd_dossiers", {
    ref,
    montant,
    facture_sonap_ref: factureSonapRef,
    quantite_litres: quantiteLitres,
    quantite_mise_a_disposition_cumulee: 0,
    piece_jointe: pieceJointe,
    type_produit: typeProduit,
    banque_emettrice: banqueEmettrice,
    banque_beneficiaire: banqueBeneficiaire,
    taux_pct: tauxPct,
    duree: dureeMois,
    titulaire_compte: titulaireCompte,
    numero_compte: numeroCompte,
    institution_beneficiaire: "SONAP",
    statut: "active",
    lettre_statut: "non_redigee",
  });

  if (!inserted) {
    openErrorBanner(
      `Échec de l'enregistrement du dossier ${ref} — rien n'a été sauvegardé en base. Vérifie que la référence n'existe pas déjà en base, ou ouvre la console du navigateur (F12) pour le message d'erreur exact.`
    );
    return;
  }

  newG.id = inserted.id;
  DATA.gapd = DATA.gapd || [];
  DATA.gapd.push(newG);

  closeModal();

  toast(
    `${ref} enregistré — ${fmtLitres(quantiteLitres)} de ${typeProduit} en attente de mise à disposition par SONAP.`
  );

  commit();
}
