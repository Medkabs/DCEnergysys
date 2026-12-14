/*
 * Global search — indexes every major DATA collection + menu destinations.
 * Role-scoped: Secrétariat Général skips commercial / achats / paiements.
 */
import { scoped } from "@/store/data";
import type { MenuGroup } from "@/store/roles";

export type SearchHit = {
  type: string;
  typeLabel: string;
  title: string;
  subtitle?: string;
  statut?: string;
  id: string;
  ref?: string;
  targets: string[];
};

const TARGETS: Record<string, string[]> = {
  vue: [],
  commande: ["commandes_vue_ensemble", "commandes_a_valider", "commandes_clients", "encours", "suivi_bl", "commandes_clients_seuil", "bc_a_viser", "bl"],
  demande: ["da_confirmer", "da_view", "attente", "historique", "locaux", "internationaux", "expression_besoin"],
  paiement: ["ap_autoriser", "ap_view", "attente", "factures_fourn", "executes", "paiements_justificatif"],
  gapd: ["gapd", "gapd_signature", "controle_gapd"],
  client: ["profils_clients", "clients", "prospects", "commandes_clients", "recouvrement"],
  opportunite: ["prospects", "devis", "attente", "campagnes"],
  creance: ["recouvrement", "factures_clients"],
  contrat: ["contrats", "contrats_signature", "contrats_a_valider", "contrats_fournisseurs", "pm_contrats"],
  fournisseur: ["fournisseurs", "fournisseurs_a_enregistrer", "fournisseurs_a_valider", "evaluation_fournisseurs"],
  transporteur: ["evaluation_fournisseurs", "factures_transport"],
  intention: ["intentions_commande", "intentions_a_valider", "gestion_stock"],
  stock: ["gestion_stock", "audit_fraude_carburant", "stock_temps_reel", "transit_vue_dg"],
  chargement: ["transit_vue_dg", "bons_a_charger", "bons_charges"],
  transit: ["transit_vue_dg", "bons_a_charger", "bons_charges"],
  bl: ["transit_vue_dg", "bons_a_charger", "bons_charges", "suivi_bl", "bl"],
  marche: ["pm_marches", "pm_nouveau_marche", "eb_projets_marches", "pm_vue_dg"],
  projet: ["pm_projets", "pm_nouveau_projet", "pm_vue_dg"],
  ao: ["pm_procedure_ao", "pm_dossiers_ao", "pm_documents_admin", "pm_rentabilite"],
  decaissement: ["decaissement", "decaissement_a_valider", "decaissement_a_confirmer", "decaissement_a_executer", "decaissement_a_verifier", "decaissements_supprimes"],
  cheque: ["cheques_fournisseurs", "cheques_clients", "controle_cheques_virements"],
  virement: ["ordres_virement", "controle_cheques_virements"],
  banque: ["rapprochement_bancaire", "rapprochements_a_valider", "tresorerie"],
  sage: ["rapprochement_bancaire"],
  excel: ["rapprochement_bancaire", "export"],
  rapprochement: ["rapprochement_bancaire", "rapprochements_a_valider"],
  facture_transport: ["factures_transport"],
  facture_sonap: ["facture_sonap", "structure_prix"],
  douane: ["decade_douane"],
  charge: ["tresorerie", "reporting_financier"],
  employe: ["rh_dossiers", "employes_a_valider", "rh_nouveau_dossier"],
  contrat_travail: ["rh_contrats", "contrats_travail_a_valider"],
  conge: ["rh_conges", "rh_nouveau_conge"],
  pointage: ["rh_pointage"],
  performance: ["rh_performance"],
  paie: ["rh_paie", "rh_parametres"],
  archive: ["sg_archives", "sg_classeur", "sg_nouvelle_archive"],
  courrier: ["sg_courrier", "sg_nouveau_courrier"],
  pv: ["sg_pv", "sg_nouveau_pv"],
  impression: ["demande_impression", "sg_impressions", "sg_historique_impressions"],
  note: ["sg_notes", "sg_nouvelle_note"],
  anomalie: ["anomalies", "nouvelle_anomalie", "conformite"],
  risque: ["cartographie_risques"],
  message: ["dashboard"],
  audit: ["audit_export"],
  compte: ["administration"],
};

