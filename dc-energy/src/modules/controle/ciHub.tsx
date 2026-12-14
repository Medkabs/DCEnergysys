/**
 * Contrôle Interne — modules de contrôle production
 * (file assignée, investigations, dossier 360° imprimable, échantillonnage signé, conformité verrouillée).
 */
import { useEffect, useMemo, useState } from "react";
import { dossierEnRetard, getAppConfig } from "@/store/appConfig";
import { DATA, commit, scoped, useData, currentFiliale } from "@/store/data";
import { currentPerson, currentPersonIdentity, currentProfile, go, switchView } from "@/store/session";
import { dbInsert, nextRefFrais } from "@/lib/db";
import { toast, openModal, closeModal, Modal } from "@/lib/ui";
import { exportToExcel, printHtml, parsePJ } from "@/lib/documents";
import { FILIALE } from "@/lib/config";
import { escapeHtml, fmtGNF, fmtLitres, uid } from "@/lib/format";
import { Panel, Kpi, KpiGrid, TableWrap, EmptyRow } from "@/components/kit";
import { delaiCIDepasse } from "@/modules/manuel/manuelViews";
import { auditCarburantData } from "@/modules/operations/helpers";
import { openControleModal } from "@/modules/comptable";
import { sortiesPourControle } from "@/store/sortiesArgent";
import {
  assignerDossier, getCiControl, getDossierMeta, ouvrirInvestigation, persistCiControl,
  saveEchantillon, signerEchantillon, updateInvestigation, upsertDossierMeta, verrouillerConformite,
  type CiEchantillon, type CiInvestigation, type CiTravailStatut,
} from "./ciControl";

export type CiInboxItem = {
  id: string;
  ref: string;
  type: string;
  titre: string;
  detail: string;
  view: string;
  montant?: number;
  jours?: number;
  retard: boolean;
  priorite: number;
  openRef?: string;
};

const VIEW_DEEP: Record<string, string> = {
  AP: "ap_view",
  GAPD: "controle_gapd",
  Décaissement: "decaissement_a_verifier",
  "Seuil créance": "seuils_a_valider",
  "BC carburant": "bc_a_viser",
  "Commande vente": "commandes_vente_a_valider",
  "Fournisseur achat": "fournisseur_achat_a_valider",
  Contrat: "contrats_a_valider",
  Transporteur: "fournisseurs_a_valider",
  Employé: "employes_a_valider",
  "Modif. employé": "employes_a_valider",
  "Contrat travail": "contrats_travail_a_valider",
  Rapprochement: "rapprochements_a_valider",
  Congé: "conges_a_valider",
  Approvisionnement: "appros_caisse",
  "Sortie d'argent": "sorties_a_verifier",
  "Intl fournisseur": "intl_fournisseurs",
  "Intl prix": "intl_prix",
  "Après coup": "modifs_apres_coup",
};

function ageJours(v: any): number {
  if (v == null || v === "") return 0;
  if (typeof v === "number" && Number.isFinite(v)) return Math.max(0, v);
  const t = Date.parse(String(v));
  if (Number.isNaN(t)) return 0;
  return Math.max(0, Math.floor((Date.now() - t) / 86400000));
}

function travailLabel(s?: CiTravailStatut) {
  if (s === "en_cours") return "En cours";
  if (s === "en_attente_info") return "Attente info";
  if (s === "termine") return "Terminé";
  return "À faire";
}

