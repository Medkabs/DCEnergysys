/**
 * Integrated fuel modules built on top of existing Structure des prix, GAPD,
 * Facture SONAP, Décades and BL — forecasting, cautions/proformas, accrual,
 * DA Douane extras and the enlèvements log.
 */
import { useState } from "react";
import { Link2, Plus, Scale, Truck } from "lucide-react";
import { DATA, commit, useData, saveSetting, scoped } from "@/store/data";
import { FILIALE } from "@/lib/config";
import { dbUpdate } from "@/lib/db";
import { toast, openModal, closeModal, Modal } from "@/lib/ui";
import { fmtGNF, fmtLitres, uid } from "@/lib/format";
import { Panel, EmptyRow, Field, TableWrap, Kpi, KpiGrid, AsyncButton } from "@/components/kit";
import { regimeLabel } from "@/lib/statuts";
import {
  passifAvantFacture, prevoirFacturesPartenaires, regimesActifs, suggestionGaranties,
  sortiesJournalieres, totauxGaranties, valoriserCommande, perequationLitre,
} from "@/lib/carburant";

async function persistCarburant(cle: "proformas_carburant" | "cautions_bancaires" | "declarations_douane") {
  const map = {
    proformas_carburant: DATA.proformasCarburant,
    cautions_bancaires: DATA.cautionsBancaires,
    declarations_douane: DATA.declarationsDouane,
  } as const;
  const ok = await saveSetting(cle, map[cle] || []);
  if (!ok) toast("Échec d'enregistrement en base — réessaie.");
  return ok;
}

