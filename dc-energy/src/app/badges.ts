/* Sidebar counters (original badgeCountFor … badge10CountFor), DC Energy only. */
import { DATA, scoped } from "@/store/data";
import { countBy } from "@/lib/format";
import { stageLabel, statutCommandeLabel, statutLabel } from "@/lib/statuts";
import type { BadgeKey } from "@/store/roles";

export type AppAlert = { id: string; title: string; detail: string; view: string };

function intlAViser(): { id: string; ref: string; detail: string; view: string }[] {
  const s: any = (DATA as any).achatsIntl || {};
  return [
    ...(s.fournisseurs || []).filter((f: any) => f.statut === "attente_controle")
      .map((f: any) => ({ id: f.id, ref: f.nom, detail: f.changementBancaire ? "Changement bancaire à confirmer" : "Fournisseur international à viser", view: "intl_fournisseurs" })),
    ...(s.recherches || []).filter((r: any) => r.statut === "attente_controle")
      .map((r: any) => ({ id: r.id, ref: r.ref, detail: "Recherche de prix à viser", view: "intl_prix" })),
  ];
}

function badge(dir: string): number {
  const demandes = scoped(DATA.demandes), paiements = scoped(DATA.paiements);
  const opportunites = scoped(DATA.opportunites);
  if (dir === "dg") return countBy(demandes, "attente_dg") + countBy(paiements, "attente_dg");
  if (dir === "achats") return countBy(demandes, "attente_achats") + demandes.filter((d: any) => d.statut === "consultation_fournisseurs").length;
  if (dir === "comptable") return countBy(paiements, "attente_comptable") + countBy(paiements, "autorisee");
  if (dir === "controle") {
    const intl = demandes.filter((d: any) => d.typeAchat === "international" && (d.statut === "attente_validation_fournisseur" || d.statut === "attente_controle_interne")).length;
    return countBy(paiements, "attente_controle_interne") + intl + intlAViser().length;
  }
  if (dir === "commercial") return opportunites.filter((o: any) => o.etape !== "gagne" && o.etape !== "perdu").length;
  if (dir === "operations") return scoped(DATA.commandesClients).filter((c: any) => c.statut === "attente_operations").length;
  return 0;
}
function badge2(dir: string): number {
  if (dir === "comptable") return scoped(DATA.creances).filter((c: any) => c.retard > 0).length;
  if (dir === "controle") return scoped(DATA.paiements).filter((p: any) => p.ecart && (p.statut === "attente_controle_interne" || p.statut === "attente_comptable")).length;
  if (dir === "dg") return scoped(DATA.commandesClients).filter((c: any) => c.statut === "attente_dg_final").length;
  return 0;
}
function badge3(dir: string): number {
  const cc = scoped(DATA.commandesClients);
  if (dir === "commercial") return cc.filter((c: any) => c.statut === "attente_commercial").length;
  if (dir === "comptable") return cc.filter((c: any) => c.statut === "attente_comptable_seuil").length;
  return 0;
}

const COUNTERS: Record<BadgeKey, (dir: string) => number> = {
  badge,
  badge2,
  badge3,
  badge4: (dir) => (dir === "comptable" ? scoped(DATA.demandes).filter((d: any) => d.statut === "attente_comptable_pm").length : 0),
  badge5: (dir) => (dir === "controle" ? scoped(DATA.commandesClients).filter((c: any) => c.statut === "attente_controle_seuil").length : 0),
  badge6: (dir) => (dir === "controle" ? scoped(DATA.demandes).filter((d: any) => d.statut === "attente_validation_fournisseur").length : 0),
  badge7: (dir) => (dir === "dg" ? scoped(DATA.demandes).filter((d: any) => d.statut === "attente_validation_dg_fournisseur").length : 0),
  badge8: (dir) => (dir === "controle" ? scoped(DATA.commandesClients).filter((c: any) => c.statut === "attente_controle_bc").length : 0),
  badge10: (dir) =>
    dir === "achats"
      ? scoped(DATA.paiements).filter((p: any) => p.statut === "attente_achats_justificatif").length +
        scoped(DATA.decaissements).filter((d: any) => d.statut === "attente_achats_justificatif").length
      : 0,
};