function hay(...parts: unknown[]): string {
  return parts
    .flatMap((p) => {
      if (p == null || p === "") return [];
      if (typeof p === "object") {
        try {
          return [JSON.stringify(p)];
        } catch {
          return [];
        }
      }
      return [String(p)];
    })
    .join(" ")
    .toLowerCase();
}

function idOf(item: any, fallback = ""): string {
  return String(item?.id || item?.ref || item?.email || fallback);
}

function push(
  out: SearchHit[],
  opts: {
    type: string;
    typeLabel: string;
    title: string;
    subtitle?: string;
    statut?: string;
    item: any;
    text: string;
    query: string;
    targets?: string[];
  },
) {
  if (!opts.text.includes(opts.query)) return;
  out.push({
    type: opts.type,
    typeLabel: opts.typeLabel,
    title: opts.title,
    subtitle: opts.subtitle,
    statut: opts.statut != null && opts.statut !== "" ? String(opts.statut) : undefined,
    id: idOf(opts.item, opts.title),
    ref: opts.item?.ref || opts.item?.id,
    targets: opts.targets || TARGETS[opts.type] || [],
  });
}

/** Build ranked hits for the current query across the whole DATA store + menu. */
export function runGlobalSearch(
  data: any,
  queryRaw: string,
  opts: { menu?: MenuGroup[]; direction?: string | null; limit?: number } = {},
): SearchHit[] {
  const query = queryRaw.trim().toLowerCase();
  if (query.length < 2) return [];

  const out: SearchHit[] = [];
  const sg = opts.direction === "secretariat_general";
  const limit = opts.limit ?? 40;

  // Menu / screens first — fast navigation
  (opts.menu || []).forEach((g) => {
    g.items.forEach((it) => {
      const text = hay(it.label, g.group, it.id);
      if (!text.includes(query)) return;
      out.push({
        type: "vue",
        typeLabel: "Écran",
        title: it.label,
        subtitle: g.group,
        id: it.id,
        ref: it.id,
        targets: [it.id],
      });
    });
  });

  if (!sg) {
    scoped(data.commandesClients).forEach((c: any) => {
      const bl = (c.citernes || []).map((ct: any) => ct.numeroBLReel || ct.numeroBL || "").join(" ");
      push(out, {
        type: "commande",
        typeLabel: "Commande",
        title: `${c.ref} — ${c.client || "—"}`,
        subtitle: [c.objet, c.produit, c.filiale].filter(Boolean).join(" · "),
        statut: c.statut,
        item: c,
        text: hay(c.ref, c.client, c.objet, c.produit, c.filiale, c.statut, c.regime, bl, c.quantite, c.montant, c.creePar),
        query,
      });
    });

    scoped(data.demandes).forEach((d: any) => {
      push(out, {
        type: "demande",
        typeLabel: "Demande d'achat",
        title: `${d.ref} — ${d.titre || d.objet || "—"}`,
        subtitle: [d.service, d.categorie, d.filiale].filter(Boolean).join(" · "),
        statut: d.statut,
        item: d,
        text: hay(d.ref, d.titre, d.objet, d.service, d.categorie, d.filiale, d.statut, d.fournisseur, d.montant, d.demandeur),
        query,
      });
    });

    scoped(data.paiements).forEach((p: any) => {
      push(out, {
        type: "paiement",
        typeLabel: "Paiement",
        title: `${p.ref} — ${p.fournisseur || "—"}`,
        subtitle: [p.dossierRef && `Dossier ${p.dossierRef}`, p.filiale].filter(Boolean).join(" · "),
        statut: p.statut,
        item: p,
        text: hay(p.ref, p.fournisseur, p.dossierRef, p.filiale, p.statut, p.montant, p.modePaiement, p.motif),
        query,
      });
    });

    Object.entries(data.clients || {}).forEach(([name, c]: [string, any]) => {
      push(out, {
        type: "client",
        typeLabel: "Client",
        title: c?.nom || name,
        subtitle: [c?.secteur, c?.ville, c?.email, c?.telephone].filter(Boolean).join(" · "),
        statut: c?.statut,
        item: { ...c, id: name, nom: c?.nom || name },
        text: hay(name, c?.nom, c?.secteur, c?.ville, c?.email, c?.telephone, c?.adresse, c?.nif, c?.rccm, c?.contact),
        query,
      });
    });

    scoped(data.opportunites).forEach((o: any) => {
      push(out, {
        type: "opportunite",
        typeLabel: "Opportunité",
        title: `${o.ref || o.id} — ${o.client || o.titre || "—"}`,
        subtitle: [o.etape, o.filiale].filter(Boolean).join(" · "),
        statut: o.etape || o.statut,
        item: o,
        text: hay(o.ref, o.client, o.titre, o.etape, o.statut, o.montant, o.filiale, o.source),
        query,
      });
    });

    scoped(data.creances).forEach((c: any) => {
      push(out, {
        type: "creance",
        typeLabel: "Créance",
        title: `${c.ref || c.factureRef || c.id} — ${c.client || "—"}`,
        subtitle: c.retard ? `Retard ${c.retard} j` : c.echeance,
        statut: c.statut,
        item: c,
        text: hay(c.ref, c.factureRef, c.client, c.statut, c.montant, c.echeance, c.retard),
        query,
      });
    });

    scoped(data.contrats).forEach((c: any) => {
      push(out, {
        type: "contrat",
        typeLabel: "Contrat",
        title: `${c.ref || c.id} — ${c.client || c.fournisseur || c.titre || "—"}`,
        subtitle: [c.type, c.filiale].filter(Boolean).join(" · "),
        statut: c.statut,
        item: c,
        text: hay(c.ref, c.client, c.fournisseur, c.titre, c.type, c.statut, c.filiale, c.montant),
        query,
      });
    });

    [...scoped(data.fournisseurs), ...scoped(data.fournisseursAutres)].forEach((f: any) => {
      push(out, {
        type: "fournisseur",
        typeLabel: "Fournisseur",
        title: f.nom || f.raisonSociale || f.ref || f.id,
        subtitle: [f.type, f.domaine, f.email, f.telephone].filter(Boolean).join(" · "),
        statut: f.statut,
        item: f,
        text: hay(f.nom, f.raisonSociale, f.ref, f.type, f.domaine, f.email, f.telephone, f.nif, f.rccm, f.statut, f.ville),
        query,
      });
    });

    scoped(data.fournisseursTransport).forEach((t: any) => {
      push(out, {
        type: "transporteur",
        typeLabel: "Transporteur",
        title: t.nom || t.ref || t.id,
        subtitle: [t.type, t.telephone].filter(Boolean).join(" · "),
        statut: t.statut,
        item: t,
        text: hay(t.nom, t.ref, t.type, t.telephone, t.statut, t.quitusFiscal),
        query,
      });
    });

    scoped(data.intentionsCommande).forEach((i: any) => {
      push(out, {
        type: "intention",
        typeLabel: "Intention SONAP",
        title: `${i.ref || i.id} — ${i.produit || "—"}`,
        subtitle: [i.quantite && `${i.quantite} L`, i.filiale].filter(Boolean).join(" · "),
        statut: i.statut,
        item: i,
        text: hay(i.ref, i.produit, i.statut, i.quantite, i.filiale, i.motif),
        query,
      });
    });

    scoped(data.mouvementsStock).forEach((m: any) => {
      push(out, {
        type: "stock",
        typeLabel: "Mvt stock",
        title: `${m.ref || m.id} — ${m.produit || m.type || "—"}`,
        subtitle: [m.type, m.quantite && `${m.quantite} L`].filter(Boolean).join(" · "),
        statut: m.statut || m.type,
        item: m,
        text: hay(m.ref, m.produit, m.type, m.quantite, m.motif, m.auteur, m.commandeRef),
        query,
      });
    });

    scoped(data.rapprochementsStock).forEach((r: any) => {
      push(out, {
        type: "stock",
        typeLabel: "Rapprochement stock",
        title: r.ref || r.id,
        subtitle: r.periode || r.date,
        statut: r.statut,
        item: r,
        text: hay(r.ref, r.periode, r.date, r.statut, r.ecart, r.observation),
        query,
      });
    });

    scoped(data.marches).forEach((m: any) => {
      push(out, {
        type: "marche",
        typeLabel: "Marché",
        title: `${m.ref || m.id} — ${m.intitule || m.titre || m.client || "—"}`,
        subtitle: [m.client, m.filiale].filter(Boolean).join(" · "),
        statut: m.statut,
        item: m,
        text: hay(m.ref, m.intitule, m.titre, m.client, m.statut, m.filiale, m.montant, m.observation),
        query,
      });
    });

    scoped(data.projetsExtension).forEach((p: any) => {
      push(out, {
        type: "projet",
        typeLabel: "Projet",
        title: `${p.ref || p.id} — ${p.intitule || p.titre || "—"}`,
        subtitle: p.statut,
        statut: p.statut,
        item: p,
        text: hay(p.ref, p.intitule, p.titre, p.description, p.statut, p.budget),
        query,
      });
    });

    [...scoped(data.proceduresAO), ...scoped(data.dossiersAO)].forEach((a: any) => {
      push(out, {
        type: "ao",
        typeLabel: "Appel d'offres",
        title: `${a.ref || a.id} — ${a.intitule || a.titre || "—"}`,
        subtitle: a.statut,
        statut: a.statut,
        item: a,
        text: hay(a.ref, a.intitule, a.titre, a.statut, a.marcheRef),
        query,
      });
    });

    scoped(data.documentsAdministratifs).forEach((d: any) => {
      push(out, {
        type: "ao",
        typeLabel: "Document admin",
        title: d.titre || d.nom || d.ref || d.id,
        subtitle: d.type,
        statut: d.statut,
        item: d,
        text: hay(d.titre, d.nom, d.ref, d.type, d.statut),
        query,
      });
    });

    [...scoped(data.decaissements), ...scoped(data.decaissementsSupprimes)].forEach((d: any) => {
      push(out, {
        type: "decaissement",
        typeLabel: "Décaissement",
        title: `${d.ref || d.id} — ${d.beneficiaire || d.motif || "—"}`,
        subtitle: [d.categorie, d.filiale].filter(Boolean).join(" · "),
        statut: d.statut,
        item: d,
        text: hay(d.ref, d.beneficiaire, d.motif, d.categorie, d.statut, d.montant, d.filiale),
        query,
      });
    });

    [...scoped(data.chequesFournisseurs), ...scoped(data.chequesClients)].forEach((c: any) => {
      push(out, {
        type: "cheque",
        typeLabel: "Chèque",
        title: `${c.numero || c.ref || c.id} — ${c.beneficiaire || c.emetteur || c.client || c.fournisseur || "—"}`,
        subtitle: c.banque,
        statut: c.statut,
        item: c,
        text: hay(c.numero, c.ref, c.beneficiaire, c.emetteur, c.client, c.fournisseur, c.banque, c.statut, c.montant),
        query,
      });
    });

    scoped(data.ordresVirement).forEach((v: any) => {
      push(out, {
        type: "virement",
        typeLabel: "Virement",
        title: `${v.ref || v.id} — ${v.beneficiaire || "—"}`,
        subtitle: v.banque,
        statut: v.statut,
        item: v,
        text: hay(v.ref, v.beneficiaire, v.banque, v.statut, v.montant, v.motif),
        query,
      });
    });

    scoped(data.rapprochementsBancaires).forEach((r: any) => {
      push(out, {
        type: "banque",
        typeLabel: "Rapprochement bancaire",
        title: r.ref || r.id || r.periode || "Rapprochement",
        subtitle: r.compte || r.banque,
        statut: r.statut,
        item: r,
        text: hay(r.ref, r.periode, r.compte, r.banque, r.statut),
        query,
      });
    });

    scoped(data.facturesTransport).forEach((f: any) => {
      push(out, {
        type: "facture_transport",
        typeLabel: "Facture transport",
        title: `${f.ref || f.id} — ${f.transporteur || "—"}`,
        subtitle: f.trajet || f.periode,
        statut: f.statut,
        item: f,
        text: hay(f.ref, f.transporteur, f.trajet, f.periode, f.statut, f.montant),
        query,
      });
    });

    scoped(data.facturesSonap).forEach((f: any) => {
      push(out, {
        type: "facture_sonap",
        typeLabel: "Facture SONAP",
        title: `${f.ref || f.id} — ${f.produit || "—"}`,
        subtitle: f.periode || f.mois,
        statut: f.statut,
        item: f,
        text: hay(f.ref, f.produit, f.periode, f.mois, f.statut, f.montant),
        query,
      });
    });

    scoped(data.decadesDouanes).forEach((d: any) => {
      push(out, {
        type: "douane",
        typeLabel: "Décade douane",
        title: d.ref || d.id || d.periode || "Décade",
        subtitle: d.periode,
        statut: d.statut,
        item: d,
        text: hay(d.ref, d.periode, d.statut, d.montant, d.regime),
        query,
      });
    });

    scoped(data.chargesFinancieres).forEach((c: any) => {
      push(out, {
        type: "charge",
        typeLabel: "Charge",
        title: c.libelle || c.ref || c.id,
        subtitle: c.categorie,
        statut: c.statut,
        item: c,
        text: hay(c.libelle, c.ref, c.categorie, c.montant, c.statut),
        query,
      });
    });
  }

  // GAPD — visible broadly (DG / finance / contrôle)
  (data.gapd || []).forEach((g: any) => {
    push(out, {
      type: "gapd",
      typeLabel: "GAPD",
      title: g.ref || g.id,
      subtitle: [g.produit, g.client].filter(Boolean).join(" · ") || "Dossier GAPD",
      statut: g.lettreStatut || g.statut,
      item: g,
      text: hay(g.ref, g.produit, g.client, g.lettreStatut, g.statut, g.montant),
      query,
    });
  });

  // RH
  scoped(data.employes).forEach((e: any) => {
    push(out, {
      type: "employe",
      typeLabel: "Employé",
      title: e.nomComplet || [e.prenom, e.nom].filter(Boolean).join(" ") || e.matricule || e.ref || e.id,
      subtitle: [e.poste, e.direction, e.departement].filter(Boolean).join(" · "),
      statut: e.statut,
      item: e,
      text: hay(e.nomComplet, e.prenom, e.nom, e.matricule, e.ref, e.poste, e.direction, e.departement, e.email, e.telephone, e.statut),
      query,
    });
  });
  scoped(data.contratsTravail).forEach((c: any) => {
    push(out, {
      type: "contrat_travail",
      typeLabel: "Contrat de travail",
      title: `${c.ref || c.id} — ${c.employe || c.nom || "—"}`,
      subtitle: c.type,
      statut: c.statut,
      item: c,
      text: hay(c.ref, c.employe, c.nom, c.type, c.statut),
      query,
    });
  });
  scoped(data.conges).forEach((c: any) => {
    push(out, {
      type: "conge",
      typeLabel: "Congé",
      title: `${c.ref || c.id} — ${c.employe || "—"}`,
      subtitle: c.type,
      statut: c.statut,
      item: c,
      text: hay(c.ref, c.employe, c.type, c.statut, c.debut, c.fin),
      query,
    });
  });
  scoped(data.pointages).forEach((p: any) => {
    push(out, {
      type: "pointage",
      typeLabel: "Pointage",
      title: `${p.employe || p.ref || p.id} — ${p.date || ""}`,
      statut: p.statut,
      item: p,
      text: hay(p.employe, p.ref, p.date, p.statut),
      query,
    });
  });
  scoped(data.performances).forEach((p: any) => {
    push(out, {
      type: "performance",
      typeLabel: "Performance",
      title: `${p.employe || p.ref || p.id}`,
      subtitle: p.periode,
      statut: p.statut,
      item: p,
      text: hay(p.employe, p.ref, p.periode, p.note, p.statut),
      query,
    });
  });
  scoped(data.bulletinsPaie).forEach((b: any) => {
    push(out, {
      type: "paie",
      typeLabel: "Bulletin de paie",
      title: `${b.ref || b.id} — ${b.employe || "—"}`,
      subtitle: b.periode || b.mois,
      statut: b.statut,
      item: b,
      text: hay(b.ref, b.employe, b.periode, b.mois, b.statut, b.salaireNet),
      query,
    });
  });

  // SG
  scoped(data.archives).forEach((a: any) => {
    push(out, {
      type: "archive",
      typeLabel: "Archive",
      title: a.titre || a.ref || a.id,
      subtitle: a.classeur || a.categorie,
      statut: a.statut,
      item: a,
      text: hay(a.titre, a.ref, a.classeur, a.categorie, a.motsCles, a.description),
      query,
    });
  });
  scoped(data.courrier).forEach((c: any) => {
    push(out, {
      type: "courrier",
      typeLabel: "Courrier",
      title: c.objet || c.ref || c.id,
      subtitle: [c.expediteur, c.destinataire].filter(Boolean).join(" → "),
      statut: c.statut || c.sens,
      item: c,
      text: hay(c.objet, c.ref, c.expediteur, c.destinataire, c.sens, c.statut),
      query,
    });
  });
  scoped(data.procesVerbaux).forEach((p: any) => {
    push(out, {
      type: "pv",
      typeLabel: "Procès-verbal",
      title: p.titre || p.ref || p.id,
      subtitle: p.date,
      statut: p.statut,
      item: p,
      text: hay(p.titre, p.ref, p.date, p.participants, p.contenu),
      query,
    });
  });
  scoped(data.demandesImpression).forEach((d: any) => {
    push(out, {
      type: "impression",
      typeLabel: "Impression",
      title: d.titre || d.ref || d.id,
      subtitle: d.demandeur,
      statut: d.statut,
      item: d,
      text: hay(d.titre, d.ref, d.demandeur, d.statut, d.type),
      query,
    });
  });
  scoped(data.notesService).forEach((n: any) => {
    push(out, {
      type: "note",
      typeLabel: "Note de service",
      title: n.titre || n.ref || n.id,
      subtitle: n.auteur,
      statut: n.statut,
      item: n,
      text: hay(n.titre, n.ref, n.auteur, n.contenu, n.statut),
      query,
    });
  });

  // Contrôle
  scoped(data.anomalies).forEach((a: any) => {
    push(out, {
      type: "anomalie",
      typeLabel: "Anomalie",
      title: a.titre || a.ref || a.id,
      subtitle: a.gravite,
      statut: a.statut,
      item: a,
      text: hay(a.titre, a.ref, a.description, a.gravite, a.statut, a.dossierRef),
      query,
    });
  });
  scoped(data.risques).forEach((r: any) => {
    push(out, {
      type: "risque",
      typeLabel: "Risque",
      title: r.titre || r.ref || r.id,
      subtitle: r.niveau,
      statut: r.statut,
      item: r,
      text: hay(r.titre, r.ref, r.description, r.niveau, r.statut),
      query,
    });
  });

  // Messagerie + audit + comptes
  (data.messages || []).forEach((m: any) => {
    push(out, {
      type: "message",
      typeLabel: "Message",
      title: (m.contenu || "").slice(0, 80) || m.id,
      subtitle: [m.auteur, m.channel].filter(Boolean).join(" · "),
      item: m,
      text: hay(m.contenu, m.auteur, m.channel, m.roleLabel),
      query,
    });
  });
  (data.auditLog || []).slice(-500).forEach((a: any) => {
    push(out, {
      type: "audit",
      typeLabel: "Audit",
      title: a.action || a.evenement || a.id,
      subtitle: [a.acteur, a.cible, a.date || a.createdAt].filter(Boolean).join(" · "),
      item: a,
      text: hay(a.action, a.evenement, a.acteur, a.cible, a.details, a.ref),
      query,
    });
  });
  (data.profilesComptes || []).forEach((p: any) => {
    push(out, {
      type: "compte",
      typeLabel: "Compte",
      title: p.full_name || p.email || p.id,
      subtitle: [p.role, p.email].filter(Boolean).join(" · "),
      statut: p.actif === false ? "inactif" : "actif",
      item: p,
      text: hay(p.full_name, p.email, p.role, p.scope),
      query,
    });
  });

  // Prefer exact ref / title matches, then menu, then the rest
  const scored = out.map((h, i) => {
    const t = h.title.toLowerCase();
    const r = String(h.ref || "").toLowerCase();
    let score = 0;
    if (r === query || t === query) score += 100;
    else if (r.startsWith(query) || t.startsWith(query)) score += 60;
    else if (r.includes(query) || t.includes(query)) score += 30;
    if (h.type === "vue") score += 15;
    return { h, score, i };
  });
  scored.sort((a, b) => b.score - a.score || a.i - b.i);

  const seen = new Set<string>();
  const unique: SearchHit[] = [];
  for (const { h } of scored) {
    const key = `${h.type}:${h.id}:${h.title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(h);
    if (unique.length >= limit) break;
  }
  return unique;
}

export function resolveSearchTarget(hit: SearchHit, menuIds: Set<string>): string | null {
  if (hit.type === "vue") return hit.targets[0] || hit.id;
  const direct = (hit.targets || []).find((v) => menuIds.has(v));
  if (direct) return direct;
  // DG / DGA : les écrans des directions sont préfixés « <direction>:<écran> ».
  const ids = [...menuIds];
  for (const v of hit.targets || []) {
    const hitId = ids.find((id) => id.endsWith(":" + v));
    if (hitId) return hitId;
  }
  return null;
}
