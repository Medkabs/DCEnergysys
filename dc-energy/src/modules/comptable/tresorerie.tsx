import { useEffect, useState } from "react";
import { DATA, commit, persistCaisse, useData, scoped, currentFiliale, saveSetting } from "@/store/data";
import { canPerformAs, currentPerson, currentProfile, currentRole, isActingAs, useSession } from "@/store/session";
import { envoyerAuxRoles } from "@/app/Messagerie";
import { toast } from "@/lib/ui";
import { fmtGNF, fmtM, parseFrenchDateSort } from "@/lib/format";
import { CatTag } from "@/lib/statuts";
import { EmptyRow, TableWrap } from "@/components/kit";
import { supprimerAutorisationPaiement } from "./paiements";

const parseMontant = (v: any) => parseFloat(String(v).replace(/[^\d,.\-]/g, "").replace(",", ".")) || 0;
const DATE_OUVERTURE_TRESORERIE = "2026-11-01";

type CompteTresorerie = "Caisse" | "Banques";

function cleDateTresorerie(value: any): number {
  const iso = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return Number(`${iso[1]}${iso[2]}${iso[3]}`);
  return parseFrenchDateSort(value);
}

export function buildTresorerieLedger() {
  const caisse = DATA.caisse || {};
  const ouvertureCaisse = caisse.ouverture == null ? null : Number(caisse.ouverture);
  const ouvertureBanques = caisse.banqueOuverture == null ? null : Number(caisse.banqueOuverture);
  const dateOuvertureCaisse = cleDateTresorerie(caisse.ouvertureLe || DATE_OUVERTURE_TRESORERIE);
  const dateOuvertureBanques = cleDateTresorerie(caisse.banqueOuvertureLe || DATE_OUVERTURE_TRESORERIE);
  const references = new Set<string>();
  const mouvements: any[] = [];
  const ajouter = (m: {
    id?: string;
    date?: string;
    type: "encaissement" | "decaissement";
    compte: CompteTresorerie;
    tiers?: string;
    ref?: string;
    dedupeRef?: string;
    categorie?: string | null;
    libelle?: string;
    montant: number;
    source: string;
    autorisationId?: string;
  }) => {
    const ref = String(m.ref || "").trim();
    const refKeys = [m.dedupeRef || ref].filter(Boolean);
    const date = m.date || DATA.today;
    const sortKey = cleDateTresorerie(date);
    const dateOuverture = m.compte === "Caisse" ? dateOuvertureCaisse : dateOuvertureBanques;
    const montant = Number(m.montant);
    if (!Number.isFinite(montant) || montant <= 0 || !sortKey || sortKey < dateOuverture) return;
    if (refKeys.some((key) => references.has(key))) return;
    refKeys.forEach((key) => references.add(key));
    mouvements.push({
      id: m.id,
      date,
      sortKey,
      type: m.type,
      compte: m.compte,
      tiers: m.tiers || "—",
      ref: ref || "—",
      categorie: m.categorie || null,
      libelle: m.libelle || "",
      montant,
      source: m.source,
      autorisationId: m.autorisationId,
    });
  };

  (caisse.mouvements || []).forEach((m: any, index: number) => {
    if (m.sens !== "entree" && m.sens !== "sortie") return;
    ajouter({
      id: `caisse-${index}`,
      date: m.date || m.iso,
      type: m.sens === "entree" ? "encaissement" : "decaissement",
      compte: "Caisse",
      tiers: m.beneficiaire || m.par || "Caisse",
      ref: m.dossier || m.ref || "",
      categorie: m.categorie,
      libelle: m.libelle,
      montant: m.montant,
      source: "Journal de caisse",
    });
  });

  const modalityIsCash = (value: any) => /esp[eè]ce|cash/i.test(String(value || ""));
  scoped(DATA.paiements).filter((p: any) => p.statut === "payee").forEach((p: any) => {
    ajouter({
      id: p.id,
      date: p.datePaiement || DATA.today,
      type: "decaissement",
      compte: modalityIsCash(p.modalitePaiement) ? "Caisse" : "Banques",
      tiers: p.fournisseur,
      ref: p.ref,
      categorie: p.categorie,
      libelle: p.modalitePaiement ? `Paiement — ${p.modalitePaiement}` : "Paiement — modalité non précisée",
      montant: p.montant,
      source: "Autorisation de paiement",
      autorisationId: p.id,
    });
  });

  const ajouterSortieBanque = (row: any, source: string, label: string) => {
    ajouter({
      id: row.id,
      date: row.dateDecaissement || row.decaisseLe || DATA.today,
      type: "decaissement",
      compte: "Banques",
      tiers: row.fournisseur || row.nom || row.demandeur || "—",
      ref: row.ref,
      categorie: row.categorie,
      libelle: label,
      montant: row.montant,
      source,
    });
  };
  const libelleMoyen = (row: any) => row.moyenPaiement === "cheque"
    ? "Chèque"
    : row.moyenPaiement === "virement"
      ? "Virement"
      : "Paiement bancaire";
  const libelleReferencePaiement = (row: any) => row.referencePaiement ? ` — Réf. banque ${row.referencePaiement}` : "";
  scoped(DATA.chequesFournisseurs || []).filter((c: any) => c.statut === "decaisse")
    .forEach((c: any) => ajouterSortieBanque(c, "Chèque fournisseur", `Chèque n° ${c.numeroCheque || "—"}`));
  scoped(DATA.ordresVirement || []).filter((v: any) => v.statut === "decaisse")
    .forEach((v: any) => ajouterSortieBanque(v, "Ordre de virement", `Virement n° ${v.numeroOrdre || "—"}`));
  scoped(DATA.demandesDecaissement || []).filter((d: any) => d.statut === "decaisse" && d.payeParBanque)
    .forEach((d: any) => ajouterSortieBanque(d, "Demande DDU", `${libelleMoyen(d)}${libelleReferencePaiement(d)} — ${d.raison || "Décaissement bancaire"}`));
  scoped(DATA.decaissements || []).filter((d: any) => d.statut === "decaisse" && d.payeParBanque)
    .forEach((d: any) => ajouterSortieBanque(d, "Décaissement", `${libelleMoyen(d)}${libelleReferencePaiement(d)} — ${d.objet || "Décaissement bancaire"}`));

  scoped(DATA.chequesClients || []).filter((c: any) => c.statut === "encaisse").forEach((c: any) => {
    ajouter({
      id: c.id,
      date: c.dateEncaissement || DATA.today,
      type: "encaissement",
      compte: "Banques",
      tiers: c.client,
      ref: c.ref,
      libelle: `Chèque client n° ${c.numeroCheque || "—"}`,
      montant: c.montant,
      source: "Chèque client",
    });
  });

  // Each partial receivable collection is its own bank movement and date.
  scoped(DATA.creances).forEach((c: any) => {
    (c.historiqueEncaissements || []).forEach((h: any, index: number) => {
      ajouter({
        id: `${c.id || c.ref}-encaissement-${index}`,
        date: h.date || DATA.today,
        type: "encaissement",
        compte: "Banques",
        tiers: c.client,
        ref: c.ref,
        dedupeRef: `${c.ref}#encaissement#${index}`,
        montant: h.montant,
        source: "Encaissement client",
      });
    });
    if ((!c.historiqueEncaissements || c.historiqueEncaissements.length === 0) && c.statut === "encaissee") {
      ajouter({
        id: `${c.id || c.ref}-encaissement`,
        date: c.dateEncaissement || DATA.today,
        type: "encaissement",
        compte: "Banques",
        tiers: c.client,
        ref: c.ref,
        montant: c.montant,
        source: "Encaissement client",
      });
    }
  });

  (caisse.appros || []).filter((a: any) => a.statut === "recue").forEach((a: any) => {
    ajouter({
      id: `${a.id || a.ref}-appro-banque`,
      date: a.dateReception || DATA.today,
      type: "decaissement",
      compte: "Banques",
      tiers: "Caisse",
      ref: a.ref,
      libelle: "Approvisionnement de caisse",
      montant: a.montantRecu ?? a.montantAccorde ?? a.montant,
      source: "Transfert banque vers caisse",
    });
  });

  mouvements.sort((a, b) => a.sortKey - b.sortKey || a.ref.localeCompare(b.ref));
  let soldeCaisse = ouvertureCaisse ?? 0;
  let soldeBanques = ouvertureBanques ?? 0;
  const withRunning = mouvements.map((m) => {
    const soldeCompte = m.compte === "Caisse" ? soldeCaisse : soldeBanques;
    const suivant = soldeCompte + (m.type === "encaissement" ? m.montant : -m.montant);
    if (m.compte === "Caisse") soldeCaisse = suivant; else soldeBanques = suivant;
    return {
      ...m,
      soldeApres: m.compte === "Caisse"
        ? (ouvertureCaisse == null ? null : suivant)
        : (ouvertureBanques == null ? null : suivant),
    };
  });
  const encaissements = mouvements.filter((m) => m.type === "encaissement");
  const decaissements = mouvements.filter((m) => m.type === "decaissement");
  const totalOuverture = ouvertureCaisse == null || ouvertureBanques == null
    ? null
    : ouvertureCaisse + ouvertureBanques;
  const soldeCourant = ouvertureCaisse == null || ouvertureBanques == null
    ? null
    : soldeCaisse + soldeBanques;
  return {
    ouvertureCaisse, ouvertureBanques, totalOuverture, mouvements: withRunning,
    soldeCaisse: ouvertureCaisse == null ? null : soldeCaisse,
    soldeBanques: ouvertureBanques == null ? null : soldeBanques,
    totalEncaissements: encaissements.reduce((s, m) => s + m.montant, 0),
    totalDecaissements: decaissements.reduce((s, m) => s + m.montant, 0),
    soldeCourant,
  };
}

