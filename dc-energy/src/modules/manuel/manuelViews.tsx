/* Screens required by the DC Energy procedure manual, on top of the existing modules. */
import { useEffect, useState } from "react";
import { dossierEnRetard, getAppConfig } from "@/store/appConfig";
import { DATA, commit, persistCaisse, persistProcedureState, scoped, useData } from "@/store/data";
import { isExecutiveConsult } from "@/store/positionAccess";
import { currentDirection, currentPerson, currentProfile, go } from "@/store/session";
// currentDirection() already resolves to acting-as for DG/DGA
import { dbInsert, dbUpdate, nextRefFrais, sb } from "@/lib/db";
import { toast, closeModal, openModal, Modal } from "@/lib/ui";
import { exportToExcel } from "@/lib/documents";
import { FILIALE } from "@/lib/config";
import { fmtGNF, fmtLitres, parseFrenchDateObj, todayISOGuinee, uid } from "@/lib/format";
import { workflowStageLabel } from "@/lib/workflowApproval";
import { Panel, Kpi, KpiGrid, TableWrap, EmptyRow, Empty } from "@/components/kit";
import { stockEnAttentePar } from "@/modules/operations/helpers";
import { ciSodBloque } from "@/modules/controle/ciControl";
import { refuserSortie, visasDe, viserControle, viserDG } from "@/store/sortiesArgent";
import { openNouvelleSortieCaisse } from "@/modules/comptable/sorties";

function ensureManuel() {
  if (!DATA.caisse) DATA.caisse = { ouverture: null, mouvements: [], appros: [], comptages: [] };
  DATA.caisse.mouvements = DATA.caisse.mouvements || [];
  DATA.caisse.appros = DATA.caisse.appros || [];
  DATA.caisse.comptages = DATA.caisse.comptages || [];
  DATA.restesAPayer = DATA.restesAPayer || [];
  DATA.demandesSupprimees = DATA.demandesSupprimees || [];
  DATA.historiqueValidations = DATA.historiqueValidations || [];
}

export function logValidation(entry: { dossier: string; action: string; montant?: number; motif?: string }) {
  ensureManuel();
  DATA.historiqueValidations.unshift({
    ...entry, journalId: "local", qui: currentPerson(), quand: `${DATA.today} ${DATA.heure}`, iso: todayISOGuinee(), direction: currentDirection(),
  });
  void dbInsert("journal_validations", {
    dossier: entry.dossier, action: entry.action, montant: entry.montant ?? null, motif: entry.motif || null,
    direction: currentDirection(), filiale: FILIALE,
  });
}

/** The controller never decides a file he created — règles SoD production (profil / identité). */
export function controleNePeutPasDecider(ref: string, ...auteurs: (string | null | undefined)[]) {
  return ciSodBloque(ref, auteurs);
}

export function archiverSuppression(row: { ref: string; titre?: string; motif?: string; ap?: string[]; typeAchat?: string; fournisseur?: string; montant?: number; etape?: string }) {
  ensureManuel();
  DATA.demandesSupprimees.unshift({
    ...row,
    journalId: "local",
    supprimePar: currentPerson(),
    supprimeLe: `${DATA.today} ${DATA.heure}`,
  });
  void dbInsert("suppressions_demandes", {
    ref: row.ref, titre: row.titre || null, motif: row.motif || null, ap: row.ap || [], type_achat: row.typeAchat || null,
    fournisseur: row.fournisseur || null, montant: row.montant ?? null, etape: row.etape || null, filiale: FILIALE,
  });
}

function dateDe(v: any): Date | null {
  if (!v) return null;
  const iso = Date.parse(String(v));
  if (!Number.isNaN(iso)) return new Date(iso);
  return parseFrenchDateObj(v);
}

function joursOuvresDepuis(d: Date): number {
  let n = 0;
  const cur = new Date(d);
  const now = new Date();
  while (cur < now) {
    cur.setDate(cur.getDate() + 1);
    if (cur <= now && cur.getDay() !== 0 && cur.getDay() !== 6) n += 1;
  }
  return n;
}

/** Délai maximum au Contrôle Interne (manuel §7.2) — valeurs lues dans la config CI. */
export function delaiCILimite(delai: "24h" | "48h" | "5j"): { heures?: number; joursOuvres?: number; label: string } {
  const cfg = getAppConfig();
  if (delai === "5j") {
    const jours = Math.max(1, Number(cfg.delaiCiLongJours) || 5);
    return { joursOuvres: jours, label: `${jours} jour${jours > 1 ? "s" : ""} ouvré${jours > 1 ? "s" : ""}` };
  }
  const heures = Math.max(1, Number(delai === "24h" ? cfg.delaiCiCourtHeures : cfg.delaiCiStandardHeures) || (delai === "24h" ? 24 : 48));
  return { heures, label: `${heures}h` };
}

export function delaiCIDepasse(depuis: any, delai: "24h" | "48h" | "5j"): boolean {
  const d = dateDe(depuis);
  if (!d) return false;
  const lim = delaiCILimite(delai);
  if (lim.joursOuvres != null) return joursOuvresDepuis(d) > lim.joursOuvres;
  return Date.now() - d.getTime() > (lim.heures || 24) * 3600000;
}

export function DelaiCI({ depuis, delai }: { depuis: any; delai: "24h" | "48h" | "5j" }) {
  if (!delaiCIDepasse(depuis, delai)) return null;
  return <div className="lateflag">Délai dépassé ({delaiCILimite(delai).label})</div>;
}

function sauverProcedure() {
  commit();
  void persistProcedureState().then((ok) => {
    if (!ok) toast("Échec d'enregistrement de la caisse / restes à payer — réessaie.");
  });
}

const decaissementsCaisseEnCours = new Set<string>();

/** Sortie de caisse liée à un décaissement. « Payé par banque » ne touche pas le solde. */
export async function sortieCaisseDecaissement(ref: string, montant: number, parBanque: boolean): Promise<boolean> {
  ensureManuel();
  if (!ref || !Number.isFinite(montant) || montant <= 0) {
    toast("Le montant ou la référence du décaissement est invalide.");
    return false;
  }
  if (parBanque) {
    if (DATA.caisse.mouvements.some((m: any) => m.dossier === ref)) {
      toast(`Un mouvement de caisse existe déjà pour ${ref} ; le paiement ne peut pas être requalifié en paiement bancaire.`);
      return false;
    }
    return true;
  }
  if (decaissementsCaisseEnCours.has(ref)) {
    toast(`La sortie de caisse liée à ${ref} est déjà en cours d'enregistrement.`);
    return false;
  }
  decaissementsCaisseEnCours.add(ref);
  try {
    const mouvementsExistants = DATA.caisse.mouvements.filter((m: any) => m.dossier === ref);
    if (mouvementsExistants.length > 1) {
      toast(`Plusieurs mouvements de caisse existent déjà pour ${ref}. Vérifiez la caisse avant de confirmer.`);
      return false;
    }
    const mouvementExistant = mouvementsExistants[0];
    if (mouvementExistant) {
      if (mouvementExistant.sens !== "sortie" || Number(mouvementExistant.montant) !== montant) {
        toast(`Un mouvement de caisse incompatible existe déjà pour ${ref}. Vérifiez la caisse avant de confirmer.`);
        return false;
      }
    } else {
      if (DATA.caisse.ouverture == null) {
        toast(`La sortie de caisse liée à ${ref} ne peut pas être enregistrée sans solde d'ouverture. Le statut reste inchangé.`);
        return false;
      }
      DATA.caisse.mouvements.push({
        sens: "sortie", libelle: `Décaissement ${ref}`, montant, date: DATA.today, iso: todayISOGuinee(),
        par: currentPerson(), piece: true, dossier: ref,
      });
      commit();
    }

    const ok = await persistCaisse();
    if (!ok) toast(`Échec d'enregistrement de la sortie de caisse liée à ${ref}. Le statut reste inchangé ; réessayez.`);
    return ok;
  } finally {
    decaissementsCaisseEnCours.delete(ref);
  }
}

function soldeCaisse(): number | null {
  ensureManuel();
  const c = DATA.caisse;
  if (c.ouverture == null) return null;
  return c.mouvements.reduce((s: number, m: any) => s + (m.sens === "entree" ? m.montant : -m.montant), c.ouverture);
}

function citernes() {
  const rows: { c: any; ct: any; idx: number }[] = [];
  scoped<any>(DATA.commandesClients).forEach((c) => {
    (c.citernes || []).forEach((ct: any, idx: number) => {
      if (ct.quantite) rows.push({ c, ct, idx });
    });
  });
  return rows;
}