/** Collecte toutes les files Contrôle Interne dans une inbox priorisée. */
export function collectCiInbox(): CiInboxItem[] {
  const items: CiInboxItem[] = [];
  const meta = getCiControl().meta;
  const push = (it: Omit<CiInboxItem, "retard" | "priorite"> & { retard?: boolean; priorite?: number }) => {
    const m = meta[it.id];
    if (m?.statutTravail === "termine") return;
    const jours = it.jours ?? 0;
    const retard = it.retard ?? dossierEnRetard(jours);
    const prioriteBase = it.priorite ?? (retard ? 0 : 10) + Math.min(jours, 30) * 0.01;
    items.push({
      ...it,
      retard,
      priorite: m?.prioriteForcee != null ? m.prioriteForcee : prioriteBase,
    });
  };

  for (const p of scoped<any>(DATA.paiements || [])) {
    if (p.statut !== "attente_controle_interne") continue;
    push({
      id: `ap-${p.id}`, ref: p.ref, type: "AP", titre: p.fournisseur || p.ref,
      detail: p.ecart ? "Écart facture / BC" : `Paiement · ${p.categorie || ""}`,
      view: "ap_view", montant: p.montant, jours: p.jours || 0, openRef: p.ref,
      retard: !!p.ecart || dossierEnRetard(p.jours || 0),
      priorite: p.ecart ? 0 : undefined,
    });
  }
  for (const d of scoped<any>(DATA.decaissements || [])) {
    if (d.statut !== "attente_controle") continue;
    const depuis = d.comptableConfirmeLe || d.dateCreation;
    push({
      id: `dc-${d.id}`, ref: d.ref, type: "Décaissement", titre: d.objet || d.ref,
      detail: "Décaissement à viser", view: "decaissement_a_verifier", montant: d.montant,
      jours: ageJours(depuis), retard: delaiCIDepasse(depuis, "48h"), openRef: d.ref,
    });
  }
  for (const c of scoped<any>(DATA.commandesClients || [])) {
    if (c.statut === "attente_controle_seuil") {
      const depuis = c.comptableSeuilValideLe || c.dateCreation;
      push({
        id: `seu-${c.id}`, ref: c.ref, type: "Seuil créance", titre: c.client || c.ref,
        detail: "Dépassement de seuil de créance", view: "seuils_a_valider", montant: c.montant,
        jours: ageJours(depuis), retard: delaiCIDepasse(depuis, "24h"), openRef: c.ref,
      });
    }
    if (c.statut === "attente_controle_bc") {
      push({
        id: `bc-${c.id}`, ref: c.ref, type: "BC carburant", titre: c.client || c.ref,
        detail: "Bon de commande à viser", view: "bc_a_viser", montant: c.montant,
        jours: ageJours(c.dateCreation), retard: delaiCIDepasse(c.dateCreation, "24h"), openRef: c.ref,
      });
    }
    if (c.statut === "attente_controle_interne_vente") {
      push({
        id: `cv-${c.id}`, ref: c.ref, type: "Commande vente", titre: c.client || c.ref,
        detail: "Ancien circuit — commande à contrôler avant DG", view: "commandes_vente_a_valider", montant: c.montant,
        jours: ageJours(c.dateCreation), retard: delaiCIDepasse(c.dateCreation, "24h"), openRef: c.ref,
      });
    }
  }
  for (const g of DATA.gapd || []) {
    if (g.lettreStatut !== "signee" || g.controleStatut !== "attente") continue;
    const ref = String(g.ref || g.id || "GAPD");
    push({
      id: `gapd-${String(g.id || g.ref)}`,
      ref,
      type: "GAPD",
      titre: `Dossier GAPD ${ref}`,
      detail: `Garantie signée par ${g.dgSignePar || "le DG"} — validation du Contrôle Interne requise`,
      view: "controle_gapd",
      montant: g.montant,
      jours: ageJours(g.dgSigneLe || g.dateEnvoiDG),
      openRef: ref,
    });
  }
  for (const d of scoped<any>(DATA.demandes || [])) {
    if (d.statut === "attente_validation_fournisseur") {
      push({
        id: `fourn-${d.id}`, ref: d.ref, type: "Fournisseur achat", titre: d.titre || d.ref,
        detail: "Sélection fournisseur à valider", view: "fournisseur_achat_a_valider",
        montant: d.montant, jours: d.jours || ageJours(d.dateCreation), openRef: d.ref,
      });
    }
  }
  for (const c of scoped<any>(DATA.contrats || [])) {
    if (c.statut !== "attente_controle") continue;
    push({
      id: `ct-${c.id}`, ref: c.ref, type: "Contrat", titre: c.client || c.ref,
      detail: "Contrat commercial à viser", view: "contrats_a_valider",
      jours: ageJours(c.dateCreation), retard: delaiCIDepasse(c.dateCreation, "5j"), openRef: c.ref,
    });
  }
  for (const t of scoped<any>(DATA.fournisseursTransport || [])) {
    if (t.statut !== "attente_controle") continue;
    const nom = `${t.nom || ""}${t.prenom ? ` ${t.prenom}` : ""}`.trim() || t.ref || t.id;
    push({
      id: `ft-${t.id}`, ref: t.ref || nom, type: "Transporteur", titre: nom,
      detail: "Fournisseur / transporteur à valider", view: "fournisseurs_a_valider",
      jours: ageJours(t.dateCreation), retard: delaiCIDepasse(t.dateCreation, "5j"),
    });
  }
  for (const e of scoped<any>(DATA.employes || [])) {
    if (e.statutValidationDG === "attente_controle_interne") {
      push({
        id: `emp-${e.id}`, ref: e.ref, type: "Employé", titre: e.nom || e.ref,
        detail: "Dossier employé à valider", view: "employes_a_valider",
        jours: ageJours(e.dateCreation), retard: delaiCIDepasse(e.dateCreation, "5j"),
      });
    }
    if (e.modificationEnAttente?.statut === "attente_controle_interne") {
      push({
        id: `empmod-${e.id}`, ref: e.ref, type: "Modif. employé", titre: e.nom || e.ref,
        detail: "Modification de fiche à viser", view: "employes_a_valider",
        jours: ageJours(e.modificationEnAttente?.proposeLe || e.dateCreation),
      });
    }
  }
  for (const c of scoped<any>(DATA.contratsTravail || [])) {
    if (c.statut !== "attente_controle_interne") continue;
    push({
      id: `ctt-${c.id}`, ref: c.ref, type: "Contrat travail", titre: c.employeNom || c.ref,
      detail: "Contrat de travail à valider", view: "contrats_travail_a_valider",
      jours: ageJours(c.dateCreation), retard: delaiCIDepasse(c.dateCreation, "5j"),
    });
  }
  for (const r of DATA.rapprochementsBancaires || []) {
    if (r.statut !== "attente_controle") continue;
    push({
      id: `rb-${r.id}`, ref: r.ref || r.id, type: "Rapprochement", titre: r.periode || r.ref || "Banque",
      detail: "Rapprochement bancaire à valider", view: "rapprochements_a_valider",
      jours: ageJours(r.dateChargement || r.dateCreation),
      retard: delaiCIDepasse(r.dateChargement || r.dateCreation, "5j"),
    });
  }
  for (const c of DATA.conges || []) {
    if (c.statut !== "attente_controle_interne") continue;
    push({
      id: `cg-${c.id}`, ref: c.ref, type: "Congé", titre: c.employeNom || c.ref,
      detail: `${c.type || "Congé"} · ${c.jours || 0} j`, view: "conges_a_valider",
      jours: ageJours(c.dateCreation),
    });
  }
  const intl = (DATA as any).achatsIntl || {};
  for (const f of intl.fournisseurs || []) {
    if (f.statut !== "attente_controle") continue;
    push({
      id: `intl-f-${f.id}`, ref: f.nom || f.id, type: "Intl fournisseur", titre: f.nom || f.id,
      detail: f.changementBancaire ? "Changement bancaire" : "Fournisseur international",
      view: "intl_fournisseurs",
    });
  }
  for (const r of intl.recherches || []) {
    if (r.statut !== "attente_controle") continue;
    push({
      id: `intl-r-${r.id}`, ref: r.ref, type: "Intl prix", titre: r.ref,
      detail: "Recherche de prix à viser", view: "intl_prix",
    });
  }
  for (const d of scoped<any>(DATA.demandes || [])) {
    if (d.modifieApresCoupPar) {
      push({
        id: `apres-da-${d.id}`, ref: d.ref, type: "Après coup", titre: d.titre || d.ref,
        detail: `DA modifiée après coup par ${d.modifieApresCoupPar}`, view: "modifs_apres_coup",
        priorite: 1, retard: true, openRef: d.ref,
      });
    }
  }
  for (const s of sortiesPourControle()) {
    const isAppro = s.kind === "appro_caisse";
    push({
      id: `sa-${s.ref}`,
      ref: s.ref,
      type: isAppro ? "Approvisionnement" : "Sortie d'argent",
      titre: s.tiers || s.libelle || s.ref,
      detail: isAppro ? "Approvisionnement de caisse à viser" : `${s.libelle || "Sortie"} à vérifier`,
      view: isAppro ? "appros_caisse" : "sorties_a_verifier",
      montant: s.montant,
      jours: ageJours(s.date),
      openRef: s.ref,
    });
  }

  return items.sort((a, b) => a.priorite - b.priorite || (b.jours || 0) - (a.jours || 0));
}