/* ------------------------------------------------------------------ */
/* 3. Forecasting — SONAP & SGP                                        */
/* ------------------------------------------------------------------ */
export function ViewComptable_previsionFactures() {
  useData();
  const prev = prevoirFacturesPartenaires();
  return (
    <>
      <KpiGrid>
        <Kpi label="Passif attendu (SONAP + SGP)" value={fmtGNF(prev.totalAttendu)} sub={`Structure ${prev.mois}`} />
        <Kpi label="Déjà facturé SONAP" value={fmtGNF(prev.totalFactureSonap)} />
        <Kpi label="Écart à auditer" value={fmtGNF(prev.ecart)} tone={prev.ecart > 0 ? "danger" : undefined} sub="Attendu − facturé" />
      </KpiGrid>
      <Panel title="Prévision des factures partenaires" count={`${prev.rows.length} lignes · intentions validées + commandes carburant`}>
        <div className="rowsub" style={{ marginBottom: 10 }}>
          Estimation GNF à partir des volumes validés, du régime, du produit et de la structure mensuelle en vigueur (marges distributeur / détail affichées pour contrôle).
        </div>
        <TableWrap>
          <table>
            <thead>
              <tr>
                <th>Partenaire</th><th>Produit</th><th>Régime</th><th>Litres</th>
                <th>Montant attendu</th><th>Marge DC</th><th>Références</th>
              </tr>
            </thead>
            <tbody>
              {prev.rows.length === 0 ? <EmptyRow cols={7}>Aucun volume validé pour le moment — validez une intention SONAP ou une commande carburant.</EmptyRow> : null}
              {prev.rows.map((r) => (
                <tr key={`${r.partenaire}-${r.produit}-${r.regimeId}`}>
                  <td className="rowtitle">{r.partenaire}</td>
                  <td>{r.produit}</td>
                  <td className="rowsub">{r.regimeNom}</td>
                  <td className="amount">{fmtLitres(r.litres)}</td>
                  <td className="amount">{fmtGNF(r.montant)}</td>
                  <td className="amount">{fmtGNF(r.margeDistributeur)}</td>
                  <td className="rowsub">{r.refs.slice(0, 4).join(", ")}{r.refs.length > 4 ? ` +${r.refs.length - 4}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 4. Proformas · Cautions · liaison GAPD · passif avant facture       */
/* ------------------------------------------------------------------ */
export function ViewComptable_garantiesCarburant() {
  useData();
  const proformas = DATA.proformasCarburant || [];
  const cautions = DATA.cautionsBancaires || [];
  const gapds = DATA.gapd || [];
  const tot = totauxGaranties(proformas, cautions, gapds);
  const passif = passifAvantFacture();

  return (
    <>
      <KpiGrid>
        <Kpi label="Proformas SONAP" value={fmtGNF(tot.totalProformas)} sub={`${proformas.length} documents`} />
        <Kpi label="Cautions" value={fmtGNF(tot.totalCautions)} sub={`${cautions.length} dossiers`} />
        <Kpi label="GAPD (existants)" value={fmtGNF(tot.totalGapd)} sub={`${gapds.length} dossiers`} />
        <Kpi label="Frais bancaires estimés" value={fmtGNF(tot.fraisBancaires)} sub="Cautions + GAPD" />
      </KpiGrid>

      <Panel title="Passif avant facture officielle" count={`${fmtLitres(passif.litresNonFactures)} non encore facturés`}>
        <div className="rowsub" style={{ marginBottom: 10 }}>
          Agrégation des sorties / enlèvements (citernes liquidées ou chargées) moins les quantités déjà saisies dans « Gestion facture structure ». Montant estimé dû à SONAP / SGP : <b>{fmtGNF(passif.montantEstime)}</b>.
        </div>
        <KpiGrid>
          <Kpi label="Litres sortis" value={fmtLitres(passif.litresSortis)} />
          <Kpi label="Litres facturés SONAP" value={fmtLitres(passif.litresFactures)} />
          <Kpi label="Passif estimé" value={fmtGNF(passif.montantEstime)} tone={passif.montantEstime > 0 ? "danger" : undefined} />
        </KpiGrid>
      </Panel>

      <Panel
        title="Proformas SONAP"
        actions={<button type="button" className="btn gold sm" onClick={() => openProformaModal()}><Plus size={14} /> Saisir une proforma</button>}
      >
        <div className="rowsub" style={{ marginBottom: 10 }}>
          À partir du montant de la proforma, le système propose la Caution et la GAPD, puis crée les liaisons Proforma ↔ Caution ↔ GAPD pour le rapprochement bancaire à trois (banque / SONAP / grand livre).
        </div>
        <TableWrap>
          <table>
            <thead><tr><th>Réf.</th><th>Date</th><th>Montant</th><th>Caution liée</th><th>GAPD liée</th><th>Frais bancaires</th><th></th></tr></thead>
            <tbody>
              {proformas.length === 0 ? <EmptyRow cols={7}>Aucune proforma — saisissez celle reçue de SONAP.</EmptyRow> : null}
              {proformas.map((p: any) => (
                <tr key={p.id}>
                  <td className="rowtitle">{p.ref}</td>
                  <td className="rowsub">{p.date}</td>
                  <td className="amount">{fmtGNF(p.montant)}</td>
                  <td className="ref">{p.cautionRef || "—"}</td>
                  <td className="ref">{p.gapdRef || "—"}</td>
                  <td className="amount">{fmtGNF(p.fraisBancaires || 0)}</td>
                  <td>
                    {!p.cautionRef ? <button type="button" className="btn ghost sm" onClick={() => genererCautionDepuisProforma(p.id)}><Link2 size={13} /> Générer Caution + GAPD</button> : <span className="rowsub">Lié</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel title="Cautions bancaires" count={`${cautions.length} dossiers`}>
        <TableWrap>
          <table>
            <thead><tr><th>Réf.</th><th>Proforma</th><th>Banque</th><th>Montant</th><th>Frais</th><th>GAPD</th><th>Statut</th></tr></thead>
            <tbody>
              {cautions.length === 0 ? <EmptyRow cols={7}>Aucune caution — elles sont créées depuis une proforma.</EmptyRow> : null}
              {cautions.map((c: any) => (
                <tr key={c.id}>
                  <td className="rowtitle">{c.ref}</td>
                  <td className="ref">{c.proformaRef}</td>
                  <td>{c.banque || "—"}</td>
                  <td className="amount">{fmtGNF(c.montant)}</td>
                  <td className="amount">{fmtGNF(c.fraisBancaires || 0)}</td>
                  <td className="ref">{c.gapdRef || "—"}</td>
                  <td className="rowsub">{c.statut}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>

      <Panel title="Sorties journalières (enlèvements du jour)" count={DATA.today}>
        <TableWrap>
          <table>
            <thead><tr><th>BL</th><th>Client</th><th>Produit</th><th>Litres</th><th>Montant dû</th><th>Statut</th></tr></thead>
            <tbody>
              {(() => {
                const jour = sortiesJournalieres(DATA.today);
                if (!jour.length) return <EmptyRow cols={6}>Aucune sortie enregistrée pour aujourd'hui.</EmptyRow>;
                return jour.map((s) => (
                  <tr key={`${s.commandeRef}-${s.blRef}`}>
                    <td className="ref">{s.blRef}</td>
                    <td className="rowtitle">{s.client}</td>
                    <td>{s.produit}</td>
                    <td className="amount">{fmtLitres(s.litres)}</td>
                    <td className="amount">{fmtGNF(s.montantDu)}</td>
                    <td className="rowsub">{s.statut}</td>
                  </tr>
                ));
              })()}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

let proformaDraft: any = null;

function openProformaModal() {
  proformaDraft = { ref: "", date: DATA.today, montant: "", quantite: "", produit: "Gasoil", regimeId: regimesActifs()[0]?.id || "ttc_reseau", banque: "", tauxCaution: "100", tauxGapd: "10" };
  openModal(<ProformaModal />);
}

function ProformaModal() {
  const [, tick] = useState(0);
  const s = proformaDraft;
  const upd = (p: any) => { Object.assign(s, p); tick((t) => t + 1); };
  const montant = parseInt(String(s.montant).replace(/\D/g, ""), 10) || 0;
  const sug = suggestionGaranties(montant, parseFloat(s.tauxCaution) || 100, parseFloat(s.tauxGapd) || 10);
  return (
    <Modal
      title="Proforma SONAP"
      sub="Ingestion pour calcul automatique Caution / GAPD"
      footer={<>
        <button type="button" className="btn ghost" onClick={closeModal}>Annuler</button>
        <button type="button" className="btn gold" onClick={() => enregistrerProforma(false)}>Enregistrer</button>
        <button type="button" className="btn gold" onClick={() => enregistrerProforma(true)}>Enregistrer + générer garanties</button>
      </>}
    >
      <Field label="Référence proforma"><input className="field-input" value={s.ref} onChange={(e) => upd({ ref: e.target.value })} placeholder="PF-SONAP-…" /></Field>
      <Field label="Date"><input className="field-input" value={s.date} onChange={(e) => upd({ date: e.target.value })} /></Field>
      <Field label="Montant (GNF)"><input className="field-input" inputMode="numeric" value={s.montant} onChange={(e) => upd({ montant: e.target.value.replace(/\D/g, "") })} /></Field>
      <Field label="Quantité (litres)"><input className="field-input" inputMode="numeric" value={s.quantite} onChange={(e) => upd({ quantite: e.target.value.replace(/\D/g, "") })} /></Field>
      <Field label="Produit">
        <select className="field-input" value={s.produit} onChange={(e) => upd({ produit: e.target.value })}>
          <option>Gasoil</option><option>Essence</option>
        </select>
      </Field>
      <Field label="Régime">
        <select className="field-input" value={s.regimeId} onChange={(e) => upd({ regimeId: e.target.value })}>
          {regimesActifs().map((r) => <option key={r.id} value={r.id}>{r.nom}</option>)}
        </select>
      </Field>
      <Field label="Banque (caution)"><input className="field-input" value={s.banque} onChange={(e) => upd({ banque: e.target.value })} placeholder="Ex : UBA, Ecobank…" /></Field>
      <div className="toolbar-row">
        <Field label="% Caution"><input className="field-input" value={s.tauxCaution} onChange={(e) => upd({ tauxCaution: e.target.value })} /></Field>
        <Field label="% GAPD"><input className="field-input" value={s.tauxGapd} onChange={(e) => upd({ tauxGapd: e.target.value })} /></Field>
      </div>
      {montant > 0 && (
        <div className="rowsub" style={{ marginTop: 8 }}>
          Suggestion — Caution {fmtGNF(sug.caution)} · GAPD {fmtGNF(sug.gapd)} · frais bancaires {fmtGNF(sug.fraisBancaires)}.
        </div>
      )}
    </Modal>
  );
}

async function enregistrerProforma(avecGaranties: boolean) {
  const s = proformaDraft;
  if (!s) return;
  const montant = parseInt(String(s.montant).replace(/\D/g, ""), 10) || 0;
  if (!s.ref.trim() || !montant) { toast("Merci d'indiquer la référence et le montant."); return; }
  const sug = suggestionGaranties(montant, parseFloat(s.tauxCaution) || 100, parseFloat(s.tauxGapd) || 10);
  const p: any = {
    id: uid("pf"), ref: s.ref.trim(), date: s.date || DATA.today, montant, quantite: parseInt(s.quantite, 10) || 0,
    produit: s.produit, regimeId: s.regimeId, banque: s.banque.trim(),
    cautionRef: null, gapdRef: null, fraisBancaires: sug.fraisBancaires, filiale: FILIALE,
  };
  DATA.proformasCarburant = [...(DATA.proformasCarburant || []), p];
  closeModal();
  commit();
  await persistCarburant("proformas_carburant");
  if (avecGaranties) await genererCautionDepuisProforma(p.id);
  else toast(`Proforma ${p.ref} enregistrée.`);
}

async function genererCautionDepuisProforma(proformaId: string) {
  const p = (DATA.proformasCarburant || []).find((x: any) => x.id === proformaId);
  if (!p || p.cautionRef) return;
  const sug = suggestionGaranties(p.montant);
  const cautionRef = `CAU-${String((DATA.cautionsBancaires || []).length + 1).padStart(4, "0")}`;
  const gapdExist = (DATA.gapd || []).find((g: any) => g.proformaRef === p.ref);
  let gapdRef = gapdExist?.ref || null;
  if (!gapdRef) {
    gapdRef = `GAPD-lien-${p.ref}`;
    toast(`Liez ensuite le dossier GAPD existant (menu Gestion GAPD) à la proforma ${p.ref} — réf. suggérée ${gapdRef}. La caution est créée immédiatement.`);
  }
  const caution: any = {
    id: uid("cau"), ref: cautionRef, proformaRef: p.ref, gapdRef, banque: p.banque || "—",
    montant: sug.caution, fraisBancaires: sug.fraisCaution, statut: "emise", date: DATA.today, filiale: FILIALE,
  };
  p.cautionRef = cautionRef;
  p.gapdRef = gapdRef;
  p.fraisBancaires = sug.fraisBancaires;
  DATA.cautionsBancaires = [...(DATA.cautionsBancaires || []), caution];
  commit();
  await persistCarburant("proformas_carburant");
  await persistCarburant("cautions_bancaires");
  toast(`Caution ${cautionRef} créée et liée à ${p.ref}${gapdRef ? ` / ${gapdRef}` : ""}.`);
}

/* ------------------------------------------------------------------ */
/* 5. DA Douane — déclarations liées aux décades                       */
/* ------------------------------------------------------------------ */
export function ViewComptable_daDouane() {
  useData();
  const das = DATA.declarationsDouane || [];
  const decades = DATA.decadesDouanes || [];
  return (
    <Panel
      title="Déclarations en douane (DA)"
      count={`${das.length} DA · ${decades.length} décades`}
      actions={<button type="button" className="btn gold sm" onClick={() => openDaModal()}><Plus size={14} /> Nouvelle DA</button>}
    >
      <div className="rowsub" style={{ marginBottom: 10 }}>
        Suivi des DA par décade SONAP (10 jours) : date de déclaration, date de liquidation et valorisation GNF. Les décades déjà gérées dans « Gestion décade douane » restent la source des paiements.
      </div>
      <TableWrap>
        <table>
          <thead>
            <tr>
              <th>Réf. DA</th><th>Décade / période</th><th>Déclaration</th><th>Liquidation</th>
              <th>Régime</th><th>Litres</th><th>Valorisation</th><th>Statut</th>
            </tr>
          </thead>
          <tbody>
            {das.length === 0 ? <EmptyRow cols={8}>Aucune DA — créez-en une pour rattacher déclaration et liquidation à une décade.</EmptyRow> : null}
            {das.map((d: any) => (
              <tr key={d.id}>
                <td className="rowtitle">{d.ref}</td>
                <td className="rowsub">{d.periode}</td>
                <td>{d.dateDeclaration || "—"}</td>
                <td>{d.dateLiquidation || "—"}</td>
                <td>{regimeLabel(d.regimeId)}</td>
                <td className="amount">{fmtLitres(d.quantite)}</td>
                <td className="amount">{fmtGNF(d.valorisation)}</td>
                <td className="rowsub">{d.statut}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

let daDraft: any = null;
function openDaModal() {
  daDraft = {
    ref: "", periode: "", regimeId: regimesActifs()[0]?.id || "ttc_reseau", produit: "Gasoil",
    quantite: "", dateDeclaration: DATA.today, dateLiquidation: "", valorisation: "",
  };
  openModal(<DaModal />);
}

function DaModal() {
  const [, tick] = useState(0);
  const s = daDraft;
  const upd = (p: any) => { Object.assign(s, p); tick((t) => t + 1); };
  const litres = parseInt(String(s.quantite).replace(/\D/g, ""), 10) || 0;
  const auto = valoriserCommande({ quantite: litres, produit: s.produit, regime: s.regimeId });
  return (
    <Modal
      title="Déclaration en douane (DA)"
      sub="Alignée sur le cycle des décades SONAP"
      footer={<>
        <button type="button" className="btn ghost" onClick={closeModal}>Annuler</button>
        <button type="button" className="btn gold" onClick={enregistrerDa}>Enregistrer</button>
      </>}
    >
      <Field label="Référence DA"><input className="field-input" value={s.ref} onChange={(e) => upd({ ref: e.target.value })} placeholder="DA-…" /></Field>
      <Field label="Période / décade"><input className="field-input" value={s.periode} onChange={(e) => upd({ periode: e.target.value })} placeholder="Ex : 1ère décade — décembre 2026" /></Field>
      <Field label="Régime">
        <select className="field-input" value={s.regimeId} onChange={(e) => upd({ regimeId: e.target.value })}>
          {regimesActifs().map((r) => <option key={r.id} value={r.id}>{r.nom}</option>)}
        </select>
      </Field>
      <Field label="Produit">
        <select className="field-input" value={s.produit} onChange={(e) => upd({ produit: e.target.value })}>
          <option>Gasoil</option><option>Essence</option>
        </select>
      </Field>
      <Field label="Quantité (litres)"><input className="field-input" value={s.quantite} onChange={(e) => upd({ quantite: e.target.value.replace(/\D/g, "") })} /></Field>
      <Field label="Date de déclaration"><input className="field-input" value={s.dateDeclaration} onChange={(e) => upd({ dateDeclaration: e.target.value })} /></Field>
      <Field label="Date de liquidation"><input className="field-input" value={s.dateLiquidation} onChange={(e) => upd({ dateLiquidation: e.target.value })} placeholder="Quand la douane liquide" /></Field>
      <div className="rowsub">Valorisation indicative (structure mensuelle) : <b>{fmtGNF(auto.montant)}</b></div>
    </Modal>
  );
}

async function enregistrerDa() {
  const s = daDraft;
  if (!s?.ref.trim() || !s.periode.trim()) { toast("Merci d'indiquer la référence et la période."); return; }
  const litres = parseInt(String(s.quantite).replace(/\D/g, ""), 10) || 0;
  const val = valoriserCommande({ quantite: litres, produit: s.produit, regime: s.regimeId });
  const row = {
    id: uid("da"), ref: s.ref.trim(), periode: s.periode.trim(), regimeId: s.regimeId, produit: s.produit,
    quantite: litres, dateDeclaration: s.dateDeclaration || null, dateLiquidation: s.dateLiquidation || null,
    valorisation: val.montant, statut: s.dateLiquidation ? "liquidee" : "declaree", filiale: FILIALE,
  };
  DATA.declarationsDouane = [...(DATA.declarationsDouane || []), row];
  closeModal();
  commit();
  await persistCarburant("declarations_douane");
  toast(`DA ${row.ref} enregistrée.`);
}

/* ------------------------------------------------------------------ */
/* 6. Enlèvements / dispatch log                                       */
/* ------------------------------------------------------------------ */
export function ViewOperations_enlevements() {
  const data = useData();
  const rows = sortiesJournalieres("").filter((s) => {
    const c = scoped(data.commandesClients).find((x: any) => x.ref === s.commandeRef);
    return !!c;
  });
  return (
    <Panel title="Journal des enlèvements" count={`${rows.length} citernes`} actions={<span className="rowsub"><Truck size={14} /> Dispatch &amp; lifting</span>}>
      <div className="rowsub" style={{ marginBottom: 10 }}>
        Chaque ligne reprend une citerne déjà gérée dans le circuit BL : expression de besoin, déclaration / liquidation douane, chargement, livraison, client prédestiné vs final, et destination (péréquation).
      </div>
      <TableWrap>
        <table>
          <thead>
            <tr>
              <th>BL</th><th>Commande</th><th>Expr. besoin</th><th>Décl. / liq. douane</th>
              <th>Chargement</th><th>Livraison</th>
              <th>Prédestiné</th><th>Final</th><th>Destination</th><th>Péréquation</th><th>Litres</th><th></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? <EmptyRow cols={12}>Aucun enlèvement — les citernes apparaissent dès qu'elles sont liquidées ou chargées.</EmptyRow> : null}
            {rows.map((s) => (
              <tr key={`${s.commandeRef}-${s.blRef}-${s.citerneIdx}`}>
                <td className="ref">{s.blRef}</td>
                <td className="rowtitle">{s.commandeRef}</td>
                <td className="rowsub">{s.dateExpressionBesoin || "—"}</td>
                <td className="rowsub">{[s.dateDeclaration, s.dateLiquidationDouane].filter(Boolean).join(" / ") || "—"}</td>
                <td className="rowsub">{s.dateChargement || "—"}</td>
                <td className="rowsub">{s.dateLivraison || "—"}</td>
                <td>{s.clientPredestine}</td>
                <td>{s.clientFinal}</td>
                <td className="rowsub">{s.destination || "—"}</td>
                <td className="amount">{s.perequation ? `${s.perequation} GNF/L` : "—"}</td>
                <td className="amount">{fmtLitres(s.litres)}</td>
                <td><button type="button" className="btn ghost sm" onClick={() => openEnlevementEdit(s.commandeRef, s.citerneIdx)}>Compléter</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

function openEnlevementEdit(commandeRef: string, idx: number) {
  const c = (DATA.commandesClients || []).find((x: any) => x.ref === commandeRef || x.id === commandeRef);
  if (!c?.citernes?.[idx]) return;
  const ct = c.citernes[idx];
  const draft = {
    commandeRef: c.ref,
    idx,
    clientPredestine: ct.clientPredestine || c.client || "",
    clientFinal: ct.clientFinal || c.client || "",
    regimePredestine: ct.regimePredestine || c.regime || "",
    regimeFinal: ct.regimeFinal || c.regime || "",
    dateExpressionBesoin: ct.dateExpressionBesoin || c.dateCreation || "",
    dateDeclaration: ct.dateDeclaration || "",
    dateLiquidationDouane: ct.dateLiquidationDouane || "",
    destination: c.destination || "",
  };
  openModal(<EnlevementEditModal draft={draft} />);
}

function EnlevementEditModal({ draft }: { draft: any }) {
  const [s, setS] = useState(draft);
  const upd = (p: any) => setS((prev: any) => ({ ...prev, ...p }));
  const pereq = perequationLitre(s.destination);
  return (
    <Modal
      title="Compléter l'enlèvement"
      sub={`${s.commandeRef} — citerne #${s.idx + 1}`}
      footer={<>
        <button type="button" className="btn ghost" onClick={closeModal}>Annuler</button>
        <AsyncButton className="btn gold" onClick={() => sauverEnlevement(s)}>Enregistrer</AsyncButton>
      </>}
    >
      <Field label="Date expression de besoin"><input className="field-input" value={s.dateExpressionBesoin} onChange={(e) => upd({ dateExpressionBesoin: e.target.value })} /></Field>
      <Field label="Date déclaration douane"><input className="field-input" value={s.dateDeclaration} onChange={(e) => upd({ dateDeclaration: e.target.value })} /></Field>
      <Field label="Date liquidation douane"><input className="field-input" value={s.dateLiquidationDouane} onChange={(e) => upd({ dateLiquidationDouane: e.target.value })} /></Field>
      <Field label="Client prédestiné"><input className="field-input" value={s.clientPredestine} onChange={(e) => upd({ clientPredestine: e.target.value })} /></Field>
      <Field label="Régime prédestiné">
        <select className="field-input" value={s.regimePredestine} onChange={(e) => upd({ regimePredestine: e.target.value })}>
          <option value="">—</option>
          {regimesActifs().map((r) => <option key={r.id} value={r.id}>{r.nom}</option>)}
        </select>
      </Field>
      <Field label="Client final"><input className="field-input" value={s.clientFinal} onChange={(e) => upd({ clientFinal: e.target.value })} /></Field>
      <Field label="Régime final">
        <select className="field-input" value={s.regimeFinal} onChange={(e) => upd({ regimeFinal: e.target.value })}>
          <option value="">—</option>
          {regimesActifs().map((r) => <option key={r.id} value={r.id}>{r.nom}</option>)}
        </select>
      </Field>
      <div className="rowsub">Destination (péréquation) : <b>{s.destination || "—"}</b> · {pereq ? `${pereq} GNF/L` : "aucun tarif"}</div>
    </Modal>
  );
}

async function sauverEnlevement(s: any) {
  const c = (DATA.commandesClients || []).find((x: any) => x.ref === s.commandeRef);
  if (!c?.citernes?.[s.idx]) return;
  const prev = JSON.parse(JSON.stringify(c.citernes));
  const ct = c.citernes[s.idx];
  Object.assign(ct, {
    clientPredestine: s.clientPredestine.trim() || null,
    clientFinal: s.clientFinal.trim() || null,
    regimePredestine: s.regimePredestine || null,
    regimeFinal: s.regimeFinal || null,
    dateExpressionBesoin: s.dateExpressionBesoin || null,
    dateDeclaration: s.dateDeclaration || null,
    dateLiquidationDouane: s.dateLiquidationDouane || null,
  });
  commit();
  closeModal();
  const ok = await dbUpdate("commandes_clients", c.ref, { citernes: c.citernes });
  if (!ok) {
    c.citernes = prev;
    commit();
    toast("Échec — les dates / clients de l'enlèvement n'ont pas été enregistrés.");
    return;
  }
  toast("Enlèvement mis à jour.");
}

/* ------------------------------------------------------------------ */
/* Valuation helper exposed to order form                               */
/* ------------------------------------------------------------------ */
export function ApercuValorisation({ quantite, produit, regime, destination }: {
  quantite: string; produit: string; regime: string; destination?: string;
}) {
  const litres = parseInt(String(quantite || "").replace(/\D/g, ""), 10) || 0;
  if (!litres || !produit || !regime) return null;
  const v = valoriserCommande({ quantite: litres, produit, regime, destination, inclurePerequation: false });
  if (!v.prixUnitaire) {
    return <div className="rowsub" style={{ marginTop: 8 }}><Scale size={13} /> Aucun prix officiel pour ce régime dans la structure du mois — saisissez le montant à la main ou mettez à jour la structure des prix.</div>;
  }
  return (
    <div className="rowsub" style={{ marginTop: 8 }}>
      <Scale size={13} /> Valorisation automatique : <b>{fmtGNF(v.montant)}</b> ({fmtLitres(litres)} × {v.prixUnitaire.toLocaleString("fr-FR")} GNF/L — {v.regimeNom}).
    </div>
  );
}
