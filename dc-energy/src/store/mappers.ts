/* Database rows (snake_case) -> app state (camelCase). Ported 1:1 from the original tool. */
import { parseJsonArray, parseJsonObject } from "@/lib/format";

/** Generic snake_case -> camelCase conversion, for tables without a dedicated mapper. */
export function camelize(r: any): any {
  const out: any = {};
  for (const [k, v] of Object.entries(r || {})) {
    out[k.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase())] = v;
  }
  return out;
}

export function fromDbDemande(r: any) {
  return {
    id: r.id, ref: r.ref, titre: r.titre, service: r.service, filiale: r.filiale, categorie: r.categorie,
    montant: r.montant != null ? Number(r.montant) : null,
    montantDevise: r.montant_devise != null ? Number(r.montant_devise) : null,
    statut: r.statut, jours: r.jours, offreRetenue: parseJsonObject(r.offre_retenue), motifSelection: r.motif_selection,
    demandeur: r.demandeur || null, lignes: r.lignes || [], dateBesoin: r.date_besoin || null, urgence: r.urgence || null,
    typeAchat: r.type_achat || "local", pays: r.pays_fournisseur || null,
    incoterm: r.incoterm || null, devise: r.devise || null, tauxChange: r.taux_change || null, delaiDouaneEstime: r.delai_douane_estime || null, transitaire: r.transitaire || null,
    receptionStatut: r.reception_statut || null, receptionDate: r.reception_date || null, receptionCommentaire: r.reception_commentaire || null,
    receptionBlFichier: r.reception_bl_fichier || null,
    economieRealisee: r.economie_realisee != null ? Number(r.economie_realisee) : null, bcFichier: r.bc_fichier || null,
    dateCreation: r.date_creation || null, creePar: r.cree_par || null,
    createdByProfileId: r.created_by_profile_id || null,
    achatsValidePar: r.achats_valide_par || null, achatsValideLe: r.achats_valide_le || null,
    dgConfirmePar: r.dg_confirme_par || null, dgConfirmeLe: r.dg_confirme_le || null,
    bcEmisPar: r.bc_emis_par || null, bcEmisLe: r.bc_emis_le || null,
    fournisseurProposePar: r.fournisseur_propose_par || null, fournisseurProposeLe: r.fournisseur_propose_le || null,
    controleValideFournisseurPar: r.controle_valide_fournisseur_par || null, controleValideFournisseurLe: r.controle_valide_fournisseur_le || null,
    projetRef: r.projet_ref || null,
    piecesJointes: r.pieces_jointes ? parseJsonArray(r.pieces_jointes) : null,
    decisionAutorisee: !!r.decision_autorisee, decisionAutoriseePar: r.decision_autorisee_par || null, decisionAutoriseeProfil: r.decision_autorisee_profil || null, decisionAutoriseeLe: r.decision_autorisee_le || null,
    decisionConfirmeePar: r.decision_confirmee_par || null, decisionConfirmeeProfil: r.decision_confirmee_profil || null, decisionConfirmeeLe: r.decision_confirmee_le || null,
    cloturePar: r.cloture_par || null, clotureLe: r.cloture_le || null,
    modifieApresCoupPar: r.modifie_apres_coup_par || null, modifieApresCoupLe: r.modifie_apres_coup_le || null, modifieApresCoupDetail: r.modifie_apres_coup_detail || null,
  };
}
export function fromDbPaiement(r: any) {
  return {
    id: r.id, ref: r.ref, dossierRef: r.dossier_ref, fournisseur: r.fournisseur, filiale: r.filiale, categorie: r.categorie,
    montant: Number(r.montant), montantBC: r.montant_bc ? Number(r.montant_bc) : undefined, montantAutorise: r.montant_autorise != null ? Number(r.montant_autorise) : undefined, statut: r.statut, jours: r.jours, ecart: r.ecart, motif: r.motif, directive: r.directive || null,
    datePaiement: r.date_paiement || null, commentaireComptable: r.commentaire_comptable || null,
    piecesJointes: r.pieces_jointes ? parseJsonArray(r.pieces_jointes) : null,
    numeroFacture: r.numero_facture || null, dateEmission: r.date_emission || null, modalitePaiement: r.modalite_paiement || null,
    beneficiaireAdresse: r.beneficiaire_adresse || null, emisPar: r.emis_par || null, preuvePaiement: r.preuve_paiement || null,
    decisionAutorisee: !!r.decision_autorisee, decisionAutoriseePar: r.decision_autorisee_par || null, decisionAutoriseeParId: r.decision_autorisee_par_id || null, decisionAutoriseeProfil: r.decision_autorisee_profil || null, decisionAutoriseeLe: r.decision_autorisee_le || null,
    decisionConfirmeePar: r.decision_confirmee_par || null, decisionConfirmeeProfil: r.decision_confirmee_profil || null, decisionConfirmeeLe: r.decision_confirmee_le || null,
    decisionPartiel: !!r.decision_partiel, decisionPct: r.decision_pct != null ? Number(r.decision_pct) : null, decisionDirective: r.decision_directive || null,
  };
}
export function fromDbOpportunite(r: any) {
  return {
    id: r.id, ref: r.ref, client: r.client, secteur: r.secteur, filiale: r.filiale, etape: r.etape, montant: Number(r.montant),
    sansReponse: r.sans_reponse, relance: r.relance, transmis: r.transmis,
  };
}
export function fromDbCreance(r: any) {
  return {
    id: r.id, ref: r.ref, client: r.client, clientId: r.client_id || null, filiale: r.filiale, dateFacturation: r.date_facturation || null, echeance: r.echeance, montant: Number(r.montant), retard: r.retard, statut: r.statut,
    produit: r.produit || null, quantite: r.quantite != null ? Number(r.quantite) : null, prixUnitaire: r.prix_unitaire != null ? Number(r.prix_unitaire) : null,
    destination: r.destination || null, blRef: r.bl_ref || null, dateEncaissement: r.date_encaissement || null, pieceJointePaiement: r.piece_jointe_paiement || null, recuBanque: r.recu_banque || null,
    montantEncaisse: r.montant_encaisse != null ? Number(r.montant_encaisse) : 0, historiqueEncaissements: r.historique_encaissements ? parseJsonArray(r.historique_encaissements) : [],
    factureImprimeeAt: r.facture_imprimee_at || null, paiementSignaleAt: r.paiement_signale_at || null,
    paiementSignalePar: r.paiement_signale_par || null,
    montantPaiementSignale: r.montant_paiement_signale != null ? Number(r.montant_paiement_signale) : null,
    preuvePaiementSignalee: r.preuve_paiement_signalee || null,
  };
}
export function fromDbCommandeClient(r: any) {
  return {
    id: r.id, ref: r.ref, numeroBlBc: r.numero_bl_bc || null, client: r.client, filiale: r.filiale, type: r.type, objet: r.objet, description: r.description,
    quantite: r.quantite, regime: r.regime, produitCarburant: r.produit_carburant, destination: r.destination, lieuLivraison: r.lieu_livraison,
    transporteur: r.transporteur, transporteursNoms: r.transporteur_nom ? String(r.transporteur_nom).split(" | ") : [], chauffeur: r.chauffeur, camion: r.camion,
    montant: Number(r.montant), statut: r.statut, jours: r.jours, equipe: r.equipe, citernes: r.citernes || [], motif: r.motif, pieceJointe: r.piece_jointe,
    proformaRef: r.proforma_ref || null, delaiLivraisonAnnonce: r.delai_livraison_annonce || null,
    valideParDgDga: r.valide_par_dg_dga, valideParDgDgaLe: r.valide_par_dg_dga_le,
    controleValidePar: r.controle_valide_par, controleValideLe: r.controle_valide_le,
    controleSeuilValidePar: r.controle_seuil_valide_par || null, controleSeuilValideLe: r.controle_seuil_valide_le || null,
    comptableSeuilValidePar: r.comptable_seuil_valide_par || null, comptableSeuilValideLe: r.comptable_seuil_valide_le || null,
    justificationSeuil: r.justification_seuil || null,
    bcVisePar: r.bc_vise_par || null, bcViseLe: r.bc_vise_le || null,
    dateCreation: r.date_creation || null, factureClientRef: r.facture_client_ref || null,
    decisionAutorisee: !!r.decision_autorisee, decisionAutoriseePar: r.decision_autorisee_par || null, decisionAutoriseeProfil: r.decision_autorisee_profil || null, decisionAutoriseeLe: r.decision_autorisee_le || null,
    decisionConfirmeePar: r.decision_confirmee_par || null, decisionConfirmeeProfil: r.decision_confirmee_profil || null, decisionConfirmeeLe: r.decision_confirmee_le || null,
  };
}
export function fromDbMarche(r: any) {
  return {
    id: r.id, ref: r.ref, type: r.type, annee: r.annee || null, intitule: r.intitule, autoriteContractante: r.autorite_contractante,
    attributaire: r.attributaire, financePar: r.finance_par, montantHT: Number(r.montant_ht), depensesTotales: Number(r.depenses_totales),
    montantPaye: Number(r.montant_paye), statut: r.statut, dateAttribution: r.date_attribution, observation: r.observation,
    numeroContrat: r.numero_contrat || null, preuveDocument: r.preuve_document || null,
    creePar: r.cree_par, dateCreation: r.date_creation, paiements: r.paiements || [],
  };
}
export function fromDbProjetExtension(r: any) {
  return {
    id: r.id, ref: r.ref, nom: r.nom, filiale: r.filiale, description: r.description, budgetPrevisionnel: Number(r.budget_previsionnel) || 0,
    dateDebut: r.date_debut, dateFinPrevue: r.date_fin_prevue, statut: r.statut, phases: r.phases || [],
    assigneA: r.assigne_a || null, assigneAId: r.assigne_a_id || null,
    creePar: r.cree_par, dateCreation: r.date_creation,
  };
}
export function fromDbProcedureAO(r: any) {
  return {
    id: r.id, ref: r.ref, intitule: r.intitule, autoriteContractante: r.autorite_contractante, annee: r.annee,
    refAO: r.ref_ao || null, dateLimiteSoumission: r.date_limite_soumission || null, preuveAchatDAO: r.preuve_achat_dao || null,
    etapes: r.etapes || [], marcheRef: r.marche_ref, creePar: r.cree_par, dateCreation: r.date_creation,
  };
}
export function fromDbDossierAO(r: any) {
  return { id: r.id, ref: r.ref, intitule: r.intitule, autoriteContractante: r.autorite_contractante, modeReglement: r.mode_reglement || [], activiteConcernee: r.activite_concernee || null, sections: r.sections || [], creePar: r.cree_par, dateCreation: r.date_creation };
}
export function fromDbDocumentAdmin(r: any) {
  return { id: r.id, type: r.type, nom: r.nom, fichier: r.fichier, dateEmission: r.date_emission, dateExpiration: r.date_expiration, creePar: r.cree_par, dateAjout: r.date_ajout };
}
export function fromDbFournisseur(r: any) {
  return {
    id: r.id, ref: r.ref, nom: r.nom, categorie: r.categorie, secteur: r.secteur || null, adresse: r.adresse || null, contact: r.contact || null, telephone: r.telephone || null, email: r.email || null, filiale: r.filiale || null,
    informel: !!r.informel, pieces: r.pieces || [], dateExpirationDocs: r.date_expiration_docs || null,
  };
}
export function fromDbFournisseurAutre(r: any) {
  return {
    id: r.id, nom: r.nom, domaine: r.domaine || null, contact: r.contact || null, telephone: r.telephone || null, email: r.email || null,
    accordCadre: !!r.accord_cadre, derniereConsultation: r.derniere_consultation || null, filiale: r.filiale || null, creePar: r.cree_par || null, dateCreation: r.date_creation || null,
  };
}
export function fromDbDomaineAchat(r: any) {
  return { id: r.id, nom: r.nom, creePar: r.cree_par || null, dateCreation: r.date_creation || null };
}
export function fromDbCategorieDecaissement(r: any) {
  return { id: r.id, cle: r.cle, label: r.label, creePar: r.cree_par || null, dateCreation: r.date_creation || null };
}
export function fromDbDecaissement(r: any) {
  return {
    id: r.id, ref: r.ref, objet: r.objet, demandeur: r.demandeur, lignes: r.lignes || [], dateBesoin: r.date_besoin, filiale: r.filiale, service: r.service,
    categorie: r.categorie, montant: r.montant == null ? null : Number(r.montant), statut: r.statut, jours: r.jours, motif: r.motif || null,
    creePar: r.cree_par || null, dateCreation: r.date_creation || null,
    comptableConfirmePar: r.comptable_confirme_par || null, comptableConfirmeLe: r.comptable_confirme_le || null,
    montantRenseignePar: r.montant_renseigne_par || null, montantRenseigneLe: r.montant_renseigne_le || null,
    controleVerifiePar: r.controle_verifie_par || null, controleVerifieLe: r.controle_verifie_le || null,
    dgValidePar: r.dg_valide_par || null, dgValideLe: r.dg_valide_le || null,
    decaisseLe: r.decaisse_le || null, decaissePar: r.decaisse_par || null, pieceJointe: r.piece_jointe || null,
    projetRef: r.projet_ref || null, payeParBanque: !!r.paye_par_banque, moyenPaiement: r.moyen_paiement || null,
    referencePaiement: r.reference_paiement || null,
  };
}
export function fromDbDemandeDecaissement(r: any) {
  return {
    id: r.id,
    ref: r.ref,
    filiale: r.filiale,
    nom: r.nom,
    raison: r.raison,
    montant: r.montant == null ? null : Number(r.montant),
    piecesJointes: parseJsonArray(r.pieces_jointes),
    statut: r.statut,
    creePar: r.cree_par || null,
    service: r.service || null,
    dateCreation: r.date_creation || null,
    createdByProfileId: r.created_by_profile_id || null,
    motifRefus: r.motif_refus || null,
    refusePar: r.refuse_par || null,
    refuseLe: r.refuse_le || null,
    comptableValidePar: r.comptable_valide_par || null,
    comptableValideLe: r.comptable_valide_le || null,
    controleValidePar: r.controle_valide_par || null,
    controleValideLe: r.controle_valide_le || null,
    dgValidePar: r.dg_valide_par || null,
    dgValideLe: r.dg_valide_le || null,
    decaissePar: r.decaisse_par || null,
    decaisseLe: r.decaisse_le || null,
    preuveDecaissement: r.preuve_decaissement || null,
    payeParBanque: !!r.paye_par_banque,
    moyenPaiement: r.moyen_paiement || null,
    referencePaiement: r.reference_paiement || null,
  };
}
export function fromDbDecaissementSupprime(r: any) {
  return {
    id: r.id, ref: r.ref, objet: r.objet, categorie: r.categorie, montant: r.montant == null ? null : Number(r.montant), filiale: r.filiale,
    demandeur: r.demandeur || null, statutAvantSuppression: r.statut_avant_suppression || null, motifSuppression: r.motif_suppression || null,
    pieceJointe: r.piece_jointe || null, supprimePar: r.supprime_par || null, supprimeLe: r.supprime_le || null,
  };
}
export function fromDbFournisseurTransport(r: any) {
  return {
    id: r.id, nom: r.nom, prenom: r.prenom, rccm: r.rccm, nif: r.nif, banque: r.banque, numeroCompte: r.numero_compte,
    email: r.email, contact: r.contact, contratFichier: r.contrat_fichier, pieces: r.pieces || [],
    quitusFichier: r.quitus_fichier, quitusDateExpiration: r.quitus_date_expiration, statut: r.statut,
    creePar: r.cree_par, dateCreation: r.date_creation, controleValidePar: r.controle_valide_par, controleValideLe: r.controle_valide_le,
    controleMotif: r.controle_motif, comptableEnregistrePar: r.comptable_enregistre_par, comptableEnregistreLe: r.comptable_enregistre_le, incidents: r.incidents || [],
  };
}
export function fromDbGapd(r: any) {
  return {
    id: r.id, ref: r.ref, montant: Number(r.montant), factureSonapRef: r.facture_sonap_ref,
    quantiteLitres: Number(r.quantite_litres) || 0, quantiteMiseADispositionCumulee: Number(r.quantite_mise_a_disposition_cumulee) || 0,
    pieceJointe: r.piece_jointe, typeProduit: r.type_produit,
    banqueEmettrice: r.banque_emettrice, banqueBeneficiaire: r.banque_beneficiaire, tauxPct: Number(r.taux_pct), duree: r.duree,
    titulaireCompte: r.titulaire_compte, numeroCompte: r.numero_compte,
    institutionBeneficiaire: r.institution_beneficiaire, statut: r.statut,
    lettreStatut: r.lettre_statut || "non_redigee", dateEnvoiDG: r.date_envoi_dg, dgSignePar: r.dg_signe_par, dgSigneLe: r.dg_signe_le, dgCode: r.dg_code,
    controleStatut: r.controle_statut || "attente", controleValidePar: r.controle_valide_par, controleValideLe: r.controle_valide_le,
  };
}
export function fromDbFactureTransport(r: any) {
  return {
    id: r.id, ref: r.ref, blRef: r.bl_ref, client: r.client, transporteur: r.transporteur || null, montant: Number(r.montant), categorie: r.categorie,
    destination: r.destination || null, quantite: r.quantite != null ? Number(r.quantite) : null, prixLitre: r.prix_litre != null ? Number(r.prix_litre) : null,
    depotOrigine: r.depot_origine || null,
    modeTarif: r.mode_tarif || null, montantForfait: r.montant_forfait != null ? Number(r.montant_forfait) : null,
    filiale: r.filiale || null,
  };
}
export function fromDbTarif(r: any) {
  return { id: r.id, depotOrigine: r.depot_origine, destination: r.destination, prix: r.prix_gnf_litre != null ? Number(r.prix_gnf_litre) : null, ancienPrix: r.ancien_prix_gnf_litre != null ? Number(r.ancien_prix_gnf_litre) : null };
}
export function fromDbForfait(r: any) {
  return { id: r.id, categorie: r.categorie, prix: Number(r.prix_gnf_litre), destinationsExport: r.destinations_export || [] };
}
export function fromDbContrat(r: any) {
  return {
    id: r.id, ref: r.ref, type: r.type || "client", client: r.client, filiale: r.filiale, objet: r.objet, modalitesPaiement: r.modalites_paiement,
    delaiPaiementJours: r.delai_paiement_jours, volumeMensuelEngage: Number(r.volume_mensuel_engage) || 0, pieces: r.pieces || [], statut: r.statut, creePar: r.cree_par, dateCreation: r.date_creation,
    controleValidePar: r.controle_valide_par, controleValideLe: r.controle_valide_le, controleMotif: r.controle_motif,
    dgSignePar: r.dg_signe_par, dgSigneLe: r.dg_signe_le, dgCode: r.dg_code, cachets: r.cachets || [],
    numeroReferenceContrat: r.numero_reference_contrat || null, marcheRef: r.marche_ref || null, montant: r.montant != null ? Number(r.montant) : null, lignesRentabilite: r.lignes_rentabilite || [],
    dateExpiration: r.date_expiration || null,
    activiteConcernee: r.activite_concernee || null, modeReglement: r.mode_reglement || [],
  };
}
export function fromDbIntention(r: any) {
  return {
    id: r.id, ref: r.ref, produit: r.produit, quantite: Number(r.quantite), justification: r.justification, statut: r.statut,
    creePar: r.cree_par, dateCreation: r.date_creation, dgValidePar: r.dg_valide_par, dgValideLe: r.dg_valide_le, dgMotif: r.dg_motif,
    dateEnvoiSonap: r.date_envoi_sonap, quantiteValideeSonap: r.quantite_validee_sonap != null ? Number(r.quantite_validee_sonap) : null,
    dateReponseSonap: r.date_reponse_sonap, documentSonap: r.document_sonap, enregistrePar: r.enregistre_par, dateEnregistrement: r.date_enregistrement, envoiConfirme: r.envoi_confirme,
    recueLe: r.recue_le || null, recueParDispatchingRef: r.recue_par_dispatching_ref || null,
  };
}
export function fromDbFactureSonap(r: any) {
  return { id: r.id, ref: r.ref, produit: r.produit, regimeId: r.regime_id, quantite: Number(r.quantite), montantTotal: Number(r.montant_total), dateFacture: r.date_facture };
}
export function fromDbDecadeDouane(r: any) {
  return {
    id: r.id, periode: r.periode, regimeId: r.regime_id, produit: r.produit, quantite: Number(r.quantite), droitsDus: Number(r.droits_dus),
    statut: r.statut, dateDeclaration: r.date_declaration, apRef: r.ap_ref,
  };
}
export function fromDbMouvementStock(r: any) {
  return {
    id: r.id, type: r.type, produit: r.produit, quantite: Number(r.quantite), date: r.date,
    reference: r.reference, motif: r.reference, filiale: r.filiale || null, createdAt: r.created_at || null,
  };
}
export function fromDbRapprochementStock(r: any) {
  return {
    id: r.id, date: r.date, produit: r.produit, stockSysteme: Number(r.stock_systeme), stockPhysique: Number(r.stock_physique),
    ecart: Number(r.stock_physique) - Number(r.stock_systeme), constatePar: r.constate_par, commentaire: r.commentaire,
  };
}
export function fromDbAnomalie(r: any) {
  return {
    id: r.id, ref: r.ref, filiale: r.filiale, type: r.type, description: r.description, source: r.source,
    dateDetection: r.date_detection, responsable: r.responsable, action: r.action, echeance: r.echeance,
    statut: r.statut || "ouverte", dateCloture: r.date_cloture, creePar: r.cree_par,
  };
}
export function fromDbRisque(r: any) {
  return {
    id: r.id, ref: r.ref, filiale: r.filiale, processus: r.processus, type: r.type, probabilite: Number(r.probabilite) || 1,
    impact: Number(r.impact) || 1, description: r.description, anomaliesLiees: r.anomalies_liees || [], creePar: r.cree_par, dateCreation: r.date_creation,
  };
}
export function fromDbArchive(r: any) { return { id: r.id, ref: r.ref, filiale: r.filiale || null, type: r.type, description: r.description, fichier: r.fichier, direction: r.direction || null, annee: r.annee || null, auto: r.auto || false, creePar: r.cree_par, dateCreation: r.date_creation }; }
export function fromDbCourrier(r: any) { return { id: r.id, ref: r.ref, filiale: r.filiale || null, sens: r.sens, expediteur: r.expediteur, destinataire: r.destinataire, objet: r.objet, fichier: r.fichier, creePar: r.cree_par, dateCreation: r.date_creation }; }
export function fromDbPV(r: any) { return { id: r.id, ref: r.ref, filiale: r.filiale || null, titre: r.titre, dateReunion: r.date_reunion, participants: r.participants, contenu: r.contenu, fichier: r.fichier, creePar: r.cree_par, dateCreation: r.date_creation }; }
export function fromDbDemandeImpression(r: any) { return { id: r.id, ref: r.ref, filiale: r.filiale, typeDocument: r.type_document, demandeur: r.demandeur, document: r.document, quantite: r.quantite, statut: r.statut, creePar: r.cree_par, dateCreation: r.date_creation, traitePar: r.traite_par, dateTraitement: r.date_traitement }; }
export function fromDbNoteService(r: any) { return { id: r.id, ref: r.ref, filiale: r.filiale || null, titre: r.titre, contenu: r.contenu, destinataires: r.destinataires, creePar: r.cree_par, dateCreation: r.date_creation }; }
export function fromDbEmploye(r: any) {
  const approvalExempt = !!r.approval_exempt;
  // Null statut means the dossier is already in the system (admin create with
  // exemption, or a direct Supabase insert) — never invent "attente_controle_interne".
  // Only the RH nouveau-dossier flow writes that status explicitly.
  let statutValidationDG = r.statut_validation_dg || null;
  if (!statutValidationDG) {
    statutValidationDG = approvalExempt ? "exempt_admin" : "actif";
  }
  return {
    id: r.id,
    ref: r.ref,
    nom: r.nom,
    poste: r.poste,
    filiale: r.filiale || "DC Energy",
    dateEmbauche: r.date_embauche,
    salaireBase: Number(r.salaire_base) || 0,
    typeContrat: r.type_contrat,
    statutValidationDG,
    approvalExempt,
    approvalExemptReason: r.approval_exempt_reason || null,
    valideParDG: r.valide_par_dg,
    dateValidationDG: r.date_validation_dg,
    controleValidePar: r.controle_valide_par,
    controleValideLe: r.controle_valide_le,
    motifRejet: r.motif_rejet,
    soldeConges: r.solde_conges != null ? Number(r.solde_conges) : 26,
    creePar: r.cree_par,
    dateCreation: r.date_creation,
    service: r.service || "",
    department: r.department || null,
    positionLevel: r.position_level || "employee",
    positionCode: r.position_code || null,
    modificationEnAttente: r.modification_en_attente || null,
    dateFinEssai: r.date_fin_essai || null,
    dateSortie: r.date_sortie || null,
  };
}
export function fromDbContratTravail(r: any) {
  return {
    id: r.id, ref: r.ref, employeRef: r.employe_ref, employeNom: r.employe_nom, typeContrat: r.type_contrat, dateDebut: r.date_debut, dateFin: r.date_fin, fichier: r.fichier,
    statut: r.statut || "attente_controle_interne", controleValidePar: r.controle_valide_par, controleValideLe: r.controle_valide_le,
    valideParDG: r.valide_par_dg, dateValidationDG: r.date_validation_dg, motifRejet: r.motif_rejet,
    creePar: r.cree_par, dateCreation: r.date_creation, filiale: r.filiale || null,
    decisionRenouvellement: r.decision_renouvellement || (r.date_fin ? "a_decider" : null),
    alerteEnvoyeeLe: r.alerte_envoyee_le || null,
    dateFinEssai: r.date_fin_essai || null,
  };
}
export function fromDbEmployeDocument(r: any) {
  return {
    id: r.id, ref: r.ref, employeRef: r.employe_ref, employeNom: r.employe_nom, typeDocument: r.type_document,
    fichier: r.fichier, dateExpiration: r.date_expiration || null, obligatoire: !!r.obligatoire,
    statut: r.statut || "fourni", creePar: r.cree_par, filiale: r.filiale || null, dateCreation: r.date_creation,
  };
}
export function fromDbCandidat(r: any) {
  return {
    id: r.id, ref: r.ref, nom: r.nom, posteVise: r.poste_vise, department: r.department || null,
    email: r.email || null, telephone: r.telephone || null, stage: r.stage || "recu", notes: r.notes || null,
    employeRef: r.employe_ref || null, creePar: r.cree_par, filiale: r.filiale || null,
    dateCreation: r.date_creation, dateMiseAJour: r.date_mise_a_jour,
  };
}
export function fromDbOnboarding(r: any) {
  return {
    id: r.id, ref: r.ref, employeRef: r.employe_ref, employeNom: r.employe_nom,
    items: Array.isArray(r.items) ? r.items : (r.items ? parseJsonArray(r.items) : []),
    statut: r.statut || "en_cours", creePar: r.cree_par, filiale: r.filiale || null,
    dateCreation: r.date_creation, dateCloture: r.date_cloture || null,
  };
}
function isoDateOnly(v: any): string {
  if (v == null || v === "") return "";
  const s = String(v);
  return s.length >= 10 ? s.slice(0, 10) : s;
}
export function fromDbConge(r: any) {
  return {
    id: r.id, ref: r.ref, employeRef: r.employe_ref, employeNom: r.employe_nom, type: r.type,
    dateDebut: isoDateOnly(r.date_debut), dateFin: isoDateOnly(r.date_fin), jours: r.jours, motif: r.motif, statut: r.statut,
    valideParDG: r.valide_par_dg, dateValidation: r.date_validation,
    controleValidePar: r.controle_valide_par || null, controleValideLe: r.controle_valide_le || null,
    motifRejet: r.motif_rejet || null,
    creePar: r.cree_par, dateCreation: r.date_creation, filiale: r.filiale || null,
  };
}
export function fromDbPointage(r: any) {
  return { id: r.id, employeRef: r.employe_ref, employeNom: r.employe_nom, date: isoDateOnly(r.date), type: r.type, minutesRetard: r.minutes_retard, commentaire: r.commentaire, creePar: r.cree_par, filiale: r.filiale || null };
}
export function fromDbPerformance(r: any) {
  return { id: r.id, ref: r.ref, employeRef: r.employe_ref, employeNom: r.employe_nom, mois: r.mois, joursRetard: r.jours_retard, joursAbsence: r.jours_absence, deductionPct: Number(r.deduction_pct) || 0, montantDeduction: Number(r.montant_deduction) || 0, commentaire: r.commentaire, creePar: r.cree_par, dateCreation: r.date_creation, filiale: r.filiale || null };
}
export function fromDbBulletinPaie(r: any) {
  return {
    id: r.id, ref: r.ref, employeRef: r.employe_ref, employeNom: r.employe_nom, mois: r.mois, salaireBase: Number(r.salaire_base) || 0, deductionPerformance: Number(r.deduction_performance) || 0,
    primes: Number(r.primes) || 0, heuresSupMontant: Number(r.heures_sup_montant) || 0, avanceSurSalaire: Number(r.avance_sur_salaire) || 0,
    baseCnss: Number(r.base_cnss) || 0, cnssEmploye: Number(r.cnss_employe) || 0, cnssEmployeur: Number(r.cnss_employeur) || 0, its: Number(r.its) || 0,
    prestationsFamiliales: Number(r.prestations_familiales) || 0, versementForfaitaire: Number(r.versement_forfaitaire) || 0, onfpp: Number(r.onfpp) || 0,
    salaireNet: Number(r.salaire_net) || 0, statut: r.statut, creePar: r.cree_par, dateCreation: r.date_creation, filiale: r.filiale || null,
  };
}
export function fromDbMessage(r: any) {
  let fichiers: any[] | undefined;
  const raw = r.fichiers;
  if (raw) {
    try {
      fichiers = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (!Array.isArray(fichiers)) fichiers = undefined;
    } catch {
      fichiers = undefined;
    }
  }
  return {
    id: r.id,
    channel: r.channel,
    auteur: r.auteur,
    auteurId: r.auteur_id || r.auteurId || null,
    roleLabel: r.role_label,
    contenu: r.contenu,
    createdAt: r.created_at,
    ...(fichiers?.length ? { fichiers } : {}),
  };
}
/** Bank & cash tables (cheques, transfers, bank reconciliations): plain camelCase conversion. */
export function fromDbBanque(r: any) {
  const c = camelize(r);
  if (c.montant != null) c.montant = Number(c.montant);
  return c;
}