export function collectModifsApresCoup(): {
  id: string; ref: string; type: string; detail: string; par?: string; le?: string; view: string; openRef?: string;
}[] {
  const rows: ReturnType<typeof collectModifsApresCoup> = [];
  for (const d of scoped<any>(DATA.demandes || [])) {
    if (!d.modifieApresCoupPar) continue;
    rows.push({
      id: `da-${d.id}`, ref: d.ref, type: "Demande d'achat",
      detail: d.modifieApresCoupDetail || "Modifiée après validation",
      par: d.modifieApresCoupPar, le: d.modifieApresCoupLe, view: "da_view", openRef: d.ref,
    });
  }
  try {
    const a = auditCarburantData();
    for (const [i, x] of (a.documentsJointsApresCoup || []).entries()) {
      rows.push({
        id: `fuel-${i}`, ref: x.c?.ref || x.ct?.ref || `doc-${i}`, type: x.type || "Document carburant",
        detail: `Joint ${x.ecart} j après ${x.operationLabel || "l'opération"} — ${x.c?.client || ""}`,
        par: x.par, le: x.dateJoint, view: "audit_fraude_carburant", openRef: x.c?.ref,
      });
    }
  } catch { /* ignore */ }
  return rows;
}

function deepLinkFor(item: CiInboxItem) {
  go(VIEW_DEEP[item.type] || item.view);
}