export function ViewStockTempsReel() {
  const data = useData();
  ensureManuel();
  const stock = data.stockCarburant || {};
  const attente = stockEnAttentePar();
  const rows = citernes();
  const enRoute = rows.filter((r) => (r.ct.statut || "") === "chargee" || (r.ct.statut || "") === "en_livraison");
  const nonCharges = rows.filter((r) => (r.ct.statut || "en_attente") === "liquidee");
  const gapdRestant = (data.gapd || []).reduce((s: number, g: any) => s + Math.max(0, (g.quantiteLitres || 0) - (g.quantiteMiseADispositionCumulee || 0)), 0);
  const dernier = (data.rapprochementsStock || []).slice().sort((a: any, b: any) => String(b.date).localeCompare(String(a.date)))[0];
  const gapd = data.gapd || [];
  const cumulMAD = gapd.reduce((s: number, g: any) => s + (Number(g.quantiteMiseADispositionCumulee) || 0), 0);
  const mouvements = (data.mouvementsStock || []).slice().reverse().slice(0, 15);
  return (
    <>
      <Panel title="Stock carburant en temps réel" sub="Consultation — stock physique (mis à disposition SONAP − sorties des BL liquidés ± ajustements), garantie GAPD, dernier inventaire.">
        <KpiGrid>
          <Kpi label="Gasoil disponible" value={fmtLitres(stock.Gasoil || 0)} tone={(stock.Gasoil || 0) < 0 ? "danger" : undefined} />
          <Kpi label="Essence disponible" value={fmtLitres(stock.Essence || 0)} tone={(stock.Essence || 0) < 0 ? "danger" : undefined} />
          <Kpi label="Cumul mis à disposition" value={fmtLitres(cumulMAD)} />
          <Kpi label="Garantie GAPD restante" value={fmtLitres(gapdRestant)} />
          <Kpi label="En attente SONAP" value={fmtLitres((attente.Gasoil || 0) + (attente.Essence || 0))} />
          <Kpi label="BL liquidés non chargés" value={String(nonCharges.length)} />
          <Kpi label="En route" value={String(enRoute.length)} />
          <Kpi label="Dernier inventaire" value={dernier ? `${dernier.produit} · écart ${fmtLitres(dernier.ecart)}` : "—"} sub={dernier?.date || "Aucun rapprochement physique"} tone={dernier && dernier.ecart ? "danger" : undefined} />
        </KpiGrid>
      </Panel>
      <Panel title="GAPD" count={`${gapd.length}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Réf.</th><th>Produit</th><th>Facture SONAP</th><th>Garanti</th><th>Restant</th><th>Montant</th><th>Lettre</th></tr></thead>
            <tbody>
              {gapd.length === 0 ? <EmptyRow cols={7}>Aucune GAPD.</EmptyRow> : null}
              {gapd.map((g: any) => {
                const restant = Math.max(0, (g.quantiteLitres || 0) - (g.quantiteMiseADispositionCumulee || 0));
                return (
                  <tr key={g.id}>
                    <td className="ref">{g.ref}</td><td>{g.typeProduit}</td>
                    <td>{g.factureSonapRef || <span className="lateflag">Sans facture SONAP</span>}</td>
                    <td>{fmtLitres(g.quantiteLitres)}</td>
                    <td>{fmtLitres(restant)}{restant === 0 ? <div className="lateflag">Volume garanti épuisé</div> : null}</td>
                    <td className="amount">{fmtGNF(g.montant)}</td><td className="rowsub">{g.lettreStatut}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Derniers mouvements" count={`${mouvements.length}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Date</th><th>Type</th><th>Produit</th><th>Quantité</th><th>Référence</th></tr></thead>
            <tbody>
              {mouvements.length === 0 ? <EmptyRow cols={5}>Aucun mouvement de stock.</EmptyRow> : null}
              {mouvements.map((m: any, i: number) => (
                <tr key={i}>
                  <td className="rowsub">{m.date}</td>
                  <td>{m.type}{/ajust/i.test(String(m.type)) ? <div className="lateflag">Ajustement</div> : null}</td>
                  <td>{m.produit}</td><td>{fmtLitres(m.quantite)}</td><td className="ref">{m.reference}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

export function ViewGestionStockConsult() {
  const data = useData();
  const stock = data.stockCarburant || {};
  const mouvements = (data.mouvementsStock || []).slice().reverse();
  return (
    <Panel title="Gestion de stock & GAPD — consultation" sub="Même vue que les Opérations, sans saisie. Les sorties suivent les BL livrés ; un chargement non encore liquidé sort du stock au passage « Chargé » (Transit).">
      <KpiGrid>
        <Kpi label="Gasoil" value={fmtLitres(stock.Gasoil || 0)} />
        <Kpi label="Essence" value={fmtLitres(stock.Essence || 0)} />
      </KpiGrid>
      <TableWrap>
        <table>
          <thead><tr><th>Date</th><th>Type</th><th>Produit</th><th>Quantité</th><th>Référence</th></tr></thead>
          <tbody>
            {mouvements.length === 0 ? <EmptyRow cols={5}>Aucun mouvement de stock.</EmptyRow> : null}
            {mouvements.slice(0, 40).map((m: any, i: number) => (
              <tr key={i}><td>{m.date}</td><td>{m.type}</td><td>{m.produit}</td><td>{fmtLitres(m.quantite)}</td><td className="ref">{m.reference}</td></tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export function ViewHistoriqueValidations() {
  useData();
  ensureManuel();
  const synthese: any[] = [
    ...(DATA.workflowApprovals || []).map((h: any) => ({
      dossier: h.dossier, action: `${workflowStageLabel(h.stage)} — ${h.decision === "rejected" ? "refusée" : "approuvée"}`,
      qui: [h.qui, h.role].filter(Boolean).join(" · "), quand: h.quand, motif: h.motif,
    })),
    ...DATA.historiqueValidations,
  ];
  (DATA.demandes || []).forEach((d: any) => {
    if (d.dgConfirmePar) synthese.push({ dossier: d.ref, action: "Confirmation achat", qui: d.dgConfirmePar, quand: d.dgConfirmeLe, montant: d.montant });
    if (d.achatsValidePar) synthese.push({ dossier: d.ref, action: "Validation Achats", qui: d.achatsValidePar, quand: d.achatsValideLe, montant: d.montant });
  });
  (DATA.paiements || []).forEach((p: any) => {
    if (p.statut === "autorisee" || p.statut === "payee") synthese.push({ dossier: p.ref, action: p.directive ? "Autorisation partielle" : "Autorisation paiement", qui: p.autorisePar || "Direction", quand: p.autoriseLe || "—", montant: p.montantAutorise || p.montant, motif: p.directive, autre: true });
  });
  const lignes = synthese.map((h) => {
    const d = dateDe(h.iso) || dateDe(String(h.quand || "").replace(/\s+\d{1,2}:\d{2}$/, ""));
    const autre = h.autre ?? (h.direction ? h.direction !== "controle" : !(DATA.historiqueValidations || []).includes(h));
    return { ...h, type: typeHistorique(h.action), mois: d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` : "", autre };
  });
  return <HistoriqueTable lignes={lignes} />;
}

function typeHistorique(action: string): string {
  const a = String(action || "").toLowerCase();
  if (a.includes("décaissement")) return "Décaissements";
  if (a.includes("seuil") || a.includes("bon de commande")) return "Commandes clients";
  if (a.includes("contrat de travail") || a.includes("employé")) return "Ressources humaines";
  if (a.includes("contrat")) return "Contrats";
  if (a.includes("rapprochement")) return "Rapprochements bancaires";
  if (a.includes("recherche de prix") || a.includes("international") || a.includes("changement bancaire")) return "Achats internationaux";
  if (a.includes("fournisseur") || a.includes("transporteur")) return "Fournisseurs";
  if (a.includes("caisse") || a.includes("appro")) return "Caisse";
  if (a.includes("conforme") || a.includes("autorisation")) return "Autorisations de paiement";
  if (a.includes("achat")) return "Demandes d'achat";
  return "Autre";
}

function HistoriqueTable({ lignes }: { lignes: any[] }) {
  const [type, setType] = useState("");
  const [mois, setMois] = useState("");
  const [autres, setAutres] = useState(currentDirection() !== "controle");
  const types = Array.from(new Set(lignes.map((l) => l.type))).sort();
  const moisListe = Array.from(new Set(lignes.map((l) => l.mois).filter(Boolean))).sort().reverse();
  const visibles = lignes.filter((l) => (autres || !l.autre) && (!type || l.type === type) && (!mois || l.mois === mois));
  const exporter = () => exportToExcel(
    "historique_validations",
    ["Date", "Dossier", "Type", "Filiale", "Montant", "Action", "Auteur", "Motif"],
    visibles.map((h) => [h.quand || "", h.dossier, h.type, h.filiale || FILIALE, h.montant || "", h.action, h.qui, h.motif || ""]),
  );
  return (
    <Panel title="Historique des validations" count={`${visibles.length}`} sub="Qui, quand, montant, motif. Cet historique ne se modifie pas."
      actions={<button className="btn ghost sm" type="button" onClick={exporter}>Export Excel</button>}>
      <div className="toolbar-row" style={{ marginBottom: 10, gap: 10, alignItems: "center" }}>
        <select className="field-input" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Tous les types</option>
          {types.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select className="field-input" value={mois} onChange={(e) => setMois(e.target.value)}>
          <option value="">Tous les mois</option>
          {moisListe.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <label className="rowsub" style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={autres} onChange={(e) => setAutres(e.target.checked)} />
          Voir aussi les actions des autres directions
        </label>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Date</th><th>Dossier</th><th>Type</th><th>Filiale</th><th>Montant</th><th>Action</th><th>Auteur</th><th>Motif</th></tr></thead>
          <tbody>
            {visibles.length === 0 ? <EmptyRow cols={8}>Aucune validation enregistrée.</EmptyRow> : null}
            {visibles.map((h, i) => (
              <tr key={i}>
                <td>{h.quand || "—"}</td>
                <td className="ref">
                  {h.dossier ? (
                    <button type="button" className="btn ghost sm" onClick={() => { void import("@/modules/controle/ciHub").then((m) => m.openDossier360(String(h.dossier))); }}>
                      {h.dossier}
                    </button>
                  ) : "—"}
                </td>
                <td>{h.type}</td><td>{h.filiale || FILIALE}</td>
                <td className="amount">{h.montant ? fmtGNF(h.montant) : "—"}</td><td>{h.action}</td><td>{h.qui}</td><td className="rowsub">{h.motif || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export function ViewDemandesSupprimees() {
  useData();
  ensureManuel();
  const [demandesAchats, setDemandesAchats] = useState<any[]>([]);
  useEffect(() => {
    void sb.from("deletion_requests").select("*").eq("target_table", "demandes_achat").eq("status", "executed")
      .order("reviewed_at", { ascending: false })
      .then(({ data }) => setDemandesAchats(data || []));
  }, []);
  const locales = DATA.demandesSupprimees.filter((d: any) => d.typeAchat !== "international");
  const list = [
    ...locales.map((d: any) => ({
      le: d.supprimeLe, ref: d.ref, objet: d.titre, montant: d.montant, fournisseur: d.fournisseur, etape: d.etape,
      ap: (d.ap || []).join(", "), motif: d.motif, par: d.supprimePar,
    })),
    ...demandesAchats.map((r: any) => {
      const s = r.target_snapshot || {};
      const offre = typeof s.offre_retenue === "string" ? (() => { try { return JSON.parse(s.offre_retenue); } catch { return null; } })() : s.offre_retenue;
      return {
        le: r.reviewed_at ? new Date(r.reviewed_at).toLocaleString("fr-FR") : "", ref: r.target_ref || s.ref, objet: s.titre || s.objet,
        montant: Number(s.montant) || 0, fournisseur: offre?.fournisseur || "", etape: s.statut, ap: "",
        motif: r.reason, par: [r.requested_by_name, r.reviewed_by_name].filter(Boolean).join(" → "),
      };
    }),
  ];
  return (
    <Panel title="Demandes d'achat supprimées" count={`${list.length}`} sub="Date, demande, montant, fournisseur, étape du circuit, AP supprimées avec elle, motif, auteur.">
      {list.length === 0 ? <Empty>Aucune suppression.</Empty> : (
        <TableWrap>
          <table>
            <thead><tr><th>Date</th><th>Demande</th><th>Montant</th><th>Fournisseur</th><th>Étape</th><th>AP supprimées</th><th>Motif</th><th>Auteur</th></tr></thead>
            <tbody>
              {list.map((d: any, i: number) => (
                <tr key={`${d.ref}-${i}`}>
                  <td className="rowsub">{d.le || "—"}</td>
                  <td><div className="ref">{d.ref}</div><div className="rowsub">{d.objet || ""}</div></td>
                  <td className="amount">{d.montant ? fmtGNF(d.montant) : "—"}</td>
                  <td>{d.fournisseur || "—"}</td>
                  <td className="rowsub">{d.etape || "—"}</td>
                  <td className="rowsub">{d.ap || "—"}</td>
                  <td>{d.motif || "—"}</td>
                  <td className="rowsub">{d.par || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Panel>
  );
}

export function ViewCaisseJournal() {
  useData();
  ensureManuel();
  const c = DATA.caisse;
  const solde = soldeCaisse();
  const [ouverture, setOuverture] = useState("");
  const [libelle, setLibelle] = useState("");
  const [montant, setMontant] = useState("");
  const enregistrerOuverture = () => {
    const n = Number(String(ouverture).replace(/\s/g, ""));
    if (!n) { toast("Saisis le solde d'ouverture au 01/11/2026."); return; }
    c.ouverture = n;
    c.ouvertureLe = "2026-11-01";
    sauverProcedure();
    toast("Solde d'ouverture enregistré. La caisse démarre au 1er novembre 2026.");
  };
  const mouvement = (sens: "entree" | "sortie") => {
    if (c.ouverture == null) { toast("Saisis d'abord le solde d'ouverture."); return; }
    const n = Number(String(montant).replace(/\s/g, ""));
    if (!n || !libelle.trim()) { toast("Libellé et montant obligatoires, avec pièce."); return; }
    c.mouvements.push({ sens, libelle, montant: n, date: DATA.today, iso: todayISOGuinee(), par: currentPerson(), piece: true });
    setLibelle(""); setMontant("");
    sauverProcedure();
  };
  const compter = () => {
    if (solde == null) return;
    const compte = Number(prompt("Montant compté (GNF)") || "");
    if (!compte) return;
    const ecart = compte - solde;
    const explication = ecart ? prompt("Écart constaté — explication écrite obligatoire") || "" : "";
    if (ecart && !explication.trim()) { toast("Un écart exige une explication écrite."); return; }
    const row = { journalId: "local", date: DATA.today, iso: todayISOGuinee(), compte, solde, ecart, explication, par: currentPerson() };
    c.comptages.push(row);
    if (ecart) c.mouvements.push({ sens: ecart > 0 ? "entree" : "sortie", libelle: `Ajustement inventaire — ${explication}`, montant: Math.abs(ecart), date: DATA.today, iso: todayISOGuinee(), par: currentPerson(), piece: true });
    sauverProcedure();
    void dbInsert("caisse_comptages", { date: DATA.today, compte, solde, ecart, surprise: false, explication: explication || null, filiale: FILIALE }).then((ins) => {
      if (!ins) {
        c.comptages = c.comptages.filter((x: any) => x !== row);
        toast("Échec — le comptage n'a pas été enregistré, réessaie.");
        commit();
        return;
      }
      row.journalId = ins.id;
      commit();
    });
  };
  return (
    <>
      <Panel title="Caisse — solde & journal" sub="Suivi à partir du 1er novembre 2026. Tant que le solde d'ouverture manque, la caisse affiche 0.">
        <KpiGrid>
          <Kpi label="Solde" value={solde == null ? "0 GNF" : fmtGNF(solde)} sub={solde == null ? "Solde d'ouverture non saisi" : `Ouverture ${fmtGNF(c.ouverture)}`} />
          <Kpi label="Comptages" value={String(c.comptages.length)} />
        </KpiGrid>
        {c.ouverture == null && (
          <div className="r-grid" style={{ marginTop: 12 }}>
            <input className="field-input" placeholder="Solde d'ouverture au 01/11/2026 (GNF)" value={ouverture} onChange={(e) => setOuverture(e.target.value)} />
            <button className="btn gold" type="button" onClick={enregistrerOuverture}>Enregistrer le solde d'ouverture</button>
          </div>
        )}
        <div className="toolbar-row">
          <input className="field-input" placeholder="Libellé (pièce obligatoire)" value={libelle} onChange={(e) => setLibelle(e.target.value)} />
          <input className="field-input" placeholder="Montant" value={montant} onChange={(e) => setMontant(e.target.value)} />
          <button className="btn gold sm" type="button" onClick={() => mouvement("entree")}>+ Entrée</button>
          <button className="btn ghost sm" type="button" onClick={() => openNouvelleSortieCaisse()} title="Toute sortie est soumise au Contrôle interne puis au DG / DGA">− Sortie (à valider)</button>
          <button className="btn ghost sm" type="button" onClick={compter}>Comptage de caisse</button>
        </div>
        <TableWrap>
          <table>
            <thead><tr><th>Date</th><th>Libellé</th><th>Sens</th><th>Montant</th><th>Par</th></tr></thead>
            <tbody>
              {c.mouvements.length === 0 ? <EmptyRow cols={5}>Aucun mouvement.</EmptyRow> : null}
              {c.mouvements.slice().reverse().map((m: any, i: number) => (
                <tr key={i}><td>{m.date}</td><td>{m.libelle}</td><td>{m.sens}</td><td className="amount">{fmtGNF(m.montant)}</td><td>{m.par}</td></tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

function moisDe(v: any): string {
  const d = dateDe(v);
  return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` : "";
}

async function viserApproCI(a: any) {
  if (controleNePeutPasDecider(a.ref, a.par)) return;
  if (!(await viserControle(a.ref, a.par))) return;
  logValidation({ dossier: a.ref, action: "Approvisionnement de caisse conforme — transmis au DG", montant: a.montant });
  toast(`${a.ref} vérifié — transmis au DG / DGA pour accord.`);
}

async function refuserApproCI(a: any) {
  if (controleNePeutPasDecider(a.ref, a.par)) return;
  const motif = (prompt("Motif du refus (obligatoire)") || "").trim();
  if (!motif) { toast("Le refus exige un motif."); return; }
  if (!(await refuserSortie(a.ref, "controle", motif))) return;
  a.statut = "refusee";
  a.motif = motif;
  sauverProcedure();
  logValidation({ dossier: a.ref, action: "Approvisionnement de caisse refusé (Contrôle)", montant: a.montant, motif });
  toast(`${a.ref} refusé — retour au Comptable.`);
}

function ApprosConsultation() {
  useData();
  ensureManuel();
  const appros = DATA.caisse.appros;
  const [mois, setMois] = useState("");
  const moisListe = Array.from(new Set(appros.map((a: any) => moisDe(a.iso || a.date)).filter(Boolean))).sort().reverse() as string[];
  const list = appros.filter((a: any) => !mois || moisDe(a.iso || a.date) === mois);
  const aViser = list.filter((a: any) => a.statut === "attente_direction" && !visasDe(a.ref).controle && !visasDe(a.ref).refus);
  const groupes: [string, (a: any) => boolean][] = [
    ["À viser (Contrôle interne)", (a) => a.statut === "attente_direction" && !visasDe(a.ref).controle && !visasDe(a.ref).refus],
    ["Visés — en attente Direction", (a) => a.statut === "attente_direction" && !!visasDe(a.ref).controle],
    ["Accordées, non réceptionnées", (a) => a.statut === "accordee"],
    ["Reçues", (a) => a.statut === "recue"],
    ["Refusées", (a) => a.statut === "refusee" || !!visasDe(a.ref).refus],
  ];
  const alertesDe = (a: any) => {
    const out: string[] = [];
    if (a.statut === "recue" && a.montantRecu !== (a.montantAccorde ?? a.montant)) out.push("Reçu ≠ accordé");
    if (a.statut === "accordee" && a.dateAccord && (Date.now() - Date.parse(a.dateAccord)) / 86400000 > 7) out.push("Réception non confirmée > 7 j");
    if (a.soldeDemande != null && a.soldeDemande >= a.montant) out.push("Caisse déjà suffisante");
    return out;
  };
  return (
    <Panel
      title="Approvisionnements de caisse"
      count={`${aViser.length} à viser`}
      sub="Vérifie ou refuse chaque demande avant transmission au DG / DGA. Circuit : Comptable → Contrôle → Direction → réception."
      actions={<select className="field-input" value={mois} onChange={(e) => setMois(e.target.value)}>
        <option value="">Tous les mois</option>
        {moisListe.map((m) => <option key={m} value={m}>{m}</option>)}
      </select>}
    >
      {groupes.map(([titre, f]) => {
        const rows = list.filter(f);
        const actions = titre.startsWith("À viser");
        return (
          <div key={titre} style={{ marginBottom: 14 }}>
            <div className="rowsub" style={{ fontWeight: 700, margin: "6px 0" }}>{titre} ({rows.length})</div>
            <TableWrap>
              <table>
                <thead>
                  <tr>
                    <th>Réf.</th><th>Demandé</th><th>Solde à la demande</th><th>Décision</th><th>Réception</th><th>Motif</th><th>Alertes</th>
                    {actions ? <th></th> : null}
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? <EmptyRow cols={actions ? 8 : 7}>Aucune demande.</EmptyRow> : null}
                  {rows.map((a: any) => (
                    <tr key={a.ref}>
                      <td><div className="ref">{a.ref}</div><div className="rowsub">{a.date} · {a.par}</div><div className="rowsub">{a.prevu || ""}</div></td>
                      <td className="amount">{fmtGNF(a.montant)}</td>
                      <td>{a.soldeDemande == null ? "—" : fmtGNF(a.soldeDemande)}</td>
                      <td className="rowsub">{a.montantAccorde != null ? `${fmtGNF(a.montantAccorde)} · ${a.decidePar || "Direction"} · ${a.source || "—"}` : visasDe(a.ref).controle ? `Visé CI · ${visasDe(a.ref).controle!.par}` : "—"}</td>
                      <td className="rowsub">{a.montantRecu != null ? `${fmtGNF(a.montantRecu)} · ${a.pieceReception ? "Pièce jointe" : "Sans pièce"}` : "—"}</td>
                      <td className="rowsub">{a.motif || visasDe(a.ref).refus?.motif || "—"}</td>
                      <td>{alertesDe(a).map((x) => <div key={x} className="lateflag">{x}</div>)}</td>
                      {actions ? (
                        <td style={{ whiteSpace: "nowrap" }}>
                          <button className="btn gold sm" type="button" onClick={() => void viserApproCI(a)}>Viser → DG</button>{" "}
                          <button className="btn danger sm" type="button" onClick={() => void refuserApproCI(a)}>Refuser</button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </div>
        );
      })}
    </Panel>
  );
}

export function ViewApprosCaisse({ decide = false }: { decide?: boolean }) {
  useData();
  ensureManuel();
  if (!decide && currentDirection() === "controle") return <ApprosConsultation />;
  const appros = DATA.caisse.appros;
  return (
    <Panel title="Approvisionnements de caisse" count={`${appros.length}`} sub="Le Comptable demande, la Direction accorde ou refuse avec motif, le Comptable confirme la réception réelle des fonds.">
      {!decide && <button className="btn gold sm" type="button" style={{ marginBottom: 12 }} onClick={() => openModal(<DemandeApproModal />)}>Demander un approvisionnement</button>}
      <TableWrap>
        <table>
          <thead><tr><th>Réf.</th><th>Montant</th><th>Urgence</th><th>Statut</th><th>Solde à la demande</th><th></th></tr></thead>
          <tbody>
            {appros.length === 0 ? <EmptyRow cols={6}>Aucune demande.</EmptyRow> : null}
            {appros.map((a: any) => (
              <tr key={a.ref}>
                <td className="ref">{a.ref}</td>
                <td className="amount">{fmtGNF(a.montantAccorde ?? a.montant)}</td>
                <td>{a.urgence}</td>
                <td>{a.statut}{dossierEnRetard(a.jours) ? " · retard" : ""}</td>
                <td>{a.soldeDemande == null ? "—" : fmtGNF(a.soldeDemande)}</td>
                <td>
                  {decide && a.statut === "attente_direction" && !visasDe(a.ref).controle && <span className="rowsub">{visasDe(a.ref).refus ? `Refusé par le Contrôle : ${visasDe(a.ref).refus!.motif}` : "En attente du Contrôle interne"}</span>}
                  {decide && a.statut === "attente_direction" && !!visasDe(a.ref).controle && (
                    <>
                      <button className="btn gold sm" type="button" onClick={() => void deciderAppro(a, true)}>Accorder</button>{" "}
                      <button className="btn danger sm" type="button" onClick={() => void deciderAppro(a, false)}>Refuser</button>
                    </>
                  )}
                  {!decide && a.statut === "accordee" && <button className="btn gold sm validate-action" type="button" onClick={() => receptionner(a)}>Confirmer la réception</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

function DemandeApproModal() {
  const [montant, setMontant] = useState("");
  const [prevu, setPrevu] = useState("");
  const [urgence, setUrgence] = useState("normal");
  return (
    <Modal title="Demander un approvisionnement" footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" onClick={() => {
      const n = Number(montant.replace(/\s/g, ""));
      if (!n || !prevu.trim()) { toast("Montant et dépenses prévues sont obligatoires."); return; }
      ensureManuel();
      DATA.caisse.appros.unshift({
        ref: `APR-${Date.now().toString().slice(-6)}`, montant: n, prevu, urgence, statut: "attente_direction",
        soldeDemande: soldeCaisse(), jours: 0, date: DATA.today, iso: todayISOGuinee(), par: currentPerson(),
      });
      sauverProcedure(); closeModal(); toast("Demande transmise au Contrôle interne, puis au DG / DGA.");
    }}>Transmettre</button></>}>
      <div className="field"><label className="field-label">Montant</label><input className="field-input" value={montant} onChange={(e) => setMontant(e.target.value)} /></div>
      <div className="field"><label className="field-label">Dépenses prévues</label><textarea className="field-input" value={prevu} onChange={(e) => setPrevu(e.target.value)} /></div>
      <div className="field"><label className="field-label">Urgence</label>
        <select className="field-input" value={urgence} onChange={(e) => setUrgence(e.target.value)}><option value="normal">Normale</option><option value="urgent">Urgente</option></select>
      </div>
    </Modal>
  );
}

async function deciderAppro(a: any, ok: boolean) {
  if (!visasDe(a.ref).controle) { toast(`${a.ref} : l'approvisionnement doit d'abord être vérifié par le Contrôle interne.`); return; }
  if (!ok) {
    const motif = prompt("Motif du refus (obligatoire)");
    if (!motif?.trim()) { toast("Le refus exige un motif."); return; }
    if (!(await refuserSortie(a.ref, "dg", motif))) return;
    a.statut = "refusee"; a.motif = motif;
    sauverProcedure();
    logValidation({ dossier: a.ref, action: "Approvisionnement de caisse refusé (DG/DGA)", montant: a.montant, motif });
    toast(`${a.ref} refusé — retour au Comptable.`);
    return;
  }
  const reduit = prompt("Montant accordé (laisser vide pour le montant demandé)", String(a.montant));
  const n = Number(String(reduit || a.montant).replace(/\s/g, ""));
  if (!n) return;
  if (!(await viserDG(a.ref))) return;
  a.montantAccorde = n;
  a.decidePar = currentPerson();
  a.source = prompt("Source des fonds") || "Caisse Direction";
  a.statut = "accordee";
  a.dateAccord = todayISOGuinee();
  sauverProcedure();
  logValidation({ dossier: a.ref, action: "Appro de caisse accordé", montant: n });
  toast(`${a.ref} accordé — le Comptable peut confirmer la réception.`);
}

function receptionner(a: any) {
  const recu = Number(String(prompt("Montant réellement reçu", String(a.montantAccorde || a.montant)) || "").replace(/\s/g, ""));
  if (!recu) return;
  ensureManuel();
  if (DATA.caisse.ouverture == null) { toast("Saisis d'abord le solde d'ouverture de la caisse."); return; }
  a.statut = "recue"; a.montantRecu = recu; a.dateReception = todayISOGuinee();
  DATA.caisse.mouvements.push({ sens: "entree", libelle: `Réception appro ${a.ref}`, montant: recu, date: DATA.today, iso: todayISOGuinee(), par: currentPerson(), piece: true });
  sauverProcedure();
  toast("Fonds reçus — la caisse est augmentée du montant réel.");
}

export function ViewSituationCaisse() {
  useData();
  const solde = soldeCaisse();
  return (
    <Panel title="Situation de caisse" sub="Lecture Direction. Un appro demandé alors que la caisse contient déjà le montant doit être questionné.">
      <Kpi label="Solde actuel" value={solde == null ? "0 GNF" : fmtGNF(solde)} sub={solde == null ? "Ouverture manquante — alerte Contrôle Interne" : "Depuis le 01/11/2026"} />
    </Panel>
  );
}

export function ViewControleCaisses() {
  useData();
  ensureManuel();
  const solde = soldeCaisse();
  const c = DATA.caisse;
  const alertes: { g: "Élevée" | "Moyenne" | "Faible"; t: string }[] = [];
  const add = (g: "Élevée" | "Moyenne" | "Faible", t: string) => alertes.push({ g, t });
  if (c.ouverture == null) add("Moyenne", "Caisse sans solde d'ouverture.");
  if (solde != null && solde < 0) add("Élevée", "Solde de caisse négatif.");
  const ageJours = (iso?: string) => {
    if (!iso) return null;
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return null;
    return Math.floor((Date.now() - t) / 86400000);
  };
  c.appros.forEach((a: any) => {
    const depuis = ageJours(a.dateAccord);
    const delaiFonds = Math.max(1, Number(getAppConfig().fondsNonRecusJours) || 7);
    if (a.statut === "accordee" && (depuis == null || depuis >= delaiFonds)) add("Élevée", `${a.ref} : approvisionnement accordé${depuis != null ? ` depuis ${depuis} jour(s)` : ""}, réception jamais confirmée.`);
    if (a.statut === "recue" && a.montantRecu !== (a.montantAccorde ?? a.montant)) add("Élevée", `${a.ref} : montant reçu en caisse différent du montant accordé par la Direction.`);
    if (a.soldeDemande != null && a.soldeDemande >= a.montant) add("Moyenne", `${a.ref} : approvisionnement demandé alors que la caisse contenait déjà assez.`);
  });
  const sansPiece = c.mouvements.filter((m: any) => m.sens === "sortie" && (!m.libelle || m.piece === false)).length;
  if (sansPiece) add("Faible", `${sansPiece} sortie(s) de caisse sans justificatif.`);
  const dernier = c.comptages.slice(-1)[0];
  const depuisComptage = ageJours(dernier?.iso);
  const depuisOuverture = ageJours(c.ouvertureLe);
  const delaiComptage = Math.max(1, Number(getAppConfig().comptageCaisseJours) || 30);
  if (c.ouverture != null && !dernier && depuisOuverture != null && depuisOuverture > delaiComptage) add("Moyenne", `Caisse non comptée depuis plus de ${delaiComptage} jours.`);
  else if (depuisComptage != null && depuisComptage > delaiComptage) add("Moyenne", `Caisse non comptée depuis ${depuisComptage} jours.`);
  const ecarts90 = c.comptages.filter((x: any) => x.ecart && (ageJours(x.iso) ?? 999) <= 90);
  if (ecarts90.length >= 2) add("Élevée", "Au moins deux comptages avec écart sur les 90 derniers jours.");
  c.comptages.filter((x: any) => x.surprise && x.ecart && (ageJours(x.iso) ?? 999) <= 90)
    .forEach((x: any) => add("Élevée", `Comptage surprise du ${x.date} avec écart de ${fmtGNF(x.ecart)}.`));
  const ordre = { "Élevée": 0, "Moyenne": 1, "Faible": 2 };
  alertes.sort((a, b) => ordre[a.g] - ordre[b.g]);
  let courant = c.ouverture ?? 0;
  const journal = c.mouvements.map((m: any) => {
    courant += m.sens === "entree" ? m.montant : -m.montant;
    return { ...m, solde: courant };
  }).reverse();
  return (
    <>
      <Panel title="Contrôle des caisses" sub="Lecture seule, sauf deux actions : comptage surprise et ouverture d'une anomalie. Le comptage surprise ne modifie pas le solde."
        actions={<>
          <button className="btn gold sm" type="button" disabled={solde == null} title={solde == null ? "Le Comptable doit d'abord saisir le solde d'ouverture de la caisse." : undefined} onClick={() => openModal(<ComptageSurpriseModal solde={solde ?? 0} />)}>Comptage surprise</button>{" "}
          <button className="btn ghost sm" type="button" onClick={() => go("nouvelle_anomalie")}>Ouvrir une anomalie</button>
        </>}>
        <KpiGrid>
          <Kpi label="Solde théorique DC Energy" value={solde == null ? "0" : fmtGNF(solde)} tone={alertes.length ? "danger" : "success"} sub={solde == null ? "Solde d'ouverture non saisi" : undefined} />
          <Kpi label="Dernier comptage" value={dernier ? fmtGNF(dernier.compte) : "—"} sub={dernier ? `${dernier.date} · écart ${fmtGNF(dernier.ecart || 0)}` : "Aucun comptage"} />
          <Kpi label="Appros en cours" value={String(c.appros.filter((a: any) => a.statut === "attente_direction" || a.statut === "accordee").length)} />
          <Kpi label="Alertes" value={String(alertes.length)} tone={alertes.length ? "danger" : undefined} />
        </KpiGrid>
        {alertes.map((a) => (
          <div key={a.t} className={`alert-box ${a.g === "Faible" ? "" : "danger"}`} style={{ marginBottom: 8 }}><b>{a.g}</b> — {a.t}</div>
        ))}
      </Panel>
      <Panel title="Journal de caisse" count={`${journal.length}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Date</th><th>Opération</th><th>Entrée</th><th>Sortie</th><th>Solde</th><th>Auteur</th><th>Pièce</th></tr></thead>
            <tbody>
              {journal.length === 0 ? <EmptyRow cols={7}>Aucun mouvement.</EmptyRow> : null}
              {journal.map((m: any, i: number) => (
                <tr key={i}>
                  <td className="rowsub">{m.date}</td><td>{m.libelle || "—"}</td>
                  <td className="amount">{m.sens === "entree" ? fmtGNF(m.montant) : ""}</td>
                  <td className="amount">{m.sens === "sortie" ? fmtGNF(m.montant) : ""}</td>
                  <td className="amount">{fmtGNF(m.solde)}</td><td className="rowsub">{m.par}</td>
                  <td>{m.piece === false || !m.libelle ? <span className="lateflag">Manquante</span> : "Oui"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

function ComptageSurpriseModal({ solde }: { solde: number }) {
  const [compte, setCompte] = useState("");
  const [temoin, setTemoin] = useState("");
  const [observations, setObservations] = useState("");
  const [busy, setBusy] = useState(false);
  const enregistrer = async () => {
    const n = Number(String(compte).replace(/\s/g, ""));
    if (!n && n !== 0) { toast("Saisissez le montant compté."); return; }
    if (!String(compte).trim() || !temoin.trim()) { toast("Montant compté et nom du témoin sont obligatoires."); return; }
    setBusy(true);
    const ecart = n - solde;
    const ok = await dbInsert("caisse_comptages", {
      date: DATA.today, compte: n, solde, ecart, surprise: true, temoin: temoin.trim(), observations: observations.trim() || null, filiale: FILIALE,
    });
    if (!ok) { setBusy(false); toast("Échec — le comptage surprise n'a pas été enregistré, réessaie."); return; }
    DATA.caisse.comptages.push({ journalId: ok.id, date: DATA.today, iso: todayISOGuinee(), compte: n, solde, ecart, surprise: true, par: ok.auteur || currentPerson(), temoin: temoin.trim(), observations: observations.trim() });
    if (ecart) {
      const ref = await nextRefFrais("anomalies", "ANOM-2026-", DATA.anomalies);
      const description = `Comptage surprise : écart de caisse de ${fmtGNF(ecart)} (compté ${fmtGNF(n)}, théorique ${fmtGNF(solde)}). Témoin : ${temoin.trim()}.${observations.trim() ? ` ${observations.trim()}` : ""}`;
      const newA: any = {
        id: uid("anom"), ref, filiale: FILIALE, type: "Trésorerie", description, source: "Caisse", dateDetection: todayISOGuinee(),
        responsable: null, action: null, echeance: null, statut: "ouverte", dateCloture: null, creePar: currentPerson(),
      };
      const ins = await dbInsert("anomalies", { ref, filiale: FILIALE, type: "Trésorerie", description, source: "Caisse", date_detection: todayISOGuinee(), statut: "ouverte", cree_par: currentPerson() });
      if (ins) { newA.id = ins.id; DATA.anomalies = [...(DATA.anomalies || []), newA]; }
    }
    commit();
    setBusy(false);
    closeModal();
    toast(ecart ? "Écart constaté — anomalie Trésorerie ouverte. Le solde n'est pas modifié." : "Comptage surprise conforme.");
  };
  return (
    <Modal title="Comptage surprise" sub={`Solde théorique : ${fmtGNF(solde)}. Enregistré à votre nom, sans modifier le solde.`}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" disabled={busy} onClick={() => void enregistrer()}>Enregistrer</button></>}>
      <div className="field"><label className="field-label">Montant compté (GNF)</label><input className="field-input" value={compte} onChange={(e) => setCompte(e.target.value)} /></div>
      <div className="field"><label className="field-label">Témoin présent</label><input className="field-input" value={temoin} onChange={(e) => setTemoin(e.target.value)} /></div>
      <div className="field"><label className="field-label">Observations</label><textarea className="field-input" value={observations} onChange={(e) => setObservations(e.target.value)} /></div>
    </Modal>
  );
}

export function ViewRestesAPayer() {
  useData();
  ensureManuel();
  const list = DATA.restesAPayer;
  return (
    <Panel title="Restes à payer (directives DG)" sub="Part non autorisée (RÉF-R1). La resoumettre à la Direction au moment de payer la suite.">
      <TableWrap>
        <table>
          <thead><tr><th>Réf.</th><th>Origine</th><th>Montant</th><th>Directive</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={6}>Aucun reste à payer.</EmptyRow> : null}
            {list.map((r: any) => (
              <tr key={r.ref}>
                <td className="ref">{r.ref}</td><td>{r.origine}</td><td className="amount">{fmtGNF(r.montant)}</td><td className="rowsub">{r.directive}</td><td>{r.statut}</td>
                <td>{r.statut === "reste_a_payer" && <button className="btn gold sm" type="button" onClick={() => { r.statut = "resoumis"; logValidation({ dossier: r.ref, action: "Reste resoumis à la Direction", montant: r.montant }); sauverProcedure(); toast(`${r.ref} resoumis à la Direction.`); }}>Resoumettre</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export function ViewBCCharges() {
  useData();
  const rows = citernes().filter((r) => r.ct.statut === "chargee" || r.ct.statut === "en_livraison" || r.ct.statut === "livree" || r.ct.dateChargement);
  return (
    <Panel title="BC chargés par le transitaire" sub="Temps réel : date, n° BC, n° BL, client, plaque, chauffeur, téléphone, en route ou livré.">
      <TableWrap>
        <table>
          <thead><tr><th>Chargé le</th><th>BC</th><th>BL</th><th>Client</th><th>Plaque</th><th>Chauffeur</th><th>Tél.</th><th>État</th></tr></thead>
          <tbody>
            {rows.length === 0 ? <EmptyRow cols={8}>Aucune citerne chargée.</EmptyRow> : null}
            {rows.map(({ c, ct, idx }) => (
              <tr key={c.id + idx}>
                <td>{ct.dateChargement || "—"}</td>
                <td className="ref">{c.ref}</td>
                <td>{ct.numeroBLReel || "—"}</td>
                <td>{c.client}</td>
                <td>{ct.plaque || "—"}</td>
                <td>{ct.chauffeur || c.chauffeur || "—"}</td>
                <td>{ct.telephone || "—"}</td>
                <td>{ct.statut === "livree" ? "Livrée" : "En route"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

function douzeDerniersMois(): string[] {
  const out: string[] = [];
  const d = new Date();
  for (let i = 0; i < 12; i++) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    d.setDate(1);
    d.setMonth(d.getMonth() - 1);
  }
  return out;
}

const MOIS_LABEL = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const moisLabel = (m: string) => `${MOIS_LABEL[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

export function ViewVentesMois() {
  useData();
  const mois12 = douzeDerniersMois();
  const [base, setBase] = useState<"bl" | "factures">("factures");
  const [mois, setMois] = useState(mois12[0]);
  const [client, setClient] = useState("");
  const commandes = scoped<any>(DATA.commandesClients);
  const creances = scoped<any>(DATA.creances);
  const produitDe = (x: any) => (/essence/i.test(`${x.produitCarburant || x.produit || ""} ${x.objet || ""}`) ? "Essence" : "Gasoil");

  const toutes = base === "bl"
    ? commandes.flatMap((c) => {
      const citernes = (c.citernes || []).filter((ct: any) => ct.livre || ct.statut === "livree");
      const totalL = (c.citernes || []).reduce((s: number, ct: any) => s + (Number(ct.quantite) || 0), 0) || 1;
      return citernes.map((ct: any) => {
        const litres = Number(ct.quantite) || 0;
        return {
          ref: ct.numeroBLReel || ct.ref || c.ref, client: c.client, produit: produitDe(c), litres,
          montant: Math.round((Number(c.montant) || 0) * litres / totalL), encaisse: 0,
          mois: moisDe(ct.dateLivraison), nonFacturee: !c.factureClientRef,
        };
      });
    })
    : creances.map((f) => ({
      ref: f.ref, client: f.client, produit: produitDe(f), litres: Number(f.quantite) || 0,
      montant: Number(f.montant) || 0, encaisse: Number(f.montantEncaisse) || 0, mois: moisDe(f.dateFacturation), nonFacturee: false,
    }));
  const sansDate = toutes.filter((l) => !l.mois).length;
  const lignes = toutes.filter((l) => l.mois === mois && (!client || l.client === client));
  const total = lignes.reduce((s, l) => s + l.montant, 0);
  const litres = lignes.reduce((s, l) => s + l.litres, 0);
  const encaisse = base === "factures" ? lignes.reduce((s, l) => s + l.encaisse, 0) : 0;
  const ouvertes = creances.filter((f) => (!client || f.client === client) && (Number(f.montant) || 0) > (Number(f.montantEncaisse) || 0));
  const solde = ouvertes.reduce((s, f) => s + (Number(f.montant) || 0) - (Number(f.montantEncaisse) || 0), 0);
  const echu = ouvertes.filter((f) => f.echeance && Date.parse(f.echeance) < Date.now())
    .reduce((s, f) => s + (Number(f.montant) || 0) - (Number(f.montantEncaisse) || 0), 0);
  const encaissementsMois = creances.filter((f) => !client || f.client === client)
    .flatMap((f) => f.historiqueEncaissements || [])
    .filter((h: any) => moisDe(h.date) === mois)
    .reduce((s: number, h: any) => s + (Number(h.montant) || 0), 0);

  const prixMoyen = (rows: any[]) => {
    const l = rows.reduce((s, r) => s + r.litres, 0);
    return l ? Math.round(rows.reduce((s, r) => s + r.montant, 0) / l) : 0;
  };
  const parProduit = ["Gasoil", "Essence"].map((p) => {
    const rows = lignes.filter((l) => l.produit === p);
    const fac = rows.reduce((s, r) => s + r.montant, 0);
    const enc = rows.reduce((s, r) => s + r.encaisse, 0);
    return { p, n: rows.length, litres: rows.reduce((s, r) => s + r.litres, 0), prix: prixMoyen(rows), fac, enc, solde: fac - enc };
  });
  const clients = Array.from(new Set(lignes.map((l) => l.client))).sort();
  const parClient = clients.map((nom) => {
    const rows = lignes.filter((l) => l.client === nom);
    const fac = rows.reduce((s, r) => s + r.montant, 0);
    const enc = rows.reduce((s, r) => s + r.encaisse, 0);
    const cl = (DATA.clients || {})[nom] || {};
    return { nom, fac, enc, solde: fac - enc, encours: Number(cl.encours) || 0, seuil: Number(cl.seuilCredit) || 0 };
  });
  const prixRef: Record<string, number> = { Gasoil: parProduit[0].prix, Essence: parProduit[1].prix };
  const prixAnormal = (l: any) => {
    if (!l.litres || !prixRef[l.produit]) return false;
    const p = l.montant / l.litres;
    return Math.abs(p - prixRef[l.produit]) / prixRef[l.produit] > 0.15;
  };
  const tousClients = Array.from(new Set(toutes.map((l) => l.client))).sort();

  return (
    <>
      <Panel title="Ventes DC Energy du mois & soldes" sub="Consultation. Tout constat devient une anomalie."
        actions={<>
          <select className="field-input" value={base} onChange={(e) => setBase(e.target.value as "bl" | "factures")}>
            <option value="factures">Ventes facturées</option>
            <option value="bl">Ventes livrées</option>
          </select>{" "}
          <select className="field-input" value={mois} onChange={(e) => setMois(e.target.value)}>
            {mois12.map((m) => <option key={m} value={m}>{moisLabel(m)}</option>)}
          </select>{" "}
          <select className="field-input" value={client} onChange={(e) => setClient(e.target.value)}>
            <option value="">Tous les clients</option>
            {tousClients.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </>}>
        <KpiGrid>
          <Kpi label="Ventes du mois" value={fmtGNF(total)} sub={`${lignes.length} vente${lignes.length > 1 ? "s" : ""} · ${fmtLitres(litres)}`} />
          <Kpi label="Déjà encaissé" value={base === "factures" ? fmtGNF(encaisse) : "—"} sub={base === "factures" && total ? `${Math.round((encaisse / total) * 100)} % recouvré` : "Sur les ventes facturées"} />
          <Kpi label="Solde à encaisser" value={fmtGNF(solde)} sub={`dont échu ${fmtGNF(echu)}`} tone={echu > 0 ? "danger" : undefined} />
          <Kpi label="Encaissements reçus dans le mois" value={fmtGNF(encaissementsMois)} />
        </KpiGrid>
        {sansDate > 0 ? <div className="alert-box danger" style={{ marginTop: 10 }}>{sansDate} vente{sansDate > 1 ? "s" : ""} sans date, comptée{sansDate > 1 ? "s" : ""} dans aucun mois.</div> : null}
      </Panel>
      <Panel title="Par produit">
        <TableWrap>
          <table>
            <thead><tr><th>Produit</th><th>Ventes</th><th>Litres</th><th>Prix moyen au litre</th><th>Facturé</th><th>Encaissé</th><th>Solde</th></tr></thead>
            <tbody>
              {parProduit.map((r) => (
                <tr key={r.p}><td className="rowtitle">{r.p}</td><td>{r.n}</td><td>{fmtLitres(r.litres)}</td><td>{r.prix ? fmtGNF(r.prix) : "—"}</td><td className="amount">{fmtGNF(r.fac)}</td><td className="amount">{fmtGNF(r.enc)}</td><td className="amount">{fmtGNF(r.solde)}</td></tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Par client">
        <TableWrap>
          <table>
            <thead><tr><th>Client</th><th>Facturé</th><th>Encaissé</th><th>Solde</th><th>Encours total</th><th>Seuil</th></tr></thead>
            <tbody>
              {parClient.length === 0 ? <EmptyRow cols={6}>Aucune vente ce mois.</EmptyRow> : null}
              {parClient.map((r) => (
                <tr key={r.nom}>
                  <td className="rowtitle">{r.nom}{r.seuil > 0 && r.encours > r.seuil ? <div className="lateflag">Au-dessus du seuil</div> : null}</td>
                  <td className="amount">{fmtGNF(r.fac)}</td><td className="amount">{fmtGNF(r.enc)}</td><td className="amount">{fmtGNF(r.solde)}</td>
                  <td className="amount">{fmtGNF(r.encours)}</td><td className="amount">{r.seuil ? fmtGNF(r.seuil) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Détail des ventes" count={`${lignes.length}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Réf.</th><th>Client</th><th>Produit</th><th>Litres</th><th>Montant</th><th></th></tr></thead>
            <tbody>
              {lignes.length === 0 ? <EmptyRow cols={6}>Aucune vente sur cette base pour ce mois.</EmptyRow> : null}
              {lignes.map((l, i) => (
                <tr key={i}>
                  <td className="ref">{l.ref}</td><td>{l.client}</td><td>{l.produit}</td><td>{l.litres ? fmtLitres(l.litres) : "—"}</td><td className="amount">{fmtGNF(l.montant)}</td>
                  <td>
                    {l.nonFacturee ? <span className="tag" style={{ color: "#fff", background: "var(--red-dark)" }}>Non facturée</span> : null}
                    {prixAnormal(l) ? <div className="lateflag">Prix au litre anormal</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

export function ViewTransitaire_dashboard() {
  useData();
  const rows = citernes();
  const aCharger = rows.filter((r) => r.ct.statut !== "chargee" && r.ct.statut !== "en_livraison" && r.ct.statut !== "livree" && (r.c.statut === "en_cours" || r.c.statut === "attente_operations"));
  const charges = rows.filter((r) => r.ct.statut === "chargee" || r.ct.statut === "en_livraison" || r.ct.statut === "livree");
  return (
    <Panel title="Tableau de bord — Transit" sub="Chargements uniquement. Aucun montant ni stock de direction n'est affiché.">
      <KpiGrid>
        <Kpi label="Bons à charger" value={aCharger.length} tone={aCharger.length > 0 ? "danger" : undefined} />
        <Kpi label="Déjà chargés" value={charges.length} />
        <Kpi label="Citernes suivies" value={rows.length} />
      </KpiGrid>
      <TableWrap>
        <table>
          <thead><tr><th>Client</th><th>Dossier</th><th>Produit</th><th>Litres</th><th>État</th></tr></thead>
          <tbody>
            {aCharger.length === 0 ? <EmptyRow cols={5}>Aucun bon en attente de chargement.</EmptyRow> : null}
            {aCharger.slice(0, 8).map(({ c, ct, idx }) => (
              <tr key={c.id + "-" + idx}>
                <td className="rowtitle">{c.client}</td>
                <td className="ref">{c.ref}</td>
                <td>{c.produitCarburant || c.objet}</td>
                <td>{ct.quantite}</td>
                <td>À charger</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

type LastCharge = { plaque: string; chauffeur: string; tel: string; client?: string };
let lastChargeMemo: LastCharge | null = (() => {
  try { return JSON.parse(sessionStorage.getItem("dce_transit_last_charge") || "null"); } catch { return null; }
})();
function rememberLastCharge(f: LastCharge) {
  lastChargeMemo = f;
  try { sessionStorage.setItem("dce_transit_last_charge", JSON.stringify(f)); } catch { /* ignore */ }
}
function lastChargeForClient(client: string): LastCharge | null {
  if (lastChargeMemo?.client === client) return lastChargeMemo;
  for (const c of [...(DATA.commandesClients || [])].reverse()) {
    if (c.client !== client) continue;
    for (const ct of [...(c.citernes || [])].reverse()) {
      if (ct.plaque && ct.chauffeur && ct.telephone) {
        return { plaque: ct.plaque, chauffeur: ct.chauffeur, tel: ct.telephone, client };
      }
    }
  }
  return lastChargeMemo;
}

export function ViewBonsACharger() {
  useData();
  const [q, setQ] = useState("");
  const [onlyLate, setOnlyLate] = useState(false);
  const consult = isExecutiveConsult();
  const cfg = getAppConfig();
  const slaH = Math.max(1, Number(cfg.transitChargementSlaHeures) || 12);
  const alerteJ = Math.max(1, Number(cfg.transitAlerteAttenteJours) || 2);
  const isLate = (c: any) => (Number(c.jours) || 0) * 24 >= slaH || (Number(c.jours) || 0) >= alerteJ;
  const rows = citernes()
    .filter((r) => r.ct.statut !== "chargee" && r.ct.statut !== "en_livraison" && r.ct.statut !== "livree" && (r.c.statut === "en_cours" || r.c.statut === "attente_operations"))
    .filter((r) => {
      if (onlyLate && !isLate(r.c)) return false;
      const needle = q.trim().toLowerCase();
      if (!needle) return true;
      const hay = `${r.c.ref} ${r.c.client} ${r.c.destination || ""} ${r.c.lieuLivraison || ""} ${r.c.produitCarburant || ""} ${r.ct.quantite || ""}`.toLowerCase();
      return hay.includes(needle);
    })
    .sort((a, b) => Number(isLate(b.c)) - Number(isLate(a.c)) || (Number(b.c.jours) || 0) - (Number(a.c.jours) || 0));
  return (
    <Panel
      title={consult ? "Bons à charger — consultation DG" : "Bons à charger"}
      sub={consult
        ? `Suivi statut / produit / destination — SLA ${slaH} h. Le marquage « Chargé » reste au Transitaire.`
        : `Chargement Opérations — SLA ${slaH} h, alerte ${alerteJ} j. Saisissez le BL, la plaque, le chauffeur et le téléphone, puis marquez Chargé.`}
      count={`${rows.length}`}
    >
      <div className="row wrap" style={{ gap: 8, marginBottom: 12, alignItems: "center" }}>
        <input
          className="field-input"
          style={{ flex: 1, minWidth: 180 }}
          placeholder="Filtrer client, réf., destination…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button type="button" className={`btn sm ${onlyLate ? "gold" : "ghost"}`} onClick={() => setOnlyLate((v) => !v)}>
          Retards seulement
        </button>
        {!consult && lastChargeMemo ? (
          <span className="rowsub">Dernier camion : {lastChargeMemo.plaque} · {lastChargeMemo.chauffeur}</span>
        ) : null}
      </div>
      {rows.length === 0 ? <Empty>Aucun bon en attente de chargement. Une citerne apparaît ici après la prise en charge, dès qu’une quantité est saisie, et tant qu’elle n’est pas marquée chargée.</Empty> : rows.map(({ c, ct, idx }) => (
        <ChargementRow key={c.id + "-" + idx} c={c} ct={ct} idx={idx} late={isLate(c)} consult={consult} />
      ))}
    </Panel>
  );
}

function ChargementRow({ c, ct, idx, late, consult }: { c: any; ct: any; idx: number; late?: boolean; consult?: boolean }) {
  const suggest = lastChargeForClient(c.client);
  const [bl, setBl] = useState(ct.numeroBLReel || "");
  const [plaque, setPlaque] = useState(ct.plaque || "");
  const [chauffeur, setChauffeur] = useState(ct.chauffeur || c.chauffeur || "");
  const [tel, setTel] = useState(ct.telephone || "");
  const reuse = () => {
    const s = lastChargeForClient(c.client) || lastChargeMemo;
    if (!s) { toast("Aucun chargement précédent à réutiliser."); return; }
    setPlaque(s.plaque); setChauffeur(s.chauffeur); setTel(s.tel);
  };
  if (consult) {
    return (
      <div className="panel" style={{ marginBottom: 10, borderColor: late ? "var(--red)" : undefined }}>
        <div className="rowtitle">{c.client} — {c.ref}{late ? " · retard SLA" : ""}</div>
        <div className="rowsub">{c.produitCarburant || c.objet} · {ct.quantite} L · {c.destination || c.lieuLivraison || "—"}{c.jours != null ? ` · ${c.jours} j` : ""}</div>
        <div className="stat-row" style={{ marginTop: 8 }}><span>Statut citerne</span><span className="v">À charger</span></div>
        <div className="stat-row"><span>BL / plaque / chauffeur</span><span className="v">En attente du Transit</span></div>
      </div>
    );
  }
  return (
    <div className="panel" style={{ marginBottom: 10, borderColor: late ? "var(--red)" : undefined }}>
      <div className="rowtitle">{c.client} — {c.ref}{late ? " · retard" : ""}</div>
      <div className="rowsub">{c.produitCarburant || c.objet} · {ct.quantite} L · {c.destination || c.lieuLivraison || "—"}{c.jours != null ? ` · ${c.jours} j` : ""}</div>
      <div className="r-grid" style={{ marginTop: 8 }}>
        <input className="field-input" placeholder="N° BL papier" value={bl} onChange={(e) => setBl(e.target.value)} autoComplete="off" />
        <input className="field-input" placeholder="Plaque citerne" value={plaque} onChange={(e) => setPlaque(e.target.value)} />
        <input className="field-input" placeholder="Chauffeur" value={chauffeur} onChange={(e) => setChauffeur(e.target.value)} />
        <input className="field-input" placeholder="Téléphone" value={tel} onChange={(e) => setTel(e.target.value)} />
      </div>
      <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
        <button className="btn gold sm" type="button" onClick={() => marquerCharge(c, ct, idx, { bl, plaque, chauffeur, tel })}>Chargé</button>
        <button className="btn ghost sm" type="button" onClick={reuse} disabled={!suggest && !lastChargeMemo}>
          Réutiliser plaque / chauffeur
        </button>
      </div>
    </div>
  );
}

function marquerCharge(c: any, ct: any, idx: number, f: { bl: string; plaque: string; chauffeur: string; tel: string }) {
  if (!f.bl.trim() || !f.plaque.trim() || !f.chauffeur.trim() || !f.tel.trim()) {
    toast("N° BL, plaque, chauffeur et téléphone sont obligatoires.");
    return;
  }
  const bl = f.bl.trim();
  if (Number(getAppConfig().transitBlDoublonBloque) === 1) {
    const blLower = bl.toLowerCase();
    const doublon = (DATA.commandesClients || []).some((cmd: any) =>
      (cmd.citernes || []).some((x: any, i: number) => {
        if (cmd === c && i === idx) return false;
        return String(x.numeroBLReel || "").trim().toLowerCase() === blLower;
      }));
    if (doublon) {
      toast(`N° BL « ${bl} » déjà utilisé — doublon bloqué (paramètre Transit).`);
      return;
    }
  }
  const prevCt = { ...ct };
  const prevCiternes = JSON.parse(JSON.stringify(c.citernes || []));
  ct.numeroBLReel = bl;
  ct.plaque = f.plaque.trim();
  ct.chauffeur = f.chauffeur.trim();
  ct.telephone = f.tel.trim();
  const dejaLiquide = ct.statut === "liquidee";
  let prod = "";
  let q = 0;
  let prevStock = 0;
  let mv: any = null;
  if (!dejaLiquide) {
    q = Number(ct.quantite) || 0;
    prod = /essence/i.test(`${c.produitCarburant || ""} ${c.objet || ""}`) ? "Essence" : "Gasoil";
    DATA.stockCarburant = DATA.stockCarburant || { Gasoil: 0, Essence: 0 };
    prevStock = DATA.stockCarburant[prod] || 0;
    DATA.stockCarburant[prod] = Math.max(0, prevStock - q);
    DATA.mouvementsStock = DATA.mouvementsStock || [];
    mv = { id: uid("mvt"), type: "sortie", produit: prod, quantite: q, date: DATA.today, reference: bl, filiale: c.filiale || FILIALE };
    DATA.mouvementsStock.push(mv);
  }
  ct.statut = "chargee";
  ct.dateChargement = `${DATA.today} ${DATA.heure}`;
  ct.chargePar = currentPerson();
  c.citernes[idx] = ct;
  rememberLastCharge({ plaque: ct.plaque, chauffeur: ct.chauffeur, tel: ct.telephone, client: c.client });
  commit();
  toast(`${c.ref} chargé — visible chez le Comptable et la Commerciale.`);
  const cmdUpdated = dbUpdate("commandes_clients", c.ref, { citernes: c.citernes });
  const stockUpdated = !dejaLiquide
    ? dbUpdate("stock_carburant", FILIALE, { gasoil: DATA.stockCarburant.Gasoil, essence: DATA.stockCarburant.Essence })
    : Promise.resolve(true);
  const mvInserted = mv
    ? dbInsert("mouvements_stock", { type: "sortie", produit: prod, quantite: q, date: DATA.today, reference: bl, filiale: c.filiale || FILIALE }).then((ins) => {
      if (ins) mv.id = ins.id;
      return !!ins;
    })
    : Promise.resolve(true);
  Promise.all([cmdUpdated, stockUpdated, mvInserted]).then((results) => {
    if (results.some((ok) => !ok)) {
      Object.assign(ct, prevCt);
      c.citernes = prevCiternes;
      if (mv) {
        DATA.stockCarburant[prod] = prevStock;
        DATA.mouvementsStock = (DATA.mouvementsStock || []).filter((x: any) => x !== mv);
      }
      toast(`Échec — le chargement de ${c.ref} n'a pas été entièrement enregistré, réessaie.`);
      commit();
    }
  });
}

export function ViewBonsCharges() {
  useData();
  const [q, setQ] = useState("");
  const consult = isExecutiveConsult();
  const rows = citernes()
    .filter((r) => r.ct.statut === "chargee" || r.ct.statut === "en_livraison" || r.ct.statut === "livree")
    .filter((r) => {
      const needle = q.trim().toLowerCase();
      if (!needle) return true;
      return `${r.c.ref} ${r.c.client} ${r.ct.numeroBLReel || ""} ${r.ct.plaque || ""} ${r.ct.chauffeur || ""} ${r.c.produitCarburant || ""}`.toLowerCase().includes(needle);
    })
    .sort((a, b) => String(b.ct.dateChargement || "").localeCompare(String(a.ct.dateChargement || "")));
  return (
    <Panel
      title={consult ? "Bons chargés / en route — consultation DG" : "Bons déjà chargés"}
      sub={consult ? "Statut produit : Chargé (en route) → Livré (Opérations)." : undefined}
      count={`${rows.length}`}
    >
      <input className="field-input" style={{ marginBottom: 10 }} placeholder="Chercher client, BL, plaque, produit…" value={q} onChange={(e) => setQ(e.target.value)} />
      {rows.length === 0 ? <Empty>Aucun chargement.</Empty> : (
        <TableWrap>
          <table>
            <thead><tr><th>Date</th><th>Client</th><th>Produit</th><th>Qty</th><th>BL</th><th>Plaque</th><th>Chauffeur</th><th>État</th>{consult ? <th>Chargé par</th> : null}</tr></thead>
            <tbody>
              {rows.map(({ c, ct, idx }) => (
                <tr key={c.id + idx}>
                  <td className="rowsub">{ct.dateChargement}</td>
                  <td className="rowtitle">{c.client}</td>
                  <td className="rowsub">{c.produitCarburant || c.objet || "—"}</td>
                  <td className="rowsub">{ct.quantite ? `${ct.quantite} L` : "—"}</td>
                  <td className="ref">{ct.numeroBLReel}</td>
                  <td className="rowsub">{ct.plaque}</td>
                  <td className="rowsub">{ct.chauffeur}</td>
                  <td>
                    <span className={`tag ${ct.statut === "livree" ? "tag-complete" : "tag-neutral"}`} style={{
                      background: ct.statut === "livree" ? "var(--green-bg)" : "var(--gold2-bg)",
                      color: ct.statut === "livree" ? "var(--green-dark)" : "var(--gold2-dark)",
                    }}>
                      {ct.statut === "livree" ? "Livré" : "En route"}
                    </span>
                  </td>
                  {consult ? <td className="rowsub">{ct.chargePar || "—"}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Panel>
  );
}