export function badgeCount(key: BadgeKey | undefined, direction: string): number {
  if (!key) return 0;
  try { return COUNTERS[key](direction) || 0; } catch { return 0; }
}

function alert(items: AppAlert[], id: string, title: string, detail: string, view: string) {
  items.push({ id, title: title || "Activité", detail, view });
}

/** Files awaiting the current direction. The bell list and its count use this. */
export function listAlerts(direction: string): AppAlert[] {
  const items: AppAlert[] = [];
  const demandes = scoped<any>(DATA.demandes);
  const paiements = scoped<any>(DATA.paiements);
  const commandes = scoped<any>(DATA.commandesClients);

  if (direction === "rh") {
    for (const c of DATA.conges || []) {
      if (c.statut === "attente_dg" || c.statut === "attente_controle_interne") {
        alert(items, `conge-${c.id}`, c.employeNom || c.ref, `Congé · ${statutLabel(c.statut)}`, "rh_conges");
      }
    }
    for (const e of DATA.employes || []) {
      if (e.statutValidationDG === "attente_dg" || e.statutValidationDG === "attente_controle_interne") {
        alert(items, `emp-${e.id}`, e.nom || e.ref, "Dossier employé à valider", "rh_dossiers");
      }
    }
    return items;
  }
  if (direction === "secretariat_general") {
    for (const d of DATA.demandesImpression || []) {
      if (d.statut === "en_attente") alert(items, `imp-${d.id}`, d.ref || "Impression", `${d.typeDocument || "Document"} · ${d.demandeur || "demande en attente"}`, "sg_impressions");
    }
    return items;
  }
  if (direction === "transitaire") {
    for (const c of commandes) {
      for (const [index, ct] of (c.citernes || []).entries()) {
        if (ct?.quantite && ct.statut !== "chargee" && ct.statut !== "livree" && (c.statut === "en_cours" || c.statut === "attente_operations")) {
          alert(items, `cit-${c.id}-${index}`, c.ref || "Commande", "Citerne à charger", "bons_a_charger");
        }
      }
    }
    return items;
  }
  if (direction === "dg") {
    for (const d of demandes) if (d.statut === "attente_dg") alert(items, `da-${d.id}`, d.ref, statutLabel(d.statut), "attente");
    for (const p of paiements) if (p.statut === "attente_dg") alert(items, `ap-${p.id}`, p.ref, `Paiement · ${statutLabel(p.statut)}`, "attente");
    return items;
  }
  if (direction === "achats") {
    for (const d of demandes) {
      if (d.statut === "attente_achats" || d.statut === "consultation_fournisseurs") alert(items, `da-${d.id}`, d.ref, statutLabel(d.statut), "attente");
    }
    return items;
  }
  if (direction === "comptable") {
    for (const p of paiements) {
      if (p.statut === "attente_comptable" || p.statut === "autorisee") alert(items, `ap-${p.id}`, p.ref, `Paiement · ${statutLabel(p.statut)}`, "attente");
    }
    return items;
  }
  if (direction === "controle") {
    for (const p of paiements) if (p.statut === "attente_controle_interne") alert(items, `ap-${p.id}`, p.ref, `Paiement · ${statutLabel(p.statut)}`, "dashboard");
    for (const d of demandes) {
      if (d.typeAchat === "international" && (d.statut === "attente_validation_fournisseur" || d.statut === "attente_controle_interne")) {
        alert(items, `intl-${d.id}`, d.ref, "Achat international à viser", "fournisseur_achat_a_valider");
      }
    }
    for (const x of intlAViser()) alert(items, `ci-${x.id}`, x.ref, x.detail, x.view);
    return items;
  }
  if (direction === "commercial") {
    for (const o of scoped<any>(DATA.opportunites)) {
      if (o.etape !== "gagne" && o.etape !== "perdu") alert(items, `op-${o.id}`, o.client || o.ref, stageLabel(o.etape), "attente");
    }
    return items;
  }
  if (direction === "operations") {
    for (const c of commandes) if (c.statut === "attente_operations") alert(items, `cc-${c.id}`, c.ref, statutCommandeLabel(c.statut), "attente");
  }
  return items;
}

/** Number of files awaiting the current direction (bell icon and device alerts). */
export function alertCount(direction: string): number {
  return listAlerts(direction).length;
}