export function ViewControle_fileUnique() {
  const data = useData();
  const meId = currentProfile()?.id || "";
  const [filtre, setFiltre] = useState("");
  const [type, setType] = useState("");
  const [retardsOnly, setRetardsOnly] = useState(false);
  const [mineOnly, setMineOnly] = useState(false);
  const [statutF, setStatutF] = useState("");
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const items = useMemo(() => collectCiInbox(), [data]);
  const types = Array.from(new Set(items.map((i) => i.type))).sort();
  const visibles = items.filter((i) => {
    const m = getDossierMeta(i.id);
    if (mineOnly && m.assigneAId && m.assigneAId !== meId) return false;
    if (mineOnly && !m.assigneAId && m.assigneA) {
      const me = currentPersonIdentity() || currentPerson();
      const assigned = String(m.assigneA);
      if (assigned !== me && assigned !== currentPerson() && !assigned.startsWith(`${me} (`)) return false;
    }
    if (statutF && (m.statutTravail || "a_faire") !== statutF) return false;
    if (type && i.type !== type) return false;
    if (retardsOnly && !i.retard) return false;
    if (filtre && !`${i.ref} ${i.titre} ${i.detail}`.toLowerCase().includes(filtre.toLowerCase())) return false;
    return true;
  });
  const nRetard = items.filter((i) => i.retard).length;
  const nAssignes = items.filter((i) => getDossierMeta(i.id).assigneA).length;

  return (
    <div className="panel">
      <div className="panel-head">
        <h3>File unique — Contrôle Interne</h3>
        <span className="count">{visibles.length} · {nRetard} en retard · {nAssignes} assigné{nAssignes > 1 ? "s" : ""}</span>
      </div>
      <div className="rowsub" style={{ marginBottom: 10 }}>
        File de production : assignation, statut de travail, notes, SLA et lien d'action. Les dossiers marqués « Terminé » disparaissent de la file active.
      </div>
      <div className="toolbar-row" style={{ marginBottom: 12, gap: 10, flexWrap: "wrap" }}>
        <input className="field-input" style={{ maxWidth: 220 }} placeholder="Rechercher…" value={filtre} onChange={(e) => setFiltre(e.target.value)} />
        <select className="field-input" style={{ maxWidth: 180 }} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Tous les types</option>
          {types.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select className="field-input" style={{ maxWidth: 160 }} value={statutF} onChange={(e) => setStatutF(e.target.value)}>
          <option value="">Tous statuts travail</option>
          <option value="a_faire">À faire</option>
          <option value="en_cours">En cours</option>
          <option value="en_attente_info">Attente info</option>
        </select>
        <label className="rowsub" style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={retardsOnly} onChange={(e) => setRetardsOnly(e.target.checked)} /> Retards
        </label>
        <label className="rowsub" style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} /> Mes dossiers
        </label>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Type</th><th>Réf.</th><th>Objet</th><th>SLA</th><th>Assigné</th><th>Travail</th><th>Montant</th><th></th></tr></thead>
          <tbody>
            {visibles.length === 0 ? <EmptyRow cols={8}>Aucun dossier pour ce filtre.</EmptyRow> : null}
            {visibles.map((i) => {
              const m = getDossierMeta(i.id);
              return (
                <tr key={i.id} style={i.retard ? { background: "var(--red-bg)" } : undefined}>
                  <td><span className="tag tag-neutral">{i.type}</span></td>
                  <td className="ref">{i.ref}</td>
                  <td className="rowtitle">{i.titre}<div className="rowsub">{i.detail}</div>{m.note ? <div className="rowsub">Note : {m.note}</div> : null}</td>
                  <td className="rowsub">{i.jours != null ? `${i.jours} j` : "—"}{i.retard ? <div className="lateflag">Délai</div> : null}</td>
                  <td className="rowsub">{m.assigneA || "—"}</td>
                  <td className="rowsub">{travailLabel(m.statutTravail)}</td>
                  <td className="amount">{i.montant != null ? fmtGNF(i.montant) : "—"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button type="button" className="btn gold sm" onClick={() => deepLinkFor(i)}>Traiter</button>{" "}
                    <button
                      type="button"
                      className="btn ghost sm"
                      disabled={assigningId === i.id}
                      onClick={async () => {
                        setAssigningId(i.id);
                        try {
                          await assignerDossier(i.id);
                        } finally {
                          setAssigningId(null);
                        }
                      }}
                    >
                      {assigningId === i.id ? "Assignation…" : "M'assigner"}
                    </button>{" "}
                    <button type="button" className="btn ghost sm" onClick={() => openMetaModal(i)}>Meta</button>{" "}
                    {i.openRef ? <button type="button" className="btn ghost sm" onClick={() => openDossier360(i.openRef!)}>360°</button> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}

function openMetaModal(item: CiInboxItem) {
  openModal(<DossierMetaModal item={item} />);
}

function DossierMetaModal({ item }: { item: CiInboxItem }) {
  useData();
  const m = getDossierMeta(item.id);
  const [note, setNote] = useState(m.note || "");
  const [statut, setStatut] = useState<CiTravailStatut>(m.statutTravail || "a_faire");
  const [prio, setPrio] = useState(m.prioriteForcee != null ? String(m.prioriteForcee) : "");
  const [saving, setSaving] = useState(false);
  return (
    <Modal
      title={`Pilotage — ${item.ref}`}
      sub={item.titre}
      width={480}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={closeModal}>Annuler</button>
          <button
            type="button"
            className="btn gold"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                const saved = await upsertDossierMeta(item.id, {
                  note: note.trim() || undefined,
                  statutTravail: statut,
                  prioriteForcee: prio === "" ? undefined : Number(prio),
                  vuLe: DATA.today,
                });
                if (saved) closeModal();
                else setSaving(false);
              } catch (error) {
                console.error("[ci_control] meta save failed", error);
                const message = error instanceof Error ? error.message : "erreur inconnue";
                toast(`Échec d'enregistrement des métadonnées CI — ${message}.`);
                setSaving(false);
              }
            }}
          >
            {saving ? "Enregistrement…" : "Enregistrer"}
          </button>
        </>
      }
    >
      <div className="field-label">Statut de travail</div>
      <select className="field-input" value={statut} onChange={(e) => setStatut(e.target.value as CiTravailStatut)}>
        <option value="a_faire">À faire</option>
        <option value="en_cours">En cours</option>
        <option value="en_attente_info">Attente d'information</option>
        <option value="termine">Terminé (retire de la file active)</option>
      </select>
      <div className="field-label" style={{ marginTop: 10 }}>Priorité forcée (0 = max)</div>
      <input className="field-input" value={prio} onChange={(e) => setPrio(e.target.value)} placeholder="Laisser vide = auto SLA" />
      <div className="field-label" style={{ marginTop: 10 }}>Note interne</div>
      <textarea className="field-input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
    </Modal>
  );
}

function findDossierBundle(ref: string) {
  const r = String(ref || "").trim();
  if (!r) return null;
  const paiement = (DATA.paiements || []).find((p: any) => p.ref === r || p.dossierRef === r || p.id === r);
  const demande = (DATA.demandes || []).find((d: any) => d.ref === r || d.ref === paiement?.dossierRef);
  const commande = (DATA.commandesClients || []).find((c: any) => c.ref === r);
  const decaissement = (DATA.decaissements || []).find((d: any) => d.ref === r);
  const contrat = (DATA.contrats || []).find((c: any) => c.ref === r);
  const validations = [
    ...(DATA.historiqueValidations || []).filter((h: any) => h.dossier === r || h.dossier === paiement?.ref || h.dossier === demande?.ref),
    ...(DATA.workflowApprovals || []).filter((h: any) => h.dossier === r || h.recordRef === r),
  ];
  const anomalies = (DATA.anomalies || []).filter((a: any) => a.source === r || a.source === paiement?.ref || a.source === demande?.ref);
  const investigations = getCiControl().investigations.filter((i) => i.sourceRef === r || i.ref === r);
  const pieces = [
    ...(paiement?.piecesJointes || []).map((p: any) => ({ source: "AP", raw: p })),
    ...(demande?.piecesJointes || []).map((p: any) => ({ source: "DA", raw: p })),
    ...(demande?.pieceJointe ? [{ source: "DA", raw: demande.pieceJointe }] : []),
    ...(commande?.pieceJointe ? [{ source: "BC", raw: commande.pieceJointe }] : []),
  ];
  return { ref: r, paiement, demande, commande, decaissement, contrat, validations, anomalies, investigations, pieces };
}

export function openDossier360(ref: string) {
  openModal(<Dossier360Modal refKey={ref} />);
}

function Dossier360Modal({ refKey }: { refKey: string }) {
  useData();
  const b = findDossierBundle(refKey);
  if (!b) return null;

  const packPdf = () => {
    const pjHtml = b.pieces.map((p) => {
      const parsed = parsePJ(p.raw);
      return `<li>${escapeHtml(p.source)} — ${escapeHtml(parsed?.name || "pièce")}${parsed?.url ? ` — <a href="${escapeHtml(parsed.url)}">lien</a>` : ""}</li>`;
    }).join("") || "<li>Aucune</li>";
    const valHtml = b.validations.slice(0, 40).map((h: any) =>
      `<tr><td>${escapeHtml(h.quand || "")}</td><td>${escapeHtml(h.action || h.decision || "")}</td><td>${escapeHtml(h.qui || h.acteur || "")}</td><td>${escapeHtml(h.motif || "")}</td></tr>`).join("");
    printHtml(`
      <h1>Pack de preuves — ${escapeHtml(b.ref)}</h1>
      <p>${escapeHtml(FILIALE)} · Édité le ${escapeHtml(DATA.today)} par ${escapeHtml(currentPerson())}</p>
      <h2>Synthèse</h2>
      <table>
        <tr><th>DA</th><td>${escapeHtml(b.demande?.ref || "—")} · ${escapeHtml(b.demande?.statut || "")} · ${b.demande ? fmtGNF(b.demande.montant || 0) : ""}</td></tr>
        <tr><th>AP</th><td>${escapeHtml(b.paiement?.ref || "—")} · ${escapeHtml(b.paiement?.statut || "")} · ${b.paiement ? fmtGNF(b.paiement.montant || 0) : ""}</td></tr>
        <tr><th>Commande</th><td>${escapeHtml(b.commande?.ref || "—")} · ${escapeHtml(b.commande?.statut || "")}</td></tr>
        <tr><th>Décaissement</th><td>${escapeHtml(b.decaissement?.ref || "—")}</td></tr>
        <tr><th>Contrat</th><td>${escapeHtml(b.contrat?.ref || "—")}</td></tr>
      </table>
      <h2>Pièces jointes</h2><ul>${pjHtml}</ul>
      <h2>Validations</h2>
      <table><thead><tr><th>Date</th><th>Action</th><th>Auteur</th><th>Motif</th></tr></thead><tbody>${valHtml || "<tr><td colspan=4>Aucune</td></tr>"}</tbody></table>
      <h2>Anomalies / investigations</h2>
      <p>Anomalies : ${b.anomalies.map((a: any) => escapeHtml(a.ref)).join(", ") || "—"}</p>
      <p>Investigations : ${b.investigations.map((i) => escapeHtml(i.ref)).join(", ") || "—"}</p>
    `, `Pack preuves ${b.ref}`);
  };

  const exporter = () => {
    exportToExcel(`dossier_${b.ref}`, ["Champ", "Valeur", "Extra", "Statut", "Montant"], [
      ["Référence", b.ref],
      ["DA", b.demande?.ref || "—", b.demande?.titre || "", b.demande?.statut || "", b.demande?.montant ?? ""],
      ["AP", b.paiement?.ref || "—", b.paiement?.fournisseur || "", b.paiement?.statut || "", b.paiement?.montant ?? ""],
      ["Commande", b.commande?.ref || "—", b.commande?.client || "", b.commande?.statut || "", b.commande?.montant ?? ""],
      ["Décaissement", b.decaissement?.ref || "—", b.decaissement?.objet || "", b.decaissement?.statut || "", b.decaissement?.montant ?? ""],
      ["Contrat", b.contrat?.ref || "—", b.contrat?.client || "", b.contrat?.statut || ""],
      [],
      ["Validations"],
      ...b.validations.map((h: any) => [h.quand || h.date || "", h.action || h.decision || "", h.qui || h.acteur || "", h.motif || ""]),
      [],
      ["Anomalies"],
      ...b.anomalies.map((a: any) => [a.ref, a.type, a.statut, a.description]),
      [],
      ["Investigations"],
      ...b.investigations.map((i) => [i.ref, i.type, i.statut, i.titre]),
      [],
      ["Pièces"],
      ...b.pieces.map((p) => [p.source, parsePJ(p.raw)?.name || "", parsePJ(p.raw)?.url || ""]),
    ]);
    toast("Export dossier généré.");
  };

  return (
    <Modal
      title={`Dossier 360° — ${b.ref}`}
      width={760}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={closeModal}>Fermer</button>
          <button type="button" className="btn ghost" onClick={exporter}>Excel</button>
          <button type="button" className="btn ghost" onClick={packPdf}>Pack PDF / impression</button>
          {b.paiement?.statut === "attente_controle_interne" ? (
            <button type="button" className="btn gold" onClick={() => { closeModal(); openControleModal(b.paiement.id); }}>Vérifier l'AP</button>
          ) : null}
          {b.demande ? <button type="button" className="btn ghost" onClick={() => { closeModal(); go("da_view"); }}>DA</button> : null}
          {b.commande ? <button type="button" className="btn ghost" onClick={() => { closeModal(); go(b.commande.statut === "attente_controle_bc" ? "bc_a_viser" : "seuils_a_valider"); }}>Commande</button> : null}
        </>
      }
    >
      <div className="rowsub" style={{ marginBottom: 10 }}>Pack de preuves production : synthèse, pièces, validations, anomalies, investigations.</div>
      <div className="stat-row"><span>Demande d'achat</span><span className="v">{b.demande ? `${b.demande.ref} · ${b.demande.statut}` : "—"}</span></div>
      <div className="stat-row"><span>Autorisation de paiement</span><span className="v">{b.paiement ? `${b.paiement.ref} · ${fmtGNF(b.paiement.montant || 0)} · ${b.paiement.statut}` : "—"}</span></div>
      <div className="stat-row"><span>Commande client</span><span className="v">{b.commande ? `${b.commande.ref} · ${b.commande.statut}` : "—"}</span></div>
      <div className="stat-row"><span>Décaissement</span><span className="v">{b.decaissement ? `${b.decaissement.ref} · ${b.decaissement.statut}` : "—"}</span></div>
      <div className="stat-row"><span>Contrat</span><span className="v">{b.contrat ? `${b.contrat.ref} · ${b.contrat.statut}` : "—"}</span></div>
      <div className="field-label" style={{ marginTop: 12 }}>Pièces ({b.pieces.length})</div>
      <ul className="rowsub" style={{ margin: 0, paddingLeft: 18 }}>
        {b.pieces.length === 0 ? <li>Aucune</li> : null}
        {b.pieces.map((p, i) => {
          const pj = parsePJ(p.raw);
          return <li key={i}>{p.source} — {pj?.name || "pièce"}{pj?.url ? <> · <button type="button" className="btn ghost sm" onClick={() => window.open(pj.url!, "_blank")}>Ouvrir</button></> : null}</li>;
        })}
      </ul>
      <div className="field-label" style={{ marginTop: 12 }}>Validations ({b.validations.length})</div>
      <ul className="rowsub" style={{ margin: 0, paddingLeft: 18 }}>
        {b.validations.length === 0 ? <li>Aucune entrée</li> : null}
        {b.validations.slice(0, 15).map((h: any, i: number) => (
          <li key={i}>{h.quand || "—"} — {h.action || h.decision} ({h.qui || h.acteur || "—"})</li>
        ))}
      </ul>
      <div className="field-label" style={{ marginTop: 12 }}>Anomalies ({b.anomalies.length}) · Investigations ({b.investigations.length})</div>
      <ul className="rowsub" style={{ margin: 0, paddingLeft: 18 }}>
        {b.anomalies.map((a: any) => <li key={a.id}>{a.ref} · {a.type} · {a.statut}</li>)}
        {b.investigations.map((i) => <li key={i.id}>{i.ref} · {i.statut} · {i.titre}</li>)}
        {!b.anomalies.length && !b.investigations.length ? <li>Aucune</li> : null}
      </ul>
    </Modal>
  );
}

export function ViewControle_dossier360() {
  const [ref, setRef] = useState("");
  return (
    <div className="panel">
      <div className="panel-head"><h3>Dossier 360° / pack de preuves</h3></div>
      <div className="rowsub" style={{ marginBottom: 12 }}>Référence AP, DA, commande, décaissement ou contrat — export Excel + pack imprimable.</div>
      <div className="row wrap" style={{ gap: 8 }}>
        <input className="field-input" style={{ maxWidth: 280 }} placeholder="Ex : AP-2026-0143" value={ref} onChange={(e) => setRef(e.target.value)} />
        <button type="button" className="btn gold" onClick={() => { if (!ref.trim()) { toast("Indique une référence."); return; } openDossier360(ref.trim()); }}>Ouvrir</button>
      </div>
    </div>
  );
}

export function ViewControle_modifsApresCoup() {
  const data = useData();
  const rows = useMemo(() => collectModifsApresCoup(), [data]);
  const invs = getCiControl().investigations.filter((i) => i.type === "apres_coup" || i.type === "fraude_carburant");
  return (
    <>
      <div className="panel">
        <div className="panel-head">
          <h3>Modifications après coup</h3>
          <span className="count">{rows.length} signalement{rows.length > 1 ? "s" : ""}</span>
        </div>
        <div className="rowsub" style={{ marginBottom: 12 }}>
          Escalade production : ouvrir une investigation suivie (responsable, échéance, journal d'actions) ou créer une anomalie.
        </div>
        <TableWrap>
          <table>
            <thead><tr><th>Type</th><th>Référence</th><th>Détail</th><th>Par</th><th>Le</th><th></th></tr></thead>
            <tbody>
              {rows.length === 0 ? <EmptyRow cols={6}>Aucune modification après coup détectée.</EmptyRow> : null}
              {rows.map((r) => (
                <tr key={r.id} style={{ background: "var(--red-bg)" }}>
                  <td>{r.type}</td>
                  <td className="ref">{r.ref}</td>
                  <td className="rowtitle">{r.detail}</td>
                  <td className="rowsub">{r.par || "—"}</td>
                  <td className="rowsub">{r.le || "—"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button type="button" className="btn gold sm" onClick={() => go(r.view)}>Ouvrir</button>{" "}
                    <button type="button" className="btn ghost sm" onClick={() => void ouvrirInvestigation({
                      type: r.type.includes("carburant") || r.view.includes("fraude") ? "fraude_carburant" : "apres_coup",
                      sourceRef: r.ref,
                      titre: `${r.type} — ${r.ref}`,
                      description: r.detail,
                    }).then((inv) => { if (inv) go("investigations_ci"); })}>Investigation</button>{" "}
                    <button type="button" className="btn ghost sm" onClick={() => void creerAnomalieDepuis({
                      type: "Conformité documentaire",
                      description: `${r.type} ${r.ref} — ${r.detail}`,
                      source: r.ref,
                    })}>Anomalie</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </div>
      <Panel title="Investigations liées (aperçu)" count={invs.filter((i) => i.statut !== "cloturee").length}>
        <div className="rowsub" style={{ marginBottom: 8 }}>
          <button type="button" className="btn ghost sm" onClick={() => go("investigations_ci")}>Registre complet des investigations</button>
        </div>
      </Panel>
    </>
  );
}

export function ViewControle_investigations() {
  const data = useData();
  const list = useMemo(() => getCiControl().investigations, [data]);
  const [filtre, setFiltre] = useState<"ouvertes" | "toutes">("ouvertes");
  const visibles = list.filter((i) => filtre === "toutes" || i.statut !== "cloturee");

  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Investigations Contrôle Interne</h3>
        <span className="count">{visibles.length}</span>
      </div>
      <div className="toolbar-row" style={{ marginBottom: 12, gap: 10 }}>
        <select className="field-input" style={{ maxWidth: 180 }} value={filtre} onChange={(e) => setFiltre(e.target.value as any)}>
          <option value="ouvertes">Ouvertes / en cours</option>
          <option value="toutes">Toutes</option>
        </select>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Réf.</th><th>Type</th><th>Source</th><th>Titre</th><th>Responsable</th><th>Échéance</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            {visibles.length === 0 ? <EmptyRow cols={8}>Aucune investigation.</EmptyRow> : null}
            {visibles.map((inv) => (
              <tr key={inv.id} style={inv.statut === "escaladee" ? { background: "var(--red-bg)" } : undefined}>
                <td className="ref">{inv.ref}</td>
                <td>{inv.type}</td>
                <td className="ref"><button type="button" className="btn ghost sm" onClick={() => openDossier360(inv.sourceRef)}>{inv.sourceRef}</button></td>
                <td className="rowtitle">{inv.titre}</td>
                <td className="rowsub">{inv.responsable || "—"}</td>
                <td className="rowsub">{inv.echeance || "—"}</td>
                <td>{inv.statut}</td>
                <td><button type="button" className="btn gold sm" onClick={() => openInvModal(inv)}>Gérer</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}

function openInvModal(inv: CiInvestigation) {
  openModal(<InvestigationModal invId={inv.id} />);
}

function InvestigationModal({ invId }: { invId: string }) {
  useData();
  const inv = getCiControl().investigations.find((x) => x.id === invId);
  const [statut, setStatut] = useState(inv?.statut || "ouverte");
  const [responsable, setResponsable] = useState(inv?.responsable || "");
  const [echeance, setEcheance] = useState(inv?.echeance || "");
  const [action, setAction] = useState("");
  const [saving, setSaving] = useState(false);
  if (!inv) return null;
  return (
    <Modal
      title={inv.ref}
      sub={inv.titre}
      width={560}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={closeModal}>Fermer</button>
          <button
            type="button"
            className="btn gold"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              const saved = await updateInvestigation(inv.id, {
                statut: statut as CiInvestigation["statut"],
                responsable: responsable.trim() || null,
                echeance: echeance || null,
                actionTexte: action.trim() || undefined,
                dateCloture: statut === "cloturee" ? DATA.today : inv.dateCloture,
              });
              if (saved) closeModal();
              else setSaving(false);
            }}
          >
            {saving ? "Enregistrement…" : "Enregistrer"}
          </button>
        </>
      }
    >
      <div className="rowsub" style={{ marginBottom: 8 }}>{inv.description}</div>
      <div className="field-label">Statut</div>
      <select className="field-input" value={statut} onChange={(e) => setStatut(e.target.value as any)}>
        <option value="ouverte">Ouverte</option>
        <option value="en_cours">En cours</option>
        <option value="escaladee">Escaladée</option>
        <option value="cloturee">Clôturée</option>
      </select>
      <div className="field-label" style={{ marginTop: 8 }}>Responsable</div>
      <input className="field-input" value={responsable} onChange={(e) => setResponsable(e.target.value)} />
      <div className="field-label" style={{ marginTop: 8 }}>Échéance</div>
      <input type="date" className="field-input" value={echeance || ""} onChange={(e) => setEcheance(e.target.value)} />
      <div className="field-label" style={{ marginTop: 8 }}>Nouvelle action (journal)</div>
      <textarea className="field-input" rows={2} value={action} onChange={(e) => setAction(e.target.value)} />
      <div className="field-label" style={{ marginTop: 12 }}>Journal</div>
      <ul className="rowsub" style={{ margin: 0, paddingLeft: 18 }}>
        {(inv.actions || []).map((a, i) => <li key={i}>{a.le} — {a.qui} : {a.texte}</li>)}
      </ul>
    </Modal>
  );
}

export function ViewControle_antifraudeAction() {
  const data = useData();
  const a = useMemo(() => {
    try { return auditCarburantData(); } catch { return null; }
  }, [data]);
  const anomaliesOuvertes = scoped(data.anomalies || []).filter((x: any) => x.statut !== "cloturee");
  const invOuvertes = getCiControl().investigations.filter((i) => i.statut !== "cloturee" && (i.type === "fraude_carburant" || i.type === "apres_coup"));
  const rapprochements = (data.rapprochementsStock || []).slice().sort((x: any, y: any) => new Date(y.date).getTime() - new Date(x.date).getTime());
  const dernier = rapprochements[0];
  const joursDepuis = dernier ? ageJours(dernier.date) : 999;
  const seuilComptage = Math.max(1, Number(getAppConfig().comptageCaisseJours) || 30);

  return (
    <>
      <Panel title="Anti-fraude carburant — pilotage production" sub="KPIs, investigations ouvertes, rapprochement physique, actions d'escalade.">
        <KpiGrid>
          <Kpi label="Sans aucun BC" value={a ? fmtLitres(a.volumeSansAucunBC) : "—"} tone={a && a.volumeSansAucunBC > 0 ? "danger" : undefined} />
          <Kpi label="BC non visé" value={a ? fmtLitres(a.volumeSansVisa) : "—"} tone={a && a.volumeSansVisa > 0 ? "danger" : undefined} />
          <Kpi label="Docs après coup" value={String(a?.documentsJointsApresCoup?.length || 0)} tone={(a?.documentsJointsApresCoup?.length || 0) > 0 ? "danger" : undefined} />
          <Kpi label="Investigations ouvertes" value={String(invOuvertes.length)} tone={invOuvertes.length ? "danger" : undefined} />
        </KpiGrid>
        <div className="stat-row" style={{ marginTop: 8 }}>
          <span>Dernier rapprochement physique stock</span>
          <span className="v">{dernier ? `${dernier.date} (${joursDepuis} j)` : "Aucun"}</span>
        </div>
        {joursDepuis > seuilComptage ? <div className="lateflag" style={{ marginTop: 6 }}>Rapprochement physique en retard (&gt; {seuilComptage} j)</div> : null}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
          <button type="button" className="btn gold" onClick={() => go("audit_fraude_carburant")}>Audit détaillé</button>
          <button type="button" className="btn ghost" onClick={() => go("investigations_ci")}>Investigations</button>
          <button type="button" className="btn ghost" onClick={() => go("modifs_apres_coup")}>Après coup</button>
          <button type="button" className="btn ghost" onClick={() => go("anomalies")}>Anomalies ({anomaliesOuvertes.length})</button>
        </div>
      </Panel>
      <Panel title="Escalade rapide" count={`${(a?.citernesSansAucunBC?.length || 0) + (a?.documentsJointsApresCoup?.length || 0)}`}>
        <TableWrap>
          <table>
            <thead><tr><th>Signal</th><th>Réf.</th><th>Détail</th><th></th></tr></thead>
            <tbody>
              {(a?.citernesSansAucunBC || []).slice(0, 10).map((x: any, i: number) => (
                <tr key={`s-${i}`}>
                  <td><span className="tag" style={{ color: "var(--red-dark)", background: "var(--red-bg)" }}>Sans BC</span></td>
                  <td className="ref">{x.c?.ref}</td>
                  <td>{x.c?.client}</td>
                  <td>
                    <button type="button" className="btn ghost sm" onClick={() => void ouvrirInvestigation({
                      type: "fraude_carburant", sourceRef: x.c?.ref || "", titre: `Sortie sans BC — ${x.c?.ref}`,
                      description: `Client ${x.c?.client}`,
                    })}>Investigation</button>
                  </td>
                </tr>
              ))}
              {(a?.documentsJointsApresCoup || []).slice(0, 10).map((x: any, i: number) => (
                <tr key={`d-${i}`}>
                  <td><span className="tag" style={{ color: "var(--gold-dark)", background: "var(--gold-light)" }}>Après coup</span></td>
                  <td className="ref">{x.c?.ref}</td>
                  <td>{x.type} · +{x.ecart} j</td>
                  <td>
                    <button type="button" className="btn ghost sm" onClick={() => void ouvrirInvestigation({
                      type: "apres_coup", sourceRef: x.c?.ref || "", titre: `${x.type} après coup — ${x.c?.ref}`,
                      description: `Écart ${x.ecart} j après ${x.operationLabel}`,
                    })}>Investigation</button>
                  </td>
                </tr>
              ))}
              {!a || ((a.citernesSansAucunBC?.length || 0) + (a.documentsJointsApresCoup?.length || 0) === 0) ? (
                <EmptyRow cols={4}>Aucun signal prioritaire.</EmptyRow>
              ) : null}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

export async function creerAnomalieDepuis(input: { type: string; description: string; source?: string; goToAnomalies?: boolean }) {
  const filiale = currentFiliale();
  const description = (input.description || "").trim();
  if (!description) { toast("Description manquante."); return null; }
  const ref = await nextRefFrais("anomalies", "ANOM-2026-", DATA.anomalies);
  const newA: any = {
    id: uid("anom"), ref, filiale, type: input.type || "Autre", description,
    source: input.source || null, dateDetection: DATA.today,
    responsable: null, action: null, echeance: null, statut: "ouverte", dateCloture: null, creePar: currentPerson(),
  };
  DATA.anomalies = DATA.anomalies || [];
  DATA.anomalies.push(newA);
  commit();
  const inserted = await dbInsert("anomalies", {
    ref, filiale: newA.filiale, type: newA.type, description: newA.description, source: newA.source,
    date_detection: newA.dateDetection, statut: "ouverte", cree_par: newA.creePar,
  });
  if (inserted) {
    newA.id = inserted.id;
    commit();
    toast(`${ref} créée.`);
  }
  else {
    DATA.anomalies = (DATA.anomalies || []).filter((x: any) => x !== newA);
    toast(`Échec — ${ref} non enregistrée.`);
    commit();
    return null;
  }
  if (input.goToAnomalies !== false) switchView("anomalies");
  return newA;
}

export async function lierAnomalieAuRisque(risqueId: string, anomalieRef: string) {
  const r = (DATA.risques || []).find((x: any) => x.id === risqueId || x.ref === risqueId);
  if (!r) { toast("Risque introuvable."); return; }
  const list = Array.isArray(r.anomaliesLiees) ? [...r.anomaliesLiees] : [];
  if (list.includes(anomalieRef)) { toast("Déjà liée."); return; }
  list.push(anomalieRef);
  r.anomaliesLiees = list;
  commit();
  const { dbUpdate } = await import("@/lib/db");
  const ok = await dbUpdate("risques", r.ref, { anomalies_liees: list });
  toast(ok ? `${anomalieRef} liée à ${r.ref}.` : "⚠ Lien local — échec base.");
}

function buildSampleItems(taille: number, seed: string) {
  let h = 0;
  for (const ch of String(seed)) h = ((h << 5) - h + ch.charCodeAt(0)) | 0;
  const rnd = () => { h = (h * 1103515245 + 12345) & 0x7fffffff; return h / 0x7fffffff; };
  const pick = <T,>(arr: T[], k: number) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rnd() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, Math.min(k, copy.length));
  };
  const pool = scoped<any>(DATA.paiements || []).filter((p) => p.statut === "payee");
  const caisses = (DATA.caisse?.comptages || []).slice(-40);
  const stocks = (DATA.rapprochementsStock || []).slice(-40);
  return [
    ...pick(pool, taille).map((p: any) => ({ cat: "AP payée", ref: p.ref, detail: p.fournisseur || "", montant: p.montant, coche: false })),
    ...pick(caisses, Math.min(5, taille)).map((c: any) => ({ cat: "Comptage caisse", ref: c.date || "comptage", detail: c.par || "", montant: c.ecart ?? 0, coche: false })),
    ...pick(stocks, Math.min(5, taille)).map((s: any) => ({ cat: "Rapprochement stock", ref: s.produit || s.date || "stock", detail: s.constatePar || "", montant: s.ecart ?? 0, coche: false })),
  ];
}

export function ViewControle_echantillonnage() {
  const data = useData();
  const camps = useMemo(() => getCiControl().echantillons, [data]);
  const [taille, setTaille] = useState("10");
  const [seed, setSeed] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const [actifId, setActifId] = useState<string | null>(camps[0]?.id || null);
  const actif = camps.find((c) => c.id === actifId) || null;

  const creer = async () => {
    const n = Math.max(1, Math.min(50, parseInt(taille, 10) || 10));
    const e: CiEchantillon = {
      id: uid("ciech"),
      ref: `ECH-${seed}-${String(camps.length + 1).padStart(2, "0")}`,
      periode: seed,
      graine: seed,
      taille: n,
      items: buildSampleItems(n, seed),
      statut: "en_cours",
      creePar: currentPerson(),
      dateCreation: DATA.today,
    };
    if (await saveEchantillon(e)) {
      setActifId(e.id);
      toast(`${e.ref} créé — checklist en cours.`);
    }
  };

  const toggle = async (idx: number) => {
    if (!actif || actif.statut === "signe") return;
    const next = { ...actif, items: actif.items.map((it, i) => i === idx ? {
      ...it, coche: !it.coche, verifiePar: currentPerson(), verifieLe: DATA.today,
    } : it) };
    await saveEchantillon(next);
  };

  return (
    <>
      <div className="panel">
        <div className="panel-head"><h3>Échantillonnage mensuel</h3><span className="count">Campagnes signées</span></div>
        <div className="rowsub" style={{ marginBottom: 12 }}>
          Campagne persistée : tirage, checklist cochée, signature CI (audit trail dans le journal des validations).
        </div>
        <div className="row wrap" style={{ gap: 10, marginBottom: 14 }}>
          <div>
            <div className="field-label">Période / graine</div>
            <input className="field-input" style={{ maxWidth: 140 }} value={seed} onChange={(e) => setSeed(e.target.value)} />
          </div>
          <div>
            <div className="field-label">Taille AP</div>
            <input className="field-input" style={{ maxWidth: 80 }} value={taille} onChange={(e) => setTaille(e.target.value)} />
          </div>
          <button type="button" className="btn gold" style={{ alignSelf: "flex-end" }} onClick={() => void creer()}>Nouvelle campagne</button>
        </div>
        <div className="field-label">Campagnes</div>
        <select className="field-input" style={{ maxWidth: 360, marginBottom: 12 }} value={actifId || ""} onChange={(e) => setActifId(e.target.value || null)}>
          <option value="">—</option>
          {camps.map((c) => <option key={c.id} value={c.id}>{c.ref} · {c.statut} · {c.periode}</option>)}
        </select>
      </div>
      {actif ? (
        <div className="panel">
          <div className="panel-head">
            <h3>{actif.ref}</h3>
            <span className="count">{actif.statut}{actif.signePar ? ` · signé par ${actif.signePar} le ${actif.signeLe}` : ""}</span>
          </div>
          <TableWrap>
            <table>
              <thead><tr><th>□</th><th>Catégorie</th><th>Réf.</th><th>Détail</th><th>Montant / écart</th><th>Vérifié</th></tr></thead>
              <tbody>
                {actif.items.map((it, idx) => (
                  <tr key={idx}>
                    <td><input type="checkbox" checked={!!it.coche} disabled={actif.statut === "signe"} onChange={() => void toggle(idx)} /></td>
                    <td>{it.cat}</td>
                    <td className="ref">{it.ref.startsWith("AP") || it.ref.includes("-") ? <button type="button" className="btn ghost sm" onClick={() => openDossier360(it.ref)}>{it.ref}</button> : it.ref}</td>
                    <td>{it.detail}</td>
                    <td className="amount">{typeof it.montant === "number" ? fmtGNF(it.montant) : it.montant}</td>
                    <td className="rowsub">{it.verifiePar ? `${it.verifiePar} · ${it.verifieLe}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          {actif.statut !== "signe" ? (
            <button type="button" className="btn gold" style={{ marginTop: 12 }} onClick={() => {
              const c = prompt("Commentaire de signature (optionnel)") || "";
              void signerEchantillon(actif.id, c);
            }}>Signer la campagne</button>
          ) : null}
          <button type="button" className="btn ghost" style={{ marginTop: 12, marginLeft: 8 }} onClick={() => {
            exportToExcel(actif.ref, ["Catégorie", "Réf", "Détail", "Montant", "Coché", "Vérifié par", "Le"],
              actif.items.map((it) => [it.cat, it.ref, it.detail, it.montant, it.coche ? "oui" : "non", it.verifiePar || "", it.verifieLe || ""]));
          }}>Export Excel</button>
        </div>
      ) : null}
    </>
  );
}

export function ViewControle_sod() {
  const data = useData();
  const [draft, setDraft] = useState(() => ({ ...getCiControl().sod }));
  useEffect(() => { setDraft({ ...getCiControl().sod }); }, [data]);
  return (
    <div className="panel">
      <div className="panel-head"><h3>Ségrégation des fonctions</h3></div>
      <div className="rowsub" style={{ marginBottom: 12 }}>Règles appliquées avant tout visa CI (AP, décaissements, RH, etc.).</div>
      <label className="row" style={{ gap: 8, marginBottom: 8 }}>
        <input type="checkbox" checked={draft.bloquerMemeProfil} onChange={(e) => setDraft({ ...draft, bloquerMemeProfil: e.target.checked })} />
        Bloquer si même profil créateur
      </label>
      <label className="row" style={{ gap: 8, marginBottom: 8 }}>
        <input type="checkbox" checked={draft.bloquerMemeNom} onChange={(e) => setDraft({ ...draft, bloquerMemeNom: e.target.checked })} />
        Bloquer si même identité (nom affiché)
      </label>
      <label className="row" style={{ gap: 8, marginBottom: 12 }}>
        <input type="checkbox" checked={draft.bloquerSiRoleCreateurControle} onChange={(e) => setDraft({ ...draft, bloquerSiRoleCreateurControle: e.target.checked })} />
        Renforcer le blocage pour le rôle Contrôle Interne
      </label>
      <button
        type="button"
        className="btn gold"
        onClick={() => {
          const control = getCiControl();
          const previous = { ...control.sod };
          getCiControl().sod = { ...draft };
          commit();
          void persistCiControl().then((ok) => {
            if (ok) toast("Règles SoD enregistrées.");
            else {
              control.sod = previous;
              commit();
            }
          });
        }}
      >
        Enregistrer les règles
      </button>
    </div>
  );
}