export function renderTresoreriePanelInner() {
  const ledger = buildTresorerieLedger();
  const creancesRetard = scoped(DATA.creances).filter((c: any) => c.retard > 0).reduce((s: number, c: any) => s + c.montant, 0);
  const nEncaisse = ledger.mouvements.filter((m) => m.type === "encaissement").length;
  const nDecaisse = ledger.mouvements.filter((m) => m.type === "decaissement").length;
  return (
    <>
      <SoldeOuvertureBanques />
      <div className="panel">
        <div className="panel-head"><h3>Position de trésorerie</h3></div>
        <div className="rowsub" style={{ marginTop: -6, marginBottom: 8 }}>
          Soldes d'ouverture au 01/11/2026, puis mouvements enregistrés depuis cette date — {currentFiliale()}.
        </div>
        <div className="kpi-grid">
          <div className="kpi"><div className="lbl">Caisse</div><div className="val">{ledger.soldeCaisse == null ? "À initialiser" : fmtM(ledger.soldeCaisse)}</div><div className="sub">Ouverture : {ledger.ouvertureCaisse == null ? "non saisie" : fmtM(ledger.ouvertureCaisse)}</div></div>
          <div className="kpi"><div className="lbl">Banques (consolidé)</div><div className="val">{ledger.soldeBanques == null ? "À initialiser" : fmtM(ledger.soldeBanques)}</div><div className="sub">Ouverture : {ledger.ouvertureBanques == null ? "non saisie" : fmtM(ledger.ouvertureBanques)}</div></div>
          <div className="kpi"><div className="lbl">Trésorerie totale</div><div className="val">{ledger.soldeCourant == null ? "À initialiser" : fmtM(ledger.soldeCourant)}</div><div className="sub">Ouverture combinée : {ledger.totalOuverture == null ? "incomplète" : fmtM(ledger.totalOuverture)}</div></div>
          <div className="kpi"><div className="lbl">Total encaissements</div><div className="val" style={{ color: "var(--green-dark)" }}>+ {fmtM(ledger.totalEncaissements)}</div><div className="sub">{nEncaisse} mouvement{nEncaisse > 1 ? "s" : ""}</div></div>
          <div className="kpi"><div className="lbl">Total décaissements</div><div className="val" style={{ color: "var(--red-dark)" }}>− {fmtM(ledger.totalDecaissements)}</div><div className="sub">{nDecaisse} mouvement{nDecaisse > 1 ? "s" : ""}</div></div>
        </div>
        <div className="stat-row" style={{ marginTop: 6 }}><span>Créances clients encore en retard (non encaissées)</span><span className="v neg">{fmtGNF(creancesRetard)}</span></div>
      </div>
      <div className="panel">
        <div className="panel-head"><h3>Tableau de flux de trésorerie</h3><span className="count">Caisse et banques, par ordre chronologique</span></div>
        <TableWrap>
          <table>
            <thead><tr><th>Date</th><th>Type</th><th>Compte</th><th>Tiers / libellé</th><th>Référence</th><th>Source</th><th>Montant</th><th>Solde du compte</th><th></th></tr></thead>
            <tbody>
              <tr style={{ background: "var(--gray-50)" }}>
                <td colSpan={6} className="rowtitle">Solde d'ouverture — Caisse</td>
                <td></td><td className="amount">{ledger.ouvertureCaisse == null ? "Non saisi" : fmtGNF(ledger.ouvertureCaisse)}</td><td></td>
              </tr>
              <tr style={{ background: "var(--gray-50)" }}>
                <td colSpan={6} className="rowtitle">Solde d'ouverture — Banques (consolidé)</td>
                <td></td><td className="amount">{ledger.ouvertureBanques == null ? "Non saisi" : fmtGNF(ledger.ouvertureBanques)}</td><td></td>
              </tr>
              {ledger.mouvements.length === 0 ? <EmptyRow cols={9}>Aucun encaissement ni décaissement enregistré depuis le 01/11/2026.</EmptyRow> : null}
              {ledger.mouvements.map((m: any, i: number) => (
                <tr key={m.type + m.ref + i}>
                  <td className="rowsub">{m.date}</td>
                  <td>{m.type === "encaissement"
                    ? <span className="tag" style={{ color: "var(--green-dark)", background: "var(--green-bg)" }}>Encaissement</span>
                    : <span className="tag" style={{ color: "var(--red-dark)", background: "var(--red-bg)" }}>Décaissement</span>}</td>
                  <td><span className="tag tag-neutral">{m.compte}</span></td>
                  <td className="rowtitle">{m.libelle || m.tiers}{m.libelle && m.tiers !== "—" ? <div className="rowsub">{m.tiers}</div> : null}</td>
                  <td className="ref">{m.ref}</td>
                  <td>{m.categorie ? <><CatTag cat={m.categorie} /><div className="rowsub">{m.source}</div></> : m.source}</td>
                  <td className="amount" style={{ color: m.type === "encaissement" ? "var(--green-dark)" : "var(--red-dark)" }}>{m.type === "encaissement" ? "+ " : "− "}{fmtGNF(m.montant)}</td>
                  <td className="amount">{m.soldeApres == null ? "—" : fmtGNF(m.soldeApres)}</td>
                  <td>{m.autorisationId ? <button className="btn danger sm" onClick={() => supprimerAutorisationPaiement(m.autorisationId)}>Supprimer</button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </div>
    </>
  );
}

function SoldeOuvertureBanques() {
  const data = useData();
  const [solde, setSolde] = useState("");
  const [busy, setBusy] = useState(false);
  const value = data.caisse?.banqueOuverture;
  const role = currentRole()?.key;
  const canEdit = canPerformAs("comptable") || ["comptable", "comptabilite", "daf", "dg", "dga", "administrateur"].includes(role || "");

  const enregistrer = async () => {
    const raw = solde.trim().replace(/\s/g, "").replace(",", ".");
    const amount = Number(raw);
    if (!raw || !Number.isFinite(amount) || amount < 0) {
      toast("Saisissez un solde bancaire valide, égal ou supérieur à zéro.");
      return;
    }
    if (DATA.caisse.banqueOuverture != null) {
      toast("Le solde d'ouverture bancaire est déjà enregistré.");
      return;
    }
    setBusy(true);
    const previousDate = DATA.caisse.banqueOuvertureLe;
    DATA.caisse.banqueOuverture = amount;
    DATA.caisse.banqueOuvertureLe = DATE_OUVERTURE_TRESORERIE;
    commit();
    try {
      const ok = await persistCaisse();
      if (!ok) {
        DATA.caisse.banqueOuverture = null;
        DATA.caisse.banqueOuvertureLe = previousDate;
        commit();
        toast("Le solde d'ouverture bancaire n'a pas pu être enregistré.");
        return;
      }
      setSolde("");
      toast("Solde d'ouverture bancaire enregistré au 01/11/2026.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <div className="panel-head"><h3>Banques — solde d'ouverture consolidé</h3></div>
      {value != null ? (
        <div className="rowsub">Solde total de tous les comptes bancaires au 01/11/2026 : <strong>{fmtGNF(Number(value))}</strong>.</div>
      ) : (
        <>
          <div className="rowsub" style={{ marginBottom: 10 }}>
            Pour calculer le solde courant des banques et le total de trésorerie, saisissez le solde cumulé de tous les comptes au 01/11/2026.
          </div>
          {canEdit ? (
            <div className="row wrap" style={{ gap: 8 }}>
              <input className="field-input" type="text" inputMode="decimal" value={solde} disabled={busy}
                onChange={(event) => setSolde(event.target.value)} placeholder="Solde bancaire total (GNF)" />
              <button className="btn gold" type="button" disabled={busy} onClick={() => void enregistrer()}>
                {busy ? "Enregistrement..." : "Enregistrer le solde"}
              </button>
            </div>
          ) : <div className="alert-box warn">Le solde bancaire doit être saisi par la Comptabilité ou la Direction.</div>}
        </>
      )}
    </div>
  );
}

/** Reference values (treasury amount and monthly revenue target) used by the dashboards. */
export function renderParametresGroupePanel() {
  return <ParametresPanel />;
}

function roleLabel(role: string) {
  if (role === "dg") return "DG";
  if (role === "dga") return "DGA";
  if (role === "controle") return "Contrôle Interne";
  return role;
}

function ParametresPanel() {
  const data = useData();
  const { role } = useSession();
  const roleKey = role?.key || "";
  const isAdmin = roleKey === "administrateur";
  const actingControle = isActingAs("controle");
  const isControle = roleKey === "controle" || actingControle;
  const isDirection = (roleKey === "dg" || roleKey === "dga") && !actingControle;
  const isComptable = canPerformAs("comptable") && !isControle && !isDirection && roleKey !== "administrateur";
  const canPropose = isDirection || isControle;
  const pending = data.parametresFinanciersPending;
  const [tresorerie, setTresorerie] = useState(String(data.stats.tresorerieBase || 0));
  const [caObjectif, setCaObjectif] = useState(String(data.stats.caObjectif || 0));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (pending) {
      setTresorerie(String(pending.tresorerieBase ?? 0));
      setCaObjectif(String(pending.caObjectif ?? 0));
    } else {
      setTresorerie(String(data.stats.tresorerieBase || 0));
      setCaObjectif(String(data.stats.caObjectif || 0));
    }
  }, [data.stats.tresorerieBase, data.stats.caObjectif, pending?.proposeParId, pending?.tresorerieBase, pending?.caObjectif, pending?.statut, pending?.visaDg?.id, pending?.visaDga?.id]);

  const meId = currentProfile()?.id || "";
  const iProposed = !!(pending && pending.proposeParId === meId);
  const statut = pending?.statut || "attente_controle";
  const iCanValidateControle = !!(pending && isControle && statut === "attente_controle");
  const iCanValidateDirection = !!(pending && statut === "attente_direction" && isDirection && pending.proposeParId !== meId
    && ((roleKey === "dg" && pending.proposeParRole === "dga") || (roleKey === "dga" && pending.proposeParRole === "dg")));
  const iCanValidateCiOrigin =
    !!(pending && statut === "attente_dg_dga" && isDirection
      && ((roleKey === "dg" && !pending.visaDg) || (roleKey === "dga" && !pending.visaDga)));
  const iCanValidate = iCanValidateControle || iCanValidateDirection || iCanValidateCiOrigin;
  const editable = (isAdmin || canPropose || isComptable) && !pending;
  const otherDir = roleKey === "dg" ? "DGA" : "DG";

  let etapeTxt = "";
  if (pending) {
    if (statut === "attente_controle") {
      etapeTxt = iCanValidateControle
        ? "À valider ou à rejeter par le Contrôle Interne."
        : "En attente du Contrôle Interne.";
    } else if (statut === "attente_dg_dga") {
      const parts = [
        pending.visaDg ? `DG : ${pending.visaDg.person}` : "DG : en attente",
        pending.visaDga ? `DGA : ${pending.visaDga.person}` : "DGA : en attente",
      ];
      etapeTxt = `Proposition Contrôle Interne — ${parts.join(" · ")}. Les deux validations sont requises.`;
    } else {
      const cible = pending.proposeParRole === "dg" ? "DGA" : "DG";
      etapeTxt = iCanValidateDirection
        ? `À valider ou à rejeter par le ${cible}.`
        : `Visé par le Contrôle Interne${pending.controlePar ? ` (${pending.controlePar})` : ""} — en attente du ${cible}.`;
    }
  }

  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Paramètres DC Energy</h3>
        <span className="count">Valeurs de référence utilisées pour que les chiffres du tableau de bord reflètent la réalité</span>
      </div>
      {isDirection ? (
        <div className="rowsub" style={{ marginBottom: 12 }}>
          Circuit Direction : proposition → visa Contrôle Interne → validation du DG/DGA complémentaire.
        </div>
      ) : null}
      {isComptable ? (
        <div className="rowsub" style={{ marginBottom: 12 }}>
          Comptabilité : mise à jour directe du solde et de l'objectif CA (référence tableau de bord).
        </div>
      ) : null}
      {isControle ? (
        <div className="rowsub" style={{ marginBottom: 12 }}>
          Circuit Contrôle Interne : votre proposition doit être validée par le DG et le DGA.
        </div>
      ) : null}
      {isAdmin ? (
        <div className="rowsub" style={{ marginBottom: 12 }}>
          Administrateur : enregistrement immédiat, sans circuit de validation.
        </div>
      ) : null}
      {pending ? (
        <div className="alert-box warn" style={{ marginBottom: 12 }}>
          Proposition de {pending.proposePar} ({roleLabel(pending.proposeParRole)}) le {pending.proposeLe}. {etapeTxt}
          <div className="rowsub" style={{ marginTop: 6 }}>
            Actuel — trésorerie {fmtGNF(data.stats.tresorerieBase || 0)} · CA {fmtGNF(data.stats.caObjectif || 0)}
            {" → "}
            Proposé — trésorerie {fmtGNF(pending.tresorerieBase)} · CA {fmtGNF(pending.caObjectif)}
          </div>
        </div>
      ) : null}
      <div style={{ display: "flex", gap: 24, flexWrap: "wrap", marginBottom: 12 }}>
        <div style={{ maxWidth: 320, flex: "1 1 220px", minWidth: "min(220px, 100%)" }}>
          <div className="field-label">Référence de trésorerie pour le tableau de bord (GNF)</div>
          <input type="text" className="field-input" value={tresorerie} disabled={!editable} onChange={(e) => setTresorerie(e.target.value)} placeholder="Ex : 250000000" />
          <div className="rowsub" style={{ marginTop: 4 }}>Valeur de référence utilisée par les indicateurs du tableau de bord; les soldes comptables détaillés sont calculés séparément à partir des ouvertures caisse et banques.</div>
        </div>
        <div style={{ maxWidth: 320, flex: "1 1 220px", minWidth: "min(220px, 100%)" }}>
          <div className="field-label">Objectif de chiffre d'affaires mensuel (GNF)</div>
          <input type="text" className="field-input" value={caObjectif} disabled={!editable} onChange={(e) => setCaObjectif(e.target.value)} placeholder="Ex : 500000000" />
          <div className="rowsub" style={{ marginTop: 4 }}>Sert au calcul du "% de l'objectif" affiché sur le CA.</div>
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {iCanValidate ? (
          <>
            <button type="button" className="btn gold" disabled={busy} onClick={() => { setBusy(true); void validerParametresFinanciers().finally(() => setBusy(false)); }}>
              {iCanValidateControle ? "Viser (Contrôle Interne)" : iCanValidateCiOrigin ? "Valider (DG/DGA)" : "Valider et appliquer"}
            </button>
            <button type="button" className="btn danger sm" disabled={busy} onClick={() => { setBusy(true); void rejeterParametresFinanciers().finally(() => setBusy(false)); }}>
              Rejeter
            </button>
          </>
        ) : null}
        {iProposed ? (
          <button type="button" className="btn ghost sm" disabled={busy} onClick={() => { setBusy(true); void annulerParametresFinanciers().finally(() => setBusy(false)); }}>
            Annuler ma proposition
          </button>
        ) : null}
        {canPropose && !pending ? (
          <button
            type="button"
            className="btn gold"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void proposerParametresFinanciers(tresorerie, caObjectif).finally(() => setBusy(false));
            }}
          >
            {isControle ? "Soumettre au DG et au DGA" : "Soumettre au Contrôle Interne"}
          </button>
        ) : null}
        {(isAdmin || isComptable) && !pending ? (
          <button
            type="button"
            className="btn gold"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void parametresGroupeSubmit(tresorerie, caObjectif).finally(() => setBusy(false));
            }}
          >
            Enregistrer
          </button>
        ) : null}
      </div>
      {isDirection && !pending ? (
        <div className="rowsub" style={{ marginTop: 8 }}>Après le Contrôle Interne, le {otherDir} devra confirmer pour appliquer.</div>
      ) : null}
      {isControle && !pending ? (
        <div className="rowsub" style={{ marginTop: 8 }}>Le DG et le DGA devront tous les deux valider pour appliquer.</div>
      ) : null}
    </div>
  );
}

