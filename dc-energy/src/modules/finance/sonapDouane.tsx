import { useState } from "react";
import { Plus } from "lucide-react";
import { DATA, commit, saveSetting, useData } from "@/store/data";
import { currentRole } from "@/store/session";
import { dbInsert, dbUpdate, nextRefFrais } from "@/lib/db";
import { toast, openModal, closeModal, Modal, openErrorBanner } from "@/lib/ui";
import { fmtGNF, fmtGNF2, uid } from "@/lib/format";
import { Tag, hasPosteValeur, posteValeur, postesAyantsDroit, referentielAyantsDroitComplet, regimeLabel } from "@/lib/statuts";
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
  if (!referentielAyantsDroitComplet(regimeId, produit)) return [];
  return postesAyantsDroit().map((poste) => {
    const prixLitre = posteValeur(poste, regimeId, produit);
    return { poste, prixLitre, montant: Math.round(prixLitre * quantite) };
  });
}

export function ViewComptable_factureSonap() {
  const data = useData();
  const list = data.facturesSonap || [];
  const postes = postesAyantsDroit();
  const peutModifier = ["comptable", "dg", "dga", "administrateur"].includes(currentRole()?.key || "");
  return (
    <>
      <Panel
        title="Référentiel des ayants droit"
        count={postes.length ? "Référentiel chargé depuis la base" : "Référentiel vide en base"}
        actions={peutModifier ? <button className="btn gold sm" onClick={() => openPosteAyantDroitModal()}><Plus size={14} /> Ajouter un poste</button> : null}
      >
        <div className="rowsub" style={{ marginBottom: 10 }}>Chaque litre facturé par SONAP intègre des composantes qui reviennent de droit à des tiers (État, fonds publics) et non à DC Energy. Ces taux et bénéficiaires sont enregistrés en base et utilisés pour calculer la répartition.</div>
        <TableWrap>
          <table>
            <thead><tr><th>Poste</th><th>Ayant droit</th><th>TTC Réseau</th><th>Minier</th><th>Ambassades</th><th>EDG</th>{peutModifier ? <th></th> : null}</tr></thead>
            <tbody>
              {postes.length === 0 ? <EmptyRow cols={peutModifier ? 7 : 6}>Aucun poste n'a été chargé. Vérifiez la configuration en base et appliquez la migration de données si le référentiel n'existe pas.</EmptyRow> : null}
              {postes.map((p) => (
                <tr key={p.id}>
                  <td className="rowtitle">{p.label}</td>
                  <td className="rowsub">{p.ayantDroit}</td>
                  <td className="amount">{hasPosteValeur(p, "ttc_reseau", "Gasoil") ? fmtGNF2(posteValeur(p, "ttc_reseau", "Gasoil")) : "—"}</td>
                  <td className="amount">{hasPosteValeur(p, "minier", "Gasoil") ? fmtGNF2(posteValeur(p, "minier", "Gasoil")) : "—"}</td>
                  <td className="amount">{hasPosteValeur(p, "ambassades", "Gasoil") ? fmtGNF2(posteValeur(p, "ambassades", "Gasoil")) : "—"}</td>
                  <td className="amount">{hasPosteValeur(p, "edg", "Gasoil") ? fmtGNF2(posteValeur(p, "edg", "Gasoil")) : "—"}</td>
                  {peutModifier ? <td><button className="btn ghost sm" onClick={() => openPosteAyantDroitModal(p.id)}>Modifier</button></td> : null}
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
                    <td className="amount">{breakdown.length ? fmtGNF(totalTiers) : "—"}</td>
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

function openPosteAyantDroitModal(id?: string) {
  const poste = id ? postesAyantsDroit().find((item) => item.id === id) : undefined;
  if (id && !poste) {
    toast("Ce poste n'est plus disponible dans le référentiel.");
    return;
  }
  openModal(<PosteAyantDroitModal poste={poste} />);
}

function PosteAyantDroitModal({ poste }: { poste?: ReturnType<typeof postesAyantsDroit>[number] }) {
  const regimes = DATA.structurePrixCarburant?.regimes || [];
  const [label, setLabel] = useState(poste?.label || "");
  const [ayantDroit, setAyantDroit] = useState(poste?.ayantDroit || "");
  const [rates, setRates] = useState<Record<string, { gasoil: string; essence: string }>>(() =>
    Object.fromEntries(regimes.map((regime: any) => [
      regime.id,
      {
        gasoil: poste?.parRegime?.[regime.id] == null ? "" : String(poste.parRegime[regime.id]),
        essence: poste?.essence?.[regime.id] == null ? "" : String(poste.essence[regime.id]),
      },
    ])),
  );

  const submit = async () => {
    const labelFinal = label.trim();
    const ayantDroitFinal = ayantDroit.trim();
    if (!labelFinal || !ayantDroitFinal) {
      toast("Indiquez le poste et son ayant droit.");
      return;
    }
    if (regimes.length === 0) {
      toast("Aucun régime carburant n'est configuré en base.");
      return;
    }

    const id = poste?.id || labelFinal.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    if (!id) {
      toast("Le poste doit avoir un nom valide.");
      return;
    }
    const currentPosts = postesAyantsDroit();
    if (!poste && currentPosts.some((item) => item.id === id)) {
      toast("Un poste portant ce nom existe déjà.");
      return;
    }

    const parRegime = { ...(poste?.parRegime || {}) };
    const essence = { ...(poste?.essence || {}) };
    for (const regime of regimes) {
      const rate = rates[regime.id] || { gasoil: "", essence: "" };
      const gasoilText = rate.gasoil.trim().replace(/\s/g, "").replace(",", ".");
      const gasoil = Number(gasoilText);
      if (!gasoilText || !Number.isFinite(gasoil) || gasoil < 0) {
        toast(`Saisissez un taux Gasoil valide pour le régime « ${regime.nom} ».`);
        return;
      }
      parRegime[regime.id] = gasoil;

      const essenceText = rate.essence.trim().replace(/\s/g, "").replace(",", ".");
      if (!essenceText) {
        delete essence[regime.id];
      } else {
        const essenceRate = Number(essenceText);
        if (!Number.isFinite(essenceRate) || essenceRate < 0) {
          toast(`Saisissez un taux Essence valide pour le régime « ${regime.nom} » ou laissez-le vide.`);
          return;
        }
        essence[regime.id] = essenceRate;
      }
    }

    const nextPoste = {
      id,
      label: labelFinal,
      ayantDroit: ayantDroitFinal,
      parRegime,
      ...(Object.keys(essence).length ? { essence } : {}),
    };
    const nextPosts = poste
      ? currentPosts.map((item) => item.id === poste.id ? nextPoste : item)
      : [...currentPosts, nextPoste];
    const previousStructure = DATA.structurePrixCarburant;
    const nextStructure = { ...previousStructure, postesAyantsDroit: nextPosts };
    DATA.structurePrixCarburant = nextStructure;
    commit();

    const saved = await saveSetting("structure_prix_carburant", nextStructure);
    if (!saved) {
      DATA.structurePrixCarburant = previousStructure;
      commit();
      return;
    }

    closeModal();
    toast(`Poste « ${labelFinal} » enregistré en base.`);
  };

  return (
    <Modal
      width={760}
      title={poste ? "Modifier un poste ayant droit" : "Ajouter un poste ayant droit"}
      sub="Les taux sont enregistrés avec la structure des prix carburant en base."
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <AsyncButton className="btn gold" busyLabel="Enregistrement..." onClick={submit}>Enregistrer</AsyncButton>
      </>}
    >
      <Grid cols={2}>
        <Field label="Poste"><input type="text" className="field-input" value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
        <Field label="Ayant droit"><input type="text" className="field-input" value={ayantDroit} onChange={(e) => setAyantDroit(e.target.value)} /></Field>
      </Grid>
      <div className="rowsub" style={{ margin: "8px 0" }}>Taux en GNF/L. Laissez Essence vide pour reprendre le taux Gasoil.</div>
      <div style={{ maxHeight: 360, overflow: "auto" }}>
        <TableWrap>
          <table>
            <thead><tr><th>Régime</th><th>Gasoil (GNF/L)</th><th>Essence (GNF/L)</th></tr></thead>
            <tbody>
              {regimes.map((regime: any) => (
                <tr key={regime.id}>
                  <td className="rowtitle">{regime.nom}</td>
                  <td><input type="number" min="0" step="any" className="field-input" value={rates[regime.id]?.gasoil || ""} onChange={(e) => setRates((current) => ({ ...current, [regime.id]: { ...(current[regime.id] || { gasoil: "", essence: "" }), gasoil: e.target.value } }))} /></td>
                  <td><input type="number" min="0" step="any" className="field-input" value={rates[regime.id]?.essence || ""} onChange={(e) => setRates((current) => ({ ...current, [regime.id]: { ...(current[regime.id] || { gasoil: "", essence: "" }), essence: e.target.value } }))} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </div>
    </Modal>
  );
}

export let sonapState: any = null;

export function openFactureSonapModal() {
  const regimes = DATA.structurePrixCarburant?.regimes || [];
  const regimeId = regimes.find((regime: any) => regime.id === "ttc_reseau")?.id || regimes[0]?.id || "";
  sonapState = { ref: "", produit: "Gasoil", regimeId, quantite: "", montantTotal: "", dateFacture: "" };
  drawFactureSonapModal();
}

function FactureSonapModal() {
  const [, setTick] = useState(0);
  const s = sonapState;
  const upd = (patch: any) => { Object.assign(sonapState, patch); setTick((t) => t + 1); };
  const quantite = parseInt(s.quantite, 10) || 0;
  const breakdown = sonapBreakdown(s.regimeId, s.produit, quantite);
  const referentielComplet = referentielAyantsDroitComplet(s.regimeId, s.produit);
  const totalBreakdown = breakdown.reduce((sum, b) => sum + b.montant, 0);
  return (
    <Modal
      width={640}
      title="Nouvelle facture SONAP"
      sub="La répartition par ayant droit se calcule automatiquement selon le régime et la quantité."
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <AsyncButton className="btn gold" busyLabel="Enregistrement en cours..." disabled={!referentielComplet} onClick={factureSonapSubmit}>Enregistrer</AsyncButton>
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
      {!referentielComplet ? <div className="rowsub" style={{ marginBottom: 8, color: "var(--red-dark)" }}>Les taux de ce régime ou de ce produit ne sont pas complets en base. Complétez le référentiel avant d'enregistrer la facture.</div> : null}
      <div style={{ maxHeight: 220, overflowY: "auto", border: "1px solid var(--gray-100)", borderRadius: 8, padding: "8px 10px", marginBottom: 10 }}>
        {breakdown.length === 0 ? <div className="rowsub">Répartition indisponible.</div> : null}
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
  if (!referentielAyantsDroitComplet(s.regimeId, s.produit)) {
    toast("Les taux du référentiel ayants droit doivent être complets en base avant l'enregistrement.");
    return;
  }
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
  return <Tag bg={x.bg} color={x.c} className={d.statut === "payee" ? "tag-complete" : ""}>{x.l}</Tag>;
}

export function ViewComptable_decadeDouane() {
  const data = useData();
  const list = data.decadesDouanes || [];
  return (
    <Panel title="Gestion décade douane" actions={<button className="btn gold sm" onClick={() => openDecadeDouaneModal()}><Plus size={14} /> Nouvelle décade</button>}>
      <div className="rowsub" style={{ marginBottom: 10 }}>Déclaration périodique (par tranche de 10 jours) des volumes vendus et des droits de douane dus, calculés à partir de la structure des prix par régime.</div>
      <TableWrap>
        <table>
          <thead><tr><th>Période</th><th>Régime</th><th>Quantité</th><th>Droits de douane dus</th><th>Déclaration</th><th>Liquidation</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={8}>Aucune décade enregistrée.</EmptyRow> : null}
            {list.map((d: any) => (
              <tr key={d.id}>
                <td className="rowtitle">{d.periode}</td>
                <td className="rowsub">{regimeLabel(d.regimeId)}</td>
                <td className="amount">{Number(d.quantite).toLocaleString("fr-FR")} L</td>
                <td className="amount">{fmtGNF(d.droitsDus)}</td>
                <td className="rowsub">{d.dateDeclaration || "—"}</td>
                <td className="rowsub">{d.dateLiquidation || "—"}</td>
                <td>{decadeStatutBadge(d)}</td>
                <td>
                  {d.statut === "a_declarer" ? <button className="btn ghost sm" onClick={() => decadeDeclarer(d.id)}>Marquer déclarée</button> : null}
                  {d.statut === "declaree" && !d.dateLiquidation ? <button className="btn ghost sm" onClick={() => decadeLiquider(d.id)}>Marquer liquidée</button> : null}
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
  const regimes = DATA.structurePrixCarburant?.regimes || [];
  const regimeId = regimes.find((regime: any) => regime.id === "ttc_reseau")?.id || regimes[0]?.id || "";
  decadeState = { periode: "", regimeId, produit: "Gasoil", quantite: "" };
  drawDecadeDouaneModal();
}

function decadeDroits(s: any) {
  const quantite = parseInt(s.quantite, 10) || 0;
  const posteDouane = postesAyantsDroit().find((p) => p.id === "droits_douane");
  const configurationComplete = hasPosteValeur(posteDouane, s.regimeId, s.produit);
  const prixLitre = posteValeur(posteDouane, s.regimeId, s.produit);
  return { quantite, prixLitre, droitsDus: Math.round(prixLitre * quantite), configurationComplete };
}

function DecadeDouaneModal() {
  const [, setTick] = useState(0);
  const s = decadeState;
  const upd = (patch: any) => { Object.assign(decadeState, patch); setTick((t) => t + 1); };
  const { prixLitre, droitsDus, configurationComplete } = decadeDroits(s);
  return (
    <Modal
      title="Nouvelle décade douane"
      sub="Direction Générale des Douanes — déclaration par tranche de 10 jours"
      footer={<>
        <button className="btn ghost" onClick={closeModal}>Annuler</button>
        <button className="btn gold" disabled={!configurationComplete} onClick={decadeDouaneSubmit}>Enregistrer</button>
      </>}
    >
      <Field label="Période">
        <input type="text" className="field-input" value={s.periode} onChange={(e) => upd({ periode: e.target.value })} placeholder="Ex : 1ère décade — Août 2026 (01 au 10)" />
      </Field>
      <ProduitRegimeFields produit={s.produit} regimeId={s.regimeId} onProduit={(v) => upd({ produit: v })} onRegime={(v) => upd({ regimeId: v })} regimeLabelText="Régime dominant" />
      <Field label="Quantité totale vendue sur la période (litres)">
        <input type="text" className="field-input" value={s.quantite} onChange={(e) => upd({ quantite: e.target.value.replace(/\D/g, "") })} placeholder="Ex : 380000" />
      </Field>
      {!configurationComplete ? <div className="rowsub" style={{ color: "var(--red-dark)" }}>Le taux douanier de ce régime/produit n'est pas renseigné en base. Complétez le référentiel avant d'enregistrer.</div> : null}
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
  const { quantite, droitsDus, configurationComplete } = decadeDroits(s);
  if (!configurationComplete) { toast("Le taux douanier requis n'est pas configuré en base."); return; }
  if (!s.periode || !quantite) { toast("Merci de compléter la période et la quantité."); return; }
  const newD: any = { id: uid("dec"), periode: s.periode, regimeId: s.regimeId, produit: s.produit, quantite, droitsDus, statut: "a_declarer", dateDeclaration: null, dateLiquidation: null, apRef: null };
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

export function decadeLiquider(id: string) {
  const d = (DATA.decadesDouanes || []).find((x: any) => x.id === id);
  if (!d) return;
  const prev = d.dateLiquidation;
  d.dateLiquidation = DATA.today;
  toast(`${d.periode} — liquidation douanière enregistrée.`);
  commit();
  dbUpdate("decades_douanes", d.id, { date_liquidation: d.dateLiquidation }, "id").then((ok) => {
    if (!ok) {
      d.dateLiquidation = prev;
      /* Column may not exist yet on older DBs — keep the local date for the UI. */
      toast(`Liquidation notée localement. Si la colonne date_liquidation manque en base, appliquez la migration carburant.`);
      commit();
    }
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
