import { useState } from "react";
import { Plus } from "lucide-react";
import { DATA, commit, useData } from "@/store/data";
import { dbInsert, dbUpdate, nextRefFrais } from "@/lib/db";
import { toast, openModal, closeModal, Modal, openErrorBanner } from "@/lib/ui";
import { fmtGNF, fmtGNF2, uid } from "@/lib/format";
import { Tag, POSTES_AYANTS_DROIT, posteValeur, regimeLabel } from "@/lib/statuts";
import { FILIALE } from "@/lib/config";
import { Panel, EmptyRow, Field, Grid, TableWrap, AsyncButton } from "@/components/kit";

const goldBox = (marginTop: number, marginBottom: number) => ({
  background: "var(--gold-light)", borderRadius: 8, padding: "12px 16px", display: "flex", justifyContent: "space-between", fontWeight: 700, marginTop, marginBottom,
});

function ProduitRegimeFields({ produit, regimeId, onProduit, onRegime, regimeLabelText }: { produit: string; regimeId: string; onProduit: (v: string) => void; onRegime: (v: string) => void; regimeLabelText: string }) {
  return (
    <Grid cols={2}>
      <Field label="Produit">
        <select className="field-input" value={produit} onChange={(e) => onProduit(e.target.value)}>
          <option value="Gasoil">Gasoil</option>
          <option value="Essence">Essence</option>
        </select>
      </Field>
      <Field label={regimeLabelText}>
        <select className="field-input" value={regimeId} onChange={(e) => onRegime(e.target.value)}>
          {(DATA.structurePrixCarburant.regimes || []).map((r: any) => <option key={r.id} value={r.id}>{r.nom}</option>)}
        </select>
      </Field>
    </Grid>
  );
}

/* ---------------------------------------------------------------------- */
/* GESTION FACTURE SONAP — décomposition par ayants droit                   */
/* ---------------------------------------------------------------------- */
export function sonapBreakdown(regimeId: string, produit: string, quantite: number) {
  return POSTES_AYANTS_DROIT.map((poste) => {
    const prixLitre = posteValeur(poste, regimeId, produit);
    return { poste, prixLitre, montant: Math.round(prixLitre * quantite) };
  });
}