async function appliquerParametresFinanciers(pending: NonNullable<typeof DATA.parametresFinanciersPending>, notifyRoles: string[]) {
  const roleKey = currentRole()?.key || "";
  DATA.stats.tresorerieBase = pending.tresorerieBase;
  DATA.stats.caObjectif = pending.caObjectif;
  DATA.parametresFinanciersPending = null;
  commit();
  const [ok1, ok2, ok3] = await Promise.all([
    saveSetting("tresorerie_base", pending.tresorerieBase),
    saveSetting("ca_objectif_mensuel", pending.caObjectif),
    saveSetting("parametres_financiers_pending", null),
  ]);
  if (!ok1 || !ok2 || !ok3) {
    toast("⚠ Échec partiel de l'enregistrement — vérifie les paramètres.");
    return;
  }
  await envoyerAuxRoles(notifyRoles,
    `[Paramètres appliqués] Solde de trésorerie et objectif de CA\n` +
    `Validé par ${currentPerson()} (${roleLabel(roleKey)}).\n` +
    `Trésorerie : ${fmtGNF(pending.tresorerieBase)} · Objectif CA : ${fmtGNF(pending.caObjectif)}`);
  toast("Paramètres validés et appliqués.");
}

export async function proposerParametresFinanciers(tresorerieTxt: string, caObjectifTxt: string) {
  const roleKey = currentRole()?.key || "";
  if (roleKey !== "dg" && roleKey !== "dga" && roleKey !== "controle") {
    await parametresGroupeSubmit(tresorerieTxt, caObjectifTxt);
    return;
  }
  if (DATA.parametresFinanciersPending) {
    toast("Une proposition est déjà en attente de validation.");
    return;
  }
  const tresorerieBase = parseMontant(tresorerieTxt);
  const caObjectif = parseMontant(caObjectifTxt);
  if (tresorerieBase === (DATA.stats.tresorerieBase || 0) && caObjectif === (DATA.stats.caObjectif || 0)) {
    toast("Aucun changement à soumettre.");
    return;
  }
  const fromCi = roleKey === "controle" || isActingAs("controle");
  const pending = {
    tresorerieBase,
    caObjectif,
    proposeParId: currentProfile()?.id || "",
    proposePar: currentPerson(),
    proposeParRole: roleKey,
    proposeLe: DATA.today,
    statut: (fromCi ? "attente_dg_dga" : "attente_controle") as "attente_controle" | "attente_dg_dga",
    visaDg: undefined as undefined | { id: string; person: string; le: string },
    visaDga: undefined as undefined | { id: string; person: string; le: string },
  };
  if (!pending.proposeParId) {
    toast("Compte introuvable — impossible de soumettre.");
    return;
  }
  DATA.parametresFinanciersPending = pending;
  commit();
  const ok = await saveSetting("parametres_financiers_pending", pending);
  if (!ok) {
    DATA.parametresFinanciersPending = null;
    commit();
    toast("⚠ Échec de l'enregistrement de la proposition — réessaie.");
    return;
  }
  if (fromCi) {
    const envoyes = await envoyerAuxRoles(["dg", "dga"],
      `[Paramètres à valider] Solde de trésorerie et objectif de CA\n` +
      `Proposé par ${pending.proposePar} (Contrôle Interne) le ${pending.proposeLe}.\n` +
      `Trésorerie : ${fmtGNF(DATA.stats.tresorerieBase || 0)} → ${fmtGNF(tresorerieBase)}\n` +
      `Objectif CA : ${fmtGNF(DATA.stats.caObjectif || 0)} → ${fmtGNF(caObjectif)}\n` +
      `Validation requise du DG et du DGA dans Paramètres.`);
    toast(envoyes
      ? "Proposition envoyée — en attente des validations DG et DGA."
      : "Proposition enregistrée, mais aucun compte DG/DGA actif pour la notification.");
    return;
  }
  const envoyes = await envoyerAuxRoles(["controle"],
    `[Paramètres à viser] Solde de trésorerie et objectif de CA\n` +
    `Proposé par ${pending.proposePar} (${roleLabel(roleKey)}) le ${pending.proposeLe}.\n` +
    `Trésorerie : ${fmtGNF(DATA.stats.tresorerieBase || 0)} → ${fmtGNF(tresorerieBase)}\n` +
    `Objectif CA : ${fmtGNF(DATA.stats.caObjectif || 0)} → ${fmtGNF(caObjectif)}\n` +
    `À viser dans Paramètres, puis transmission au ${roleKey === "dg" ? "DGA" : "DG"}.`);
  toast(envoyes
    ? "Proposition envoyée — en attente du Contrôle Interne."
    : "Proposition enregistrée, mais aucun compte Contrôle Interne actif pour la notification.");
}

export async function validerParametresFinanciers() {
  const pending = DATA.parametresFinanciersPending;
  const roleKey = currentRole()?.key || "";
  if (!pending) { toast("Aucune proposition en attente."); return; }

  // Step 1 — Contrôle Interne visa (DG/DGA-originated)
  if (pending.statut === "attente_controle") {
    if (!canPerformAs("controle")) {
      toast("Ouvrez la direction Contrôle pour viser (DG/DGA : votre nom sera joint à l'action).");
      return;
    }
    const next = {
      ...pending,
      statut: "attente_direction" as const,
      controleParId: currentProfile()?.id || "",
      controlePar: currentPerson(),
      controleLe: DATA.today,
    };
    DATA.parametresFinanciersPending = next;
    commit();
    const ok = await saveSetting("parametres_financiers_pending", next);
    if (!ok) {
      DATA.parametresFinanciersPending = pending;
      commit();
      toast("⚠ Échec du visa — réessaie.");
      return;
    }
    const cible = pending.proposeParRole === "dg" ? "dga" : "dg";
    await envoyerAuxRoles([cible, pending.proposeParRole],
      `[Paramètres visés CI] Solde de trésorerie / objectif de CA\n` +
      `Visé par ${currentPerson()} (Contrôle Interne).\n` +
      `Proposé par ${pending.proposePar} (${roleLabel(pending.proposeParRole)}).\n` +
      `Trésorerie : ${fmtGNF(pending.tresorerieBase)} · Objectif CA : ${fmtGNF(pending.caObjectif)}\n` +
      `Le ${cible === "dg" ? "DG" : "DGA"} doit maintenant valider dans Paramètres.`);
    toast(`Visé — en attente de validation par le ${cible === "dg" ? "DG" : "DGA"}.`);
    return;
  }

  // CI-originated — both DG and DGA must visa
  if (pending.statut === "attente_dg_dga") {
    if (roleKey !== "dg" && roleKey !== "dga") {
      toast("Seuls le DG et le DGA valident cette proposition.");
      return;
    }
    if ((roleKey === "dg" && pending.visaDg) || (roleKey === "dga" && pending.visaDga)) {
      toast("Vous avez déjà validé cette proposition.");
      return;
    }
    const visa = { id: currentProfile()?.id || "", person: currentPerson(), le: DATA.today };
    const next = {
      ...pending,
      visaDg: roleKey === "dg" ? visa : pending.visaDg,
      visaDga: roleKey === "dga" ? visa : pending.visaDga,
    };
    DATA.parametresFinanciersPending = next;
    commit();
    const ok = await saveSetting("parametres_financiers_pending", next);
    if (!ok) {
      DATA.parametresFinanciersPending = pending;
      commit();
      toast("⚠ Échec de la validation — réessaie.");
      return;
    }
    if (next.visaDg && next.visaDga) {
      await appliquerParametresFinanciers(next, ["controle", "dg", "dga"]);
      return;
    }
    const manque = next.visaDg ? "DGA" : "DG";
    await envoyerAuxRoles([manque === "DG" ? "dg" : "dga", "controle"],
      `[Paramètres — visa ${roleLabel(roleKey)}] ${currentPerson()} a validé. Encore en attente du ${manque}.`);
    toast(`Votre validation est enregistrée — en attente du ${manque}.`);
    return;
  }

  // Complementary DG/DGA applies (after CI visa on Direction proposal)
  if (pending.proposeParId === currentProfile()?.id) {
    toast("Vous ne pouvez pas valider votre propre proposition.");
    return;
  }
  if (!((roleKey === "dg" && pending.proposeParRole === "dga") || (roleKey === "dga" && pending.proposeParRole === "dg"))) {
    toast("Seul le DG ou le DGA complémentaire peut valider à cette étape.");
    return;
  }
  await appliquerParametresFinanciers(pending, [pending.proposeParRole, "controle"]);
}