export function ViewComptable_factureSonap() {
  const data = useData();
  const list = data.facturesSonap || [];
  return (
    <>
      <Panel title="Référentiel des ayants droit" count="Analysé depuis la structure des prix SONAP — Août 2026">
        <div className="rowsub" style={{ marginBottom: 10 }}>Chaque litre facturé par SONAP intègre des composantes qui reviennent de droit à des tiers (État, fonds publics) et non à DC Energy. Ce référentiel sert de base au calcul automatique de la répartition. Il change chaque mois avec la structure des prix — à ajuster ensemble le cas échéant.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Poste</th><th>Ayant droit</th><th>TTC Réseau</th><th>Minier</th><th>Ambassades</th><th>EDG</th></tr></thead>
            <tbody>
              {POSTES_AYANTS_DROIT.map((p) => (
                <tr key={p.id}>
                  <td className="rowtitle">{p.label}</td>
                  <td className="rowsub">{p.ayantDroit}</td>
                  <td className="amount">{fmtGNF2(posteValeur(p, "ttc_reseau", "Gasoil"))}</td>
                  <td className="amount">{fmtGNF2(posteValeur(p, "minier", "Gasoil"))}</td>
                  <td className="amount">{fmtGNF2(posteValeur(p, "ambassades", "Gasoil"))}</td>
                  <td className="amount">{fmtGNF2(posteValeur(p, "edg", "Gasoil"))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel title="Gestion facture SONAP" actions={<button className="btn gold sm" onClick={() => openFactureSonapModal()}><Plus size={14} /> Nouvelle facture SONAP</button>}>
        <div className="rowsub" style={{ marginBottom: 10 }}>Enregistrez une facture reçue de SONAP pour obtenir automatiquement la répartition par ayant droit, à des fins de rapprochement comptable et de suivi des reversements dus.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Produit / Régime</th><th>Quantité</th><th>Montant facture</th><th>Dont reversements tiers</th></tr></thead>
            <tbody>
              {list.length === 0 ? <EmptyRow cols={5}>Aucune facture SONAP enregistrée.</EmptyRow> : null}
              {list.map((f: any) => {
                const breakdown = sonapBreakdown(f.regimeId, f.produit, f.quantite);
                const totalTiers = breakdown.filter((b) => b.poste.id !== "marge_distributeur").reduce((s, b) => s + b.montant, 0);
                return (
                  <tr key={f.id || f.ref}>
                    <td className="ref">{f.ref}</td>
                    <td className="rowsub">{f.produit} — {regimeLabel(f.regimeId)}</td>
                    <td className="amount">{Number(f.quantite).toLocaleString("fr-FR")} L</td>
                    <td className="amount">{fmtGNF(f.montantTotal)}</td>
                    <td className="amount">{fmtGNF(totalTiers)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

export let sonapState: any = null;

export function openFactureSonapModal() {
  sonapState = { ref: "", produit: "Gasoil", regimeId: "ttc_reseau", quantite: "", montantTotal: "", dateFacture: "" };
  drawFactureSonapModal();
}

function FactureSonapModal() {
  const [, setTick] = useState(0);
  const s = sonapState;
  const upd = (patch: any) => { Object.assign(sonapState, patch); setTick((t) => t + 1); };
  const quantite = parseInt(s.quantite, 10) || 0;
  const breakdown = sonapBreakdown(s.regimeId, s.produit, quantite);
  const totalBreakdown = breakdown.reduce((sum, b) => sum + b.montant, 0);
  return (
    <Modal
      width={640}
      title="Nouvelle facture SONAP"
      sub="La répartition par ayant droit se calcule automatiquement selon le régime et la quantité."
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <AsyncButton className="btn gold" busyLabel="Enregistrement en cours..." onClick={factureSonapSubmit}>Enregistrer</AsyncButton>
      </>}
    >
      <Grid cols={2}>
        <Field label="N° facture SONAP"><input type="text" className="field-input" value={s.ref} onChange={(e) => upd({ ref: e.target.value })} placeholder="Ex : FAC-SONAP-2026-0871" /></Field>
        <Field label="Date de la facture"><input type="date" className="field-input" value={s.dateFacture} onChange={(e) => upd({ dateFacture: e.target.value })} /></Field>
      </Grid>
      <ProduitRegimeFields produit={s.produit} regimeId={s.regimeId} onProduit={(v) => upd({ produit: v })} onRegime={(v) => upd({ regimeId: v })} regimeLabelText="Régime" />
      <Grid cols={2}>
        <Field label="Quantité (litres)"><input type="text" className="field-input" value={s.quantite} onChange={(e) => upd({ quantite: e.target.value })} placeholder="Ex : 40000" /></Field>
        <Field label="Montant total de la facture (GNF)"><input type="text" className="field-input" value={s.montantTotal} onChange={(e) => upd({ montantTotal: e.target.value })} placeholder="Ex : 480000000" /></Field>
      </Grid>

      <div className="rowsub" style={{ fontWeight: 700, margin: "14px 0 6px" }}>Répartition automatique par ayant droit</div>
      <div style={{ maxHeight: 220, overflowY: "auto", border: "1px solid var(--gray-100)", borderRadius: 8, padding: "8px 10px", marginBottom: 10 }}>
        {breakdown.map((b) => (
          <div key={b.poste.id} className="stat-row"><span>{b.poste.label} <span className="rowsub">→ {b.poste.ayantDroit}</span></span><span className="v">{fmtGNF(b.montant)}</span></div>
        ))}
      </div>
      <div className="cit" style={goldBox(0, 16)}>
        <span>Total réparti ({quantite.toLocaleString("fr-FR")} L)</span><span>{fmtGNF(totalBreakdown)}</span>
      </div>
    </Modal>
  );
}

export function drawFactureSonapModal() {
  openModal(<FactureSonapModal />);
}

export async function factureSonapSubmit() {
  const s = sonapState;
  if (!s) return;
  const quantite = parseInt(s.quantite, 10) || 0;
  const montantTotal = parseInt(String(s.montantTotal).replace(/\D/g, ""), 10) || 0;
  if (!s.ref || !quantite || !montantTotal || !s.dateFacture) { toast("Merci de compléter tous les champs."); return; }

  const apRef = await nextRefFrais("autorisations_paiement", "AP-2026-", DATA.paiements);

  const ftInserted = await dbInsert("factures_sonap", { ref: s.ref, produit: s.produit, regime_id: s.regimeId, quantite, montant_total: montantTotal, date_facture: s.dateFacture, filiale: FILIALE });
  const apInserted = await dbInsert("autorisations_paiement", {
    ref: apRef, dossier_ref: s.ref, fournisseur: "SONAP", filiale: FILIALE, categorie: "marchandises",
    montant: montantTotal, statut: "attente_controle_interne", jours: 0, ecart: false,
  });
  if (!ftInserted || !apInserted) {
    openErrorBanner(`Échec de l'enregistrement de la facture SONAP sur la base. Rien n'a été validé — ouvrez la console du navigateur (F12) pour voir le message d'erreur exact, ou vérifiez les policies RLS sur "factures_sonap" et "autorisations_paiement".`);
    return;
  }

  const newF = { id: ftInserted.id || uid("sonap"), ref: s.ref, produit: s.produit, regimeId: s.regimeId, quantite, montantTotal, dateFacture: s.dateFacture };
  DATA.facturesSonap = DATA.facturesSonap || [];
  DATA.facturesSonap.push(newF);
  const newAP = {
    id: apInserted.id || uid("p"), ref: apRef, dossierRef: s.ref, fournisseur: "SONAP", filiale: FILIALE,
    categorie: "marchandises", montant: montantTotal, statut: "attente_controle_interne", jours: 0, ecart: false, motif: null,
  };
  DATA.paiements.push(newAP);

  closeModal();
  toast(`Facture SONAP ${s.ref} enregistrée et confirmée en base — autorisation de paiement ${apRef} transmise directement au Contrôle Interne.`);
  commit();
}

/* ---------------------------------------------------------------------- */
/* GESTION DÉCADE DOUANE — déclaration périodique (10 jours) des droits     */
/* ---------------------------------------------------------------------- */
export function decadeStatutBadge(d: any) {
  const m: Record<string, { l: string; bg: string; c: string }> = {
    a_declarer: { l: "À déclarer", bg: "var(--gray-100)", c: "var(--text-2)" },
    declaree: { l: "Déclarée", bg: "var(--blue-bg)", c: "var(--blue-dark)" },
    payee: { l: "Payée", bg: "var(--green-bg)", c: "var(--green-dark)" },
  };
  const x = m[d.statut] || m.a_declarer;
  return <Tag bg={x.bg} color={x.c}>{x.l}</Tag>;
}

export function ViewComptable_decadeDouane() {
  const data = useData();
  const list = data.decadesDouanes || [];
  return (
    <Panel title="Gestion décade douane" actions={<button className="btn gold sm" onClick={() => openDecadeDouaneModal()}><Plus size={14} /> Nouvelle décade</button>}>
      <div className="rowsub" style={{ marginBottom: 10 }}>Déclaration périodique (par tranche de 10 jours) des volumes vendus et des droits de douane dus, calculés à partir de la structure des prix par régime.</div>
      <TableWrap>
        <table>
          <thead><tr><th>Période</th><th>Régime</th><th>Quantité</th><th>Droits de douane dus</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={6}>Aucune décade enregistrée.</EmptyRow> : null}
            {list.map((d: any) => (
              <tr key={d.id}>
                <td className="rowtitle">{d.periode}</td>
                <td className="rowsub">{regimeLabel(d.regimeId)}</td>
                <td className="amount">{Number(d.quantite).toLocaleString("fr-FR")} L</td>
                <td className="amount">{fmtGNF(d.droitsDus)}</td>
                <td>{decadeStatutBadge(d)}</td>
                <td>
                  {d.statut === "a_declarer" ? <button className="btn ghost sm" onClick={() => decadeDeclarer(d.id)}>Marquer déclarée</button> : null}
                  {d.statut === "declaree" ? <AsyncButton className="btn gold sm" onClick={() => decadePayer(d.id)}>Générer le paiement</AsyncButton> : null}
                  {d.statut === "payee" ? <span className="rowsub">AP {d.apRef}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export let decadeState: any = null;

export function openDecadeDouaneModal() {
  decadeState = { periode: "", regimeId: "ttc_reseau", produit: "Gasoil", quantite: "" };
  drawDecadeDouaneModal();
}

function decadeDroits(s: any) {
  const quantite = parseInt(s.quantite, 10) || 0;
  const posteDouane = POSTES_AYANTS_DROIT.find((p) => p.id === "droits_douane");
  const prixLitre = posteValeur(posteDouane, s.regimeId, s.produit);
  return { quantite, prixLitre, droitsDus: Math.round(prixLitre * quantite) };
}

function DecadeDouaneModal() {
  const [, setTick] = useState(0);
  const s = decadeState;
  const upd = (patch: any) => { Object.assign(decadeState, patch); setTick((t) => t + 1); };
  const { prixLitre, droitsDus } = decadeDroits(s);
  return (
    <Modal
      title="Nouvelle décade douane"
      sub="Direction Générale des Douanes — déclaration par tranche de 10 jours"
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" onClick={decadeDouaneSubmit}>Enregistrer</button>
      </>}
    >
      <Field label="Période">
        <input type="text" className="field-input" value={s.periode} onChange={(e) => upd({ periode: e.target.value })} placeholder="Ex : 1ère décade — Août 2026 (01 au 10)" />
      </Field>
      <ProduitRegimeFields produit={s.produit} regimeId={s.regimeId} onProduit={(v) => upd({ produit: v })} onRegime={(v) => upd({ regimeId: v })} regimeLabelText="Régime dominant" />
      <Field label="Quantité totale vendue sur la période (litres)">
        <input type="text" className="field-input" value={s.quantite} onChange={(e) => upd({ quantite: e.target.value.replace(/\D/g, "") })} placeholder="Ex : 380000" />
      </Field>
      <div className="cit" style={goldBox(14, 16)}>
        <span>Droits de douane dus ({fmtGNF2(prixLitre)})</span><span>{fmtGNF(droitsDus)}</span>
      </div>
    </Modal>
  );
}

export function drawDecadeDouaneModal() {
  openModal(<DecadeDouaneModal />);
}

export function decadeDouaneSubmit() {
  const s = decadeState;
  if (!s) return;
  const { quantite, droitsDus } = decadeDroits(s);
  if (!s.periode || !quantite) { toast("Merci de compléter la période et la quantité."); return; }
  const newD: any = { id: uid("dec"), periode: s.periode, regimeId: s.regimeId, produit: s.produit, quantite, droitsDus, statut: "a_declarer", dateDeclaration: null, apRef: null };
  DATA.decadesDouanes = DATA.decadesDouanes || [];
  DATA.decadesDouanes.push(newD);
  closeModal();
  toast(`${s.periode} enregistrée — ${fmtGNF(droitsDus)} de droits de douane dus.`);
  commit();
  dbInsert("decades_douanes", { periode: s.periode, regime_id: s.regimeId, produit: s.produit, quantite, droits_dus: droitsDus, statut: "a_declarer", filiale: FILIALE })
    .then((inserted) => {
      if (inserted) { newD.id = inserted.id; commit(); }
      else {
        DATA.decadesDouanes = (DATA.decadesDouanes || []).filter((x: any) => x !== newD);
        toast(`Échec de l'enregistrement de ${s.periode} — réessaie de soumettre la décade.`);
        commit();
      }
    });
}

export function decadeDeclarer(id: string) {
  const d = (DATA.decadesDouanes || []).find((x: any) => x.id === id);
  if (!d) return;
  const prev = { statut: d.statut, dateDeclaration: d.dateDeclaration };
  d.statut = "declaree";
  d.dateDeclaration = DATA.today;
  toast(`${d.periode} déclarée auprès de la Douane.`);
  commit();
  dbUpdate("decades_douanes", d.id, { statut: "declaree", date_declaration: d.dateDeclaration }, "id").then((ok) => {
    if (!ok) { Object.assign(d, prev); toast(`Échec — la déclaration de ${d.periode} n'a pas été enregistrée, réessaie.`); commit(); }
  });
}

export async function decadePayer(id: string) {
  const d = (DATA.decadesDouanes || []).find((x: any) => x.id === id);
  if (!d) return;
  const apRef = await nextRefFrais("autorisations_paiement", "AP-2026-", DATA.paiements);

  const apInserted = await dbInsert("autorisations_paiement", {
    ref: apRef, dossier_ref: d.periode, fournisseur: "Direction Générale des Douanes", filiale: FILIALE,
    categorie: "transport", montant: d.droitsDus, statut: "attente_controle_interne", jours: 0, ecart: false,
  });
  if (!apInserted) {
    openErrorBanner(`Échec de l'enregistrement de l'autorisation de paiement pour la Douane. Rien n'a été validé — ouvrez la console du navigateur (F12) pour voir le message d'erreur exact, ou vérifiez la policy RLS sur "autorisations_paiement".`);
    return;
  }
  const dbUpdated = await dbUpdate("decades_douanes", d.id, { statut: "payee", ap_ref: apRef }, "id");
  if (!dbUpdated) {
    openErrorBanner(`Échec de la mise à jour de la décade ${d.periode} — l'autorisation de paiement ${apRef} a été créée, mais le statut de la décade n'a pas pu être mis à jour. Réessaie de marquer la décade comme payée.`);
    return;
  }

  const newAP = {
    id: apInserted.id || uid("p"), ref: apRef, dossierRef: d.periode, fournisseur: "Direction Générale des Douanes", filiale: FILIALE,
    categorie: "transport", montant: d.droitsDus, statut: "attente_controle_interne", jours: 0, ecart: false, motif: null,
  };
  DATA.paiements.push(newAP);
  d.statut = "payee";
  d.apRef = apRef;
  toast(`Autorisation de paiement ${apRef} confirmée en base — transmise directement au Contrôle Interne pour la Douane.`);
  commit();
}