export async function rejeterParametresFinanciers() {
  const pending = DATA.parametresFinanciersPending;
  const roleKey = currentRole()?.key || "";
  if (!pending) { toast("Aucune proposition en attente."); return; }
  if (pending.proposeParId === currentProfile()?.id) {
    toast("Utilisez « Annuler ma proposition ».");
    return;
  }
  const asControle = (roleKey === "controle" || isActingAs("controle")) && pending.statut === "attente_controle";
  const asDirection = pending.statut === "attente_direction"
    && ((roleKey === "dg" && pending.proposeParRole === "dga") || (roleKey === "dga" && pending.proposeParRole === "dg"));
  const asDgDga = pending.statut === "attente_dg_dga" && (roleKey === "dg" || roleKey === "dga");
  if (!asControle && !asDirection && !asDgDga) {
    toast("Vous ne pouvez pas rejeter à cette étape.");
    return;
  }
  DATA.parametresFinanciersPending = null;
  commit();
  const ok = await saveSetting("parametres_financiers_pending", null);
  if (!ok) toast("⚠ Échec du rejet en base — réessaie.");
  else {
    const notify = asDgDga
      ? ["controle", "dg", "dga"]
      : [pending.proposeParRole, ...(asDirection ? ["controle" as const] : [])];
    await envoyerAuxRoles(notify,
      `[Paramètres rejetés] Proposition de solde de trésorerie / objectif de CA rejetée par ${currentPerson()} (${roleLabel(roleKey)}).`);
    toast("Proposition rejetée.");
  }
}

export async function annulerParametresFinanciers() {
  const pending = DATA.parametresFinanciersPending;
  if (!pending || pending.proposeParId !== currentProfile()?.id) {
    toast("Aucune de vos propositions à annuler.");
    return;
  }
  DATA.parametresFinanciersPending = null;
  commit();
  const ok = await saveSetting("parametres_financiers_pending", null);
  toast(ok ? "Proposition annulée." : "⚠ Échec de l'annulation — réessaie.");
}

export async function parametresGroupeSubmit(tresorerieTxt: string, caObjectifTxt: string) {
  const tresorerieBase = parseMontant(tresorerieTxt);
  const caObjectif = parseMontant(caObjectifTxt);
  DATA.stats.tresorerieBase = tresorerieBase;
  DATA.stats.caObjectif = caObjectif;
  toast("Paramètres mis à jour.");
  commit();
  await dbUpsertParametresGroupe(tresorerieBase, caObjectif);
}

export async function dbUpsertParametresGroupe(tresorerieBase: number, caObjectif: number) {
  const [ok1, ok2] = await Promise.all([saveSetting("tresorerie_base", tresorerieBase), saveSetting("ca_objectif_mensuel", caObjectif)]);
  if (!ok1 || !ok2) toast("⚠ Échec de l'enregistrement des paramètres en base — réessaie.");
}

/** The DG parameters panel lives on its own page (ViewDG_parametres); the treasury view shows the ledger only. */
export function renderTresoreriePanel() {
  return renderTresoreriePanelInner();
}

export function ViewComptable_tresorerie() {
  useData();
  return renderTresoreriePanel();
}

export function ViewDG_parametres() {
  useData();
  return (
    <>
      {renderParametresGroupePanel()}
      {renderTresoreriePanelInner()}
    </>
  );
}
