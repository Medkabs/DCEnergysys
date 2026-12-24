export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      appel_logs: {
        Row: {
          callee_name: string
          callee_profile_id: string
          callee_read_at: string | null
          caller_name: string
          caller_profile_id: string
          caller_read_at: string | null
          duration_seconds: number
          ended_at: string | null
          id: string
          kind: string
          room_id: string
          started_at: string
          status: string
        }
        Insert: {
          callee_name: string
          callee_profile_id: string
          callee_read_at?: string | null
          caller_name: string
          caller_profile_id: string
          caller_read_at?: string | null
          duration_seconds?: number
          ended_at?: string | null
          id?: string
          kind: string
          room_id: string
          started_at?: string
          status?: string
        }
        Update: {
          callee_name?: string
          callee_profile_id?: string
          callee_read_at?: string | null
          caller_name?: string
          caller_profile_id?: string
          caller_read_at?: string | null
          duration_seconds?: number
          ended_at?: string | null
          id?: string
          kind?: string
          room_id?: string
          started_at?: string
          status?: string
        }
        Relationships: []
      }
      anomalies: {
        Row: {
          action: string | null
          created_at: string
          cree_par: string | null
          date_cloture: string | null
          date_detection: string | null
          description: string | null
          echeance: string | null
          filiale: string | null
          id: string
          ref: string | null
          responsable: string | null
          source: string | null
          statut: string | null
          type: string | null
        }
        ComputedFields: never
        Insert: {
          action?: string | null
          created_at?: string
          cree_par?: string | null
          date_cloture?: string | null
          date_detection?: string | null
          description?: string | null
          echeance?: string | null
          filiale?: string | null
          id?: string
          ref?: string | null
          responsable?: string | null
          source?: string | null
          statut?: string | null
          type?: string | null
        }
        Update: {
          action?: string | null
          created_at?: string
          cree_par?: string | null
          date_cloture?: string | null
          date_detection?: string | null
          description?: string | null
          echeance?: string | null
          filiale?: string | null
          id?: string
          ref?: string | null
          responsable?: string | null
          source?: string | null
          statut?: string | null
          type?: string | null
        }
        Relationships: []
      }
      archives: {
        Row: {
          annee: number | null
          auto: boolean | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          description: string | null
          direction: string | null
          fichier: string | null
          filiale: string | null
          id: string
          ref: string | null
          type: string | null
        }
        ComputedFields: never
        Insert: {
          annee?: number | null
          auto?: boolean | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          description?: string | null
          direction?: string | null
          fichier?: string | null
          filiale?: string | null
          id?: string
          ref?: string | null
          type?: string | null
        }
        Update: {
          annee?: number | null
          auto?: boolean | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          description?: string | null
          direction?: string | null
          fichier?: string | null
          filiale?: string | null
          id?: string
          ref?: string | null
          type?: string | null
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string | null
          created_at: string
          filiale: string | null
          id: string
          modifie_le: string | null
          modifie_par_nom: string | null
          row_ref: string | null
          table_name: string
        }
        ComputedFields: never
        Insert: {
          action?: string | null
          created_at?: string
          filiale?: string | null
          id?: string
          modifie_le?: string | null
          modifie_par_nom?: string | null
          row_ref?: string | null
          table_name: string
        }
        Update: {
          action?: string | null
          created_at?: string
          filiale?: string | null
          id?: string
          modifie_le?: string | null
          modifie_par_nom?: string | null
          row_ref?: string | null
          table_name?: string
        }
        Relationships: []
      }
      autorisations_paiement: {
        Row: {
          beneficiaire_adresse: string | null
          categorie: string | null
          commentaire_comptable: string | null
          created_at: string
          date_emission: string | null
          date_paiement: string | null
          decision_autorisee: boolean | null
          decision_autorisee_le: string | null
          decision_autorisee_par: string | null
          decision_autorisee_par_id: string | null
          decision_autorisee_profil: string | null
          decision_confirmee_le: string | null
          decision_confirmee_par: string | null
          decision_confirmee_par_id: string | null
          decision_confirmee_profil: string | null
          decision_directive: string | null
          decision_partiel: boolean | null
          decision_pct: number | null
          directive: string | null
          dossier_ref: string | null
          ecart: number | null
          emis_par: string | null
          filiale: string | null
          fournisseur: string | null
          id: string
          jours: number | null
          modalite_paiement: string | null
          montant: number | null
          montant_autorise: number | null
          montant_bc: number | null
          motif: string | null
          numero_facture: string | null
          pieces_jointes: Json | null
          preuve_paiement: string | null
          ref: string | null
          statut: string | null
        }
        ComputedFields: never
        Insert: {
          beneficiaire_adresse?: string | null
          categorie?: string | null
          commentaire_comptable?: string | null
          created_at?: string
          date_emission?: string | null
          date_paiement?: string | null
          decision_autorisee?: boolean | null
          decision_autorisee_le?: string | null
          decision_autorisee_par?: string | null
          decision_autorisee_par_id?: string | null
          decision_autorisee_profil?: string | null
          decision_confirmee_le?: string | null
          decision_confirmee_par?: string | null
          decision_confirmee_par_id?: string | null
          decision_confirmee_profil?: string | null
          decision_directive?: string | null
          decision_partiel?: boolean | null
          decision_pct?: number | null
          directive?: string | null
          dossier_ref?: string | null
          ecart?: number | null
          emis_par?: string | null
          filiale?: string | null
          fournisseur?: string | null
          id?: string
          jours?: number | null
          modalite_paiement?: string | null
          montant?: number | null
          montant_autorise?: number | null
          montant_bc?: number | null
          motif?: string | null
          numero_facture?: string | null
          pieces_jointes?: Json | null
          preuve_paiement?: string | null
          ref?: string | null
          statut?: string | null
        }
        Update: {
          beneficiaire_adresse?: string | null
          categorie?: string | null
          commentaire_comptable?: string | null
          created_at?: string
          date_emission?: string | null
          date_paiement?: string | null
          decision_autorisee?: boolean | null
          decision_autorisee_le?: string | null
          decision_autorisee_par?: string | null
          decision_autorisee_par_id?: string | null
          decision_autorisee_profil?: string | null
          decision_confirmee_le?: string | null
          decision_confirmee_par?: string | null
          decision_confirmee_par_id?: string | null
          decision_confirmee_profil?: string | null
          decision_directive?: string | null
          decision_partiel?: boolean | null
          decision_pct?: number | null
          directive?: string | null
          dossier_ref?: string | null
          ecart?: number | null
          emis_par?: string | null
          filiale?: string | null
          fournisseur?: string | null
          id?: string
          jours?: number | null
          modalite_paiement?: string | null
          montant?: number | null
          montant_autorise?: number | null
          montant_bc?: number | null
          motif?: string | null
          numero_facture?: string | null
          pieces_jointes?: Json | null
          preuve_paiement?: string | null
          ref?: string | null
          statut?: string | null
        }
        Relationships: []
      }
      bulletins_paie: {
        Row: {
          avance_sur_salaire: number | null
          base_cnss: number | null
          cnss_employe: number | null
          cnss_employeur: number | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          deduction_performance: number | null
          employe_nom: string | null
          employe_ref: string | null
          filiale: string | null
          heures_sup_montant: number | null
          id: string
          its: number | null
          mois: string | null
          onfpp: number | null
          prestations_familiales: number | null
          primes: number | null
          ref: string | null
          salaire_base: number | null
          salaire_net: number | null
          statut: string | null
          versement_forfaitaire: number | null
        }
        ComputedFields: never
        Insert: {
          avance_sur_salaire?: number | null
          base_cnss?: number | null
          cnss_employe?: number | null
          cnss_employeur?: number | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          deduction_performance?: number | null
          employe_nom?: string | null
          employe_ref?: string | null
          filiale?: string | null
          heures_sup_montant?: number | null
          id?: string
          its?: number | null
          mois?: string | null
          onfpp?: number | null
          prestations_familiales?: number | null
          primes?: number | null
          ref?: string | null
          salaire_base?: number | null
          salaire_net?: number | null
          statut?: string | null
          versement_forfaitaire?: number | null
        }
        Update: {
          avance_sur_salaire?: number | null
          base_cnss?: number | null
          cnss_employe?: number | null
          cnss_employeur?: number | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          deduction_performance?: number | null
          employe_nom?: string | null
          employe_ref?: string | null
          filiale?: string | null
          heures_sup_montant?: number | null
          id?: string
          its?: number | null
          mois?: string | null
          onfpp?: number | null
          prestations_familiales?: number | null
          primes?: number | null
          ref?: string | null
          salaire_base?: number | null
          salaire_net?: number | null
          statut?: string | null
          versement_forfaitaire?: number | null
        }
        Relationships: []
      }
      categories_decaissement_personnalisees: {
        Row: {
          cle: string | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          id: string
          label: string | null
        }
        ComputedFields: never
        Insert: {
          cle?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          id?: string
          label?: string | null
        }
        Update: {
          cle?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          id?: string
          label?: string | null
        }
        Relationships: []
      }
      charges_financieres: {
        Row: {
          created_at: string
          filiale: string | null
          id: string
          libelle: string | null
          montant: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          filiale?: string | null
          id?: string
          libelle?: string | null
          montant?: number | null
        }
        Update: {
          created_at?: string
          filiale?: string | null
          id?: string
          libelle?: string | null
          montant?: number | null
        }
        Relationships: []
      }
      cheques_clients: {
        Row: {
          banque_beneficiaire: string | null
          banque_emettrice: string | null
          client: string | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          date_reception: string | null
          filiale: string | null
          id: string
          montant: number | null
          numero_cheque: string | null
          ref: string | null
          statut: string | null
        }
        ComputedFields: never
        Insert: {
          banque_beneficiaire?: string | null
          banque_emettrice?: string | null
          client?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_reception?: string | null
          filiale?: string | null
          id?: string
          montant?: number | null
          numero_cheque?: string | null
          ref?: string | null
          statut?: string | null
        }
        Update: {
          banque_beneficiaire?: string | null
          banque_emettrice?: string | null
          client?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_reception?: string | null
          filiale?: string | null
          id?: string
          montant?: number | null
          numero_cheque?: string | null
          ref?: string | null
          statut?: string | null
        }
        Relationships: []
      }
      cheques_fournisseurs: {
        Row: {
          banque_beneficiaire: string | null
          banque_emettrice: string | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          date_reception: string | null
          filiale: string | null
          fournisseur: string | null
          id: string
          montant: number | null
          numero_cheque: string | null
          ref: string | null
          statut: string | null
        }
        ComputedFields: never
        Insert: {
          banque_beneficiaire?: string | null
          banque_emettrice?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_reception?: string | null
          filiale?: string | null
          fournisseur?: string | null
          id?: string
          montant?: number | null
          numero_cheque?: string | null
          ref?: string | null
          statut?: string | null
        }
        Update: {
          banque_beneficiaire?: string | null
          banque_emettrice?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_reception?: string | null
          filiale?: string | null
          fournisseur?: string | null
          id?: string
          montant?: number | null
          numero_cheque?: string | null
          ref?: string | null
          statut?: string | null
        }
        Relationships: []
      }
      clients: {
        Row: {
          adresse: string | null
          categorie: string | null
          client_depuis: string | null
          contact: string | null
          created_at: string
          echeance_jours: number | null
          email: string | null
          encours: number | null
          filiale: string | null
          id: string
          nif: string | null
          nom: string | null
          rccm: string | null
          secteur: string | null
          seuil_credit: number | null
          telephone: string | null
        }
        ComputedFields: never
        Insert: {
          adresse?: string | null
          categorie?: string | null
          client_depuis?: string | null
          contact?: string | null
          created_at?: string
          echeance_jours?: number | null
          email?: string | null
          encours?: number | null
          filiale?: string | null
          id?: string
          nif?: string | null
          nom?: string | null
          rccm?: string | null
          secteur?: string | null
          seuil_credit?: number | null
          telephone?: string | null
        }
        Update: {
          adresse?: string | null
          categorie?: string | null
          client_depuis?: string | null
          contact?: string | null
          created_at?: string
          echeance_jours?: number | null
          email?: string | null
          encours?: number | null
          filiale?: string | null
          id?: string
          nif?: string | null
          nom?: string | null
          rccm?: string | null
          secteur?: string | null
          seuil_credit?: number | null
          telephone?: string | null
        }
        Relationships: []
      }
      commandes_clients: {
        Row: {
          bc_vise_le: string | null
          bc_vise_par: string | null
          camion: string | null
          chauffeur: string | null
          citernes: Json | null
          client: string | null
          comptable_seuil_valide_le: string | null
          comptable_seuil_valide_par: string | null
          controle_seuil_valide_le: string | null
          controle_seuil_valide_par: string | null
          controle_valide_le: string | null
          controle_valide_par: string | null
          created_at: string
          date_creation: string | null
          decision_autorisee: boolean | null
          decision_autorisee_le: string | null
          decision_autorisee_par: string | null
          decision_autorisee_profil: string | null
          decision_confirmee_le: string | null
          decision_confirmee_par: string | null
          decision_confirmee_profil: string | null
          delai_livraison_annonce: string | null
          description: string | null
          destination: string | null
          equipe: string | null
          facture_client_ref: string | null
          filiale: string | null
          id: string
          jours: number | null
          justification_seuil: string | null
          lieu_livraison: string | null
          montant: number | null
          motif: string | null
          numero_bl_bc: string | null
          objet: string | null
          piece_jointe: string | null
          produit_carburant: string | null
          proforma_ref: string | null
          quantite: number | null
          ref: string | null
          regime: string | null
          statut: string | null
          transporteur: string | null
          transporteur_nom: string | null
          type: string | null
          valide_par_dg_dga: string | null
          valide_par_dg_dga_le: string | null
        }
        ComputedFields: never
        Insert: {
          bc_vise_le?: string | null
          bc_vise_par?: string | null
          camion?: string | null
          chauffeur?: string | null
          citernes?: Json | null
          client?: string | null
          comptable_seuil_valide_le?: string | null
          comptable_seuil_valide_par?: string | null
          controle_seuil_valide_le?: string | null
          controle_seuil_valide_par?: string | null
          controle_valide_le?: string | null
          controle_valide_par?: string | null
          created_at?: string
          date_creation?: string | null
          decision_autorisee?: boolean | null
          decision_autorisee_le?: string | null
          decision_autorisee_par?: string | null
          decision_autorisee_profil?: string | null
          decision_confirmee_le?: string | null
          decision_confirmee_par?: string | null
          decision_confirmee_profil?: string | null
          delai_livraison_annonce?: string | null
          description?: string | null
          destination?: string | null
          equipe?: string | null
          facture_client_ref?: string | null
          filiale?: string | null
          id?: string
          jours?: number | null
          justification_seuil?: string | null
          lieu_livraison?: string | null
          montant?: number | null
          motif?: string | null
          numero_bl_bc?: string | null
          objet?: string | null
          piece_jointe?: string | null
          produit_carburant?: string | null
          proforma_ref?: string | null
          quantite?: number | null
          ref?: string | null
          regime?: string | null
          statut?: string | null
          transporteur?: string | null
          transporteur_nom?: string | null
          type?: string | null
          valide_par_dg_dga?: string | null
          valide_par_dg_dga_le?: string | null
        }
        Update: {
          bc_vise_le?: string | null
          bc_vise_par?: string | null
          camion?: string | null
          chauffeur?: string | null
          citernes?: Json | null
          client?: string | null
          comptable_seuil_valide_le?: string | null
          comptable_seuil_valide_par?: string | null
          controle_seuil_valide_le?: string | null
          controle_seuil_valide_par?: string | null
          controle_valide_le?: string | null
          controle_valide_par?: string | null
          created_at?: string
          date_creation?: string | null
          decision_autorisee?: boolean | null
          decision_autorisee_le?: string | null
          decision_autorisee_par?: string | null
          decision_autorisee_profil?: string | null
          decision_confirmee_le?: string | null
          decision_confirmee_par?: string | null
          decision_confirmee_profil?: string | null
          delai_livraison_annonce?: string | null
          description?: string | null
          destination?: string | null
          equipe?: string | null
          facture_client_ref?: string | null
          filiale?: string | null
          id?: string
          jours?: number | null
          justification_seuil?: string | null
          lieu_livraison?: string | null
          montant?: number | null
          motif?: string | null
          numero_bl_bc?: string | null
          objet?: string | null
          piece_jointe?: string | null
          produit_carburant?: string | null
          proforma_ref?: string | null
          quantite?: number | null
          ref?: string | null
          regime?: string | null
          statut?: string | null
          transporteur?: string | null
          transporteur_nom?: string | null
          type?: string | null
          valide_par_dg_dga?: string | null
          valide_par_dg_dga_le?: string | null
        }
        Relationships: []
      }
      conges: {
        Row: {
          created_at: string
          cree_par: string | null
          date_creation: string | null
          date_debut: string | null
          date_fin: string | null
          date_validation: string | null
          employe_nom: string | null
          employe_ref: string | null
          filiale: string | null
          id: string
          jours: number | null
          motif: string | null
          ref: string | null
          statut: string | null
          type: string | null
          valide_par_dg: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_debut?: string | null
          date_fin?: string | null
          date_validation?: string | null
          employe_nom?: string | null
          employe_ref?: string | null
          filiale?: string | null
          id?: string
          jours?: number | null
          motif?: string | null
          ref?: string | null
          statut?: string | null
          type?: string | null
          valide_par_dg?: string | null
        }
        Update: {
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_debut?: string | null
          date_fin?: string | null
          date_validation?: string | null
          employe_nom?: string | null
          employe_ref?: string | null
          filiale?: string | null
          id?: string
          jours?: number | null
          motif?: string | null
          ref?: string | null
          statut?: string | null
          type?: string | null
          valide_par_dg?: string | null
        }
        Relationships: []
      }
      contrats: {
        Row: {
          activite_concernee: string | null
          cachets: Json | null
          client: string | null
          controle_motif: string | null
          controle_valide_le: string | null
          controle_valide_par: string | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          date_expiration: string | null
          delai_paiement_jours: number | null
          dg_code: string | null
          dg_signe_le: string | null
          dg_signe_par: string | null
          filiale: string | null
          id: string
          lignes_rentabilite: Json | null
          marche_ref: string | null
          modalites_paiement: string | null
          mode_reglement: Json | null
          montant: number | null
          numero_reference_contrat: string | null
          objet: string | null
          pieces: Json | null
          ref: string | null
          statut: string | null
          type: string | null
          volume_mensuel_engage: number | null
        }
        ComputedFields: never
        Insert: {
          activite_concernee?: string | null
          cachets?: Json | null
          client?: string | null
          controle_motif?: string | null
          controle_valide_le?: string | null
          controle_valide_par?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_expiration?: string | null
          delai_paiement_jours?: number | null
          dg_code?: string | null
          dg_signe_le?: string | null
          dg_signe_par?: string | null
          filiale?: string | null
          id?: string
          lignes_rentabilite?: Json | null
          marche_ref?: string | null
          modalites_paiement?: string | null
          mode_reglement?: Json | null
          montant?: number | null
          numero_reference_contrat?: string | null
          objet?: string | null
          pieces?: Json | null
          ref?: string | null
          statut?: string | null
          type?: string | null
          volume_mensuel_engage?: number | null
        }
        Update: {
          activite_concernee?: string | null
          cachets?: Json | null
          client?: string | null
          controle_motif?: string | null
          controle_valide_le?: string | null
          controle_valide_par?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_expiration?: string | null
          delai_paiement_jours?: number | null
          dg_code?: string | null
          dg_signe_le?: string | null
          dg_signe_par?: string | null
          filiale?: string | null
          id?: string
          lignes_rentabilite?: Json | null
          marche_ref?: string | null
          modalites_paiement?: string | null
          mode_reglement?: Json | null
          montant?: number | null
          numero_reference_contrat?: string | null
          objet?: string | null
          pieces?: Json | null
          ref?: string | null
          statut?: string | null
          type?: string | null
          volume_mensuel_engage?: number | null
        }
        Relationships: []
      }
      contrats_travail: {
        Row: {
          controle_valide_le: string | null
          controle_valide_par: string | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          date_debut: string | null
          date_fin: string | null
          date_validation_dg: string | null
          employe_nom: string | null
          employe_ref: string | null
          fichier: string | null
          filiale: string | null
          id: string
          motif_rejet: string | null
          ref: string | null
          statut: string | null
          type_contrat: string | null
          valide_par_dg: string | null
        }
        ComputedFields: never
        Insert: {
          controle_valide_le?: string | null
          controle_valide_par?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_debut?: string | null
          date_fin?: string | null
          date_validation_dg?: string | null
          employe_nom?: string | null
          employe_ref?: string | null
          fichier?: string | null
          filiale?: string | null
          id?: string
          motif_rejet?: string | null
          ref?: string | null
          statut?: string | null
          type_contrat?: string | null
          valide_par_dg?: string | null
        }
        Update: {
          controle_valide_le?: string | null
          controle_valide_par?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_debut?: string | null
          date_fin?: string | null
          date_validation_dg?: string | null
          employe_nom?: string | null
          employe_ref?: string | null
          fichier?: string | null
          filiale?: string | null
          id?: string
          motif_rejet?: string | null
          ref?: string | null
          statut?: string | null
          type_contrat?: string | null
          valide_par_dg?: string | null
        }
        Relationships: []
      }
      courrier: {
        Row: {
          created_at: string
          cree_par: string | null
          date_creation: string | null
          destinataire: string | null
          expediteur: string | null
          fichier: string | null
          filiale: string | null
          id: string
          objet: string | null
          ref: string | null
          sens: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          destinataire?: string | null
          expediteur?: string | null
          fichier?: string | null
          filiale?: string | null
          id?: string
          objet?: string | null
          ref?: string | null
          sens?: string | null
        }
        Update: {
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          destinataire?: string | null
          expediteur?: string | null
          fichier?: string | null
          filiale?: string | null
          id?: string
          objet?: string | null
          ref?: string | null
          sens?: string | null
        }
        Relationships: []
      }
      creances: {
        Row: {
          bl_ref: string | null
          client: string | null
          client_id: string | null
          created_at: string
          date_encaissement: string | null
          date_facturation: string | null
          destination: string | null
          echeance: string | null
          facture_imprimee_at: string | null
          filiale: string | null
          historique_encaissements: Json | null
          id: string
          montant: number | null
          montant_encaisse: number | null
          montant_paiement_signale: number | null
          paiement_signale_at: string | null
          paiement_signale_par: string | null
          piece_jointe_paiement: string | null
          prix_unitaire: number | null
          produit: string | null
          preuve_paiement_signalee: string | null
          quantite: number | null
          recu_banque: string | null
          ref: string | null
          retard: number | null
          statut: string | null
        }
        ComputedFields: never
        Insert: {
          bl_ref?: string | null
          client?: string | null
          client_id?: string | null
          created_at?: string
          date_encaissement?: string | null
          date_facturation?: string | null
          destination?: string | null
          echeance?: string | null
          facture_imprimee_at?: string | null
          filiale?: string | null
          historique_encaissements?: Json | null
          id?: string
          montant?: number | null
          montant_encaisse?: number | null
          montant_paiement_signale?: number | null
          paiement_signale_at?: string | null
          paiement_signale_par?: string | null
          piece_jointe_paiement?: string | null
          prix_unitaire?: number | null
          produit?: string | null
          preuve_paiement_signalee?: string | null
          quantite?: number | null
          recu_banque?: string | null
          ref?: string | null
          retard?: number | null
          statut?: string | null
        }
        Update: {
          bl_ref?: string | null
          client?: string | null
          client_id?: string | null
          created_at?: string
          date_encaissement?: string | null
          date_facturation?: string | null
          destination?: string | null
          echeance?: string | null
          facture_imprimee_at?: string | null
          filiale?: string | null
          historique_encaissements?: Json | null
          id?: string
          montant?: number | null
          montant_encaisse?: number | null
          montant_paiement_signale?: number | null
          paiement_signale_at?: string | null
          paiement_signale_par?: string | null
          piece_jointe_paiement?: string | null
          prix_unitaire?: number | null
          produit?: string | null
          preuve_paiement_signalee?: string | null
          quantite?: number | null
          recu_banque?: string | null
          ref?: string | null
          retard?: number | null
          statut?: string | null
        }
        Relationships: []
      }
      decades_douanes: {
        Row: {
          ap_ref: string | null
          created_at: string
          date_declaration: string | null
          droits_dus: number | null
          filiale: string | null
          id: string
          periode: string | null
          produit: string | null
          quantite: number | null
          regime_id: string | null
          statut: string | null
        }
        ComputedFields: never
        Insert: {
          ap_ref?: string | null
          created_at?: string
          date_declaration?: string | null
          droits_dus?: number | null
          filiale?: string | null
          id?: string
          periode?: string | null
          produit?: string | null
          quantite?: number | null
          regime_id?: string | null
          statut?: string | null
        }
        Update: {
          ap_ref?: string | null
          created_at?: string
          date_declaration?: string | null
          droits_dus?: number | null
          filiale?: string | null
          id?: string
          periode?: string | null
          produit?: string | null
          quantite?: number | null
          regime_id?: string | null
          statut?: string | null
        }
        Relationships: []
      }
      decaissements: {
        Row: {
          categorie: string | null
          comptable_confirme_le: string | null
          comptable_confirme_par: string | null
          controle_verifie_le: string | null
          controle_verifie_par: string | null
          created_at: string
          cree_par: string | null
          date_besoin: string | null
          date_creation: string | null
          decaisse_le: string | null
          decaisse_par: string | null
          demandeur: string | null
          dg_valide_le: string | null
          dg_valide_par: string | null
          filiale: string | null
          id: string
          jours: number | null
          lignes: Json | null
          montant: number | null
          montant_renseigne_le: string | null
          montant_renseigne_par: string | null
          motif: string | null
          objet: string | null
          piece_jointe: string | null
          projet_ref: string | null
          ref: string | null
          service: string | null
          statut: string | null
        }
        ComputedFields: never
        Insert: {
          categorie?: string | null
          comptable_confirme_le?: string | null
          comptable_confirme_par?: string | null
          controle_verifie_le?: string | null
          controle_verifie_par?: string | null
          created_at?: string
          cree_par?: string | null
          date_besoin?: string | null
          date_creation?: string | null
          decaisse_le?: string | null
          decaisse_par?: string | null
          demandeur?: string | null
          dg_valide_le?: string | null
          dg_valide_par?: string | null
          filiale?: string | null
          id?: string
          jours?: number | null
          lignes?: Json | null
          montant?: number | null
          montant_renseigne_le?: string | null
          montant_renseigne_par?: string | null
          motif?: string | null
          objet?: string | null
          piece_jointe?: string | null
          projet_ref?: string | null
          ref?: string | null
          service?: string | null
          statut?: string | null
        }
        Update: {
          categorie?: string | null
          comptable_confirme_le?: string | null
          comptable_confirme_par?: string | null
          controle_verifie_le?: string | null
          controle_verifie_par?: string | null
          created_at?: string
          cree_par?: string | null
          date_besoin?: string | null
          date_creation?: string | null
          decaisse_le?: string | null
          decaisse_par?: string | null
          demandeur?: string | null
          dg_valide_le?: string | null
          dg_valide_par?: string | null
          filiale?: string | null
          id?: string
          jours?: number | null
          lignes?: Json | null
          montant?: number | null
          montant_renseigne_le?: string | null
          montant_renseigne_par?: string | null
          motif?: string | null
          objet?: string | null
          piece_jointe?: string | null
          projet_ref?: string | null
          ref?: string | null
          service?: string | null
          statut?: string | null
        }
        Relationships: []
      }
      demandes_decaissement: {
        Row: {
          comptable_valide_le: string | null
          comptable_valide_par: string | null
          controle_valide_le: string | null
          controle_valide_par: string | null
          created_at: string
          created_by_profile_id: string | null
          cree_par: string
          date_creation: string
          decaisse_le: string | null
          decaisse_par: string | null
          dg_valide_le: string | null
          dg_valide_par: string | null
          filiale: string
          id: string
          last_action_by_profile_id: string | null
          montant: number
          motif_refus: string | null
          nom: string
          pieces_jointes: Json
          preuve_decaissement: string | null
          raison: string
          ref: string
          refuse_le: string | null
          refuse_par: string | null
          service: string
          statut: string
          updated_at: string
        }
        Insert: {
          comptable_valide_le?: string | null
          comptable_valide_par?: string | null
          controle_valide_le?: string | null
          controle_valide_par?: string | null
          created_at?: string
          created_by_profile_id?: string | null
          cree_par: string
          date_creation?: string
          decaisse_le?: string | null
          decaisse_par?: string | null
          dg_valide_le?: string | null
          dg_valide_par?: string | null
          filiale: string
          id?: string
          last_action_by_profile_id?: string | null
          montant: number
          motif_refus?: string | null
          nom: string
          pieces_jointes?: Json
          preuve_decaissement?: string | null
          raison: string
          ref: string
          refuse_le?: string | null
          refuse_par?: string | null
          service: string
          statut?: string
          updated_at?: string
        }
        Update: {
          comptable_valide_le?: string | null
          comptable_valide_par?: string | null
          controle_valide_le?: string | null
          controle_valide_par?: string | null
          created_at?: string
          created_by_profile_id?: string | null
          cree_par?: string
          date_creation?: string
          decaisse_le?: string | null
          decaisse_par?: string | null
          dg_valide_le?: string | null
          dg_valide_par?: string | null
          filiale?: string
          id?: string
          last_action_by_profile_id?: string | null
          montant?: number
          motif_refus?: string | null
          nom?: string
          pieces_jointes?: Json
          preuve_decaissement?: string | null
          raison?: string
          ref?: string
          refuse_le?: string | null
          refuse_par?: string | null
          service?: string
          statut?: string
          updated_at?: string
        }
        Relationships: []
      }
      decaissements_supprimes: {
        Row: {
          categorie: string | null
          created_at: string
          demandeur: string | null
          filiale: string | null
          id: string
          montant: number | null
          motif_suppression: string | null
          objet: string | null
          piece_jointe: string | null
          ref: string | null
          statut_avant_suppression: string | null
          supprime_le: string | null
          supprime_par: string | null
        }
        ComputedFields: never
        Insert: {
          categorie?: string | null
          created_at?: string
          demandeur?: string | null
          filiale?: string | null
          id?: string
          montant?: number | null
          motif_suppression?: string | null
          objet?: string | null
          piece_jointe?: string | null
          ref?: string | null
          statut_avant_suppression?: string | null
          supprime_le?: string | null
          supprime_par?: string | null
        }
        Update: {
          categorie?: string | null
          created_at?: string
          demandeur?: string | null
          filiale?: string | null
          id?: string
          montant?: number | null
          motif_suppression?: string | null
          objet?: string | null
          piece_jointe?: string | null
          ref?: string | null
          statut_avant_suppression?: string | null
          supprime_le?: string | null
          supprime_par?: string | null
        }
        Relationships: []
      }
      demandes_achat: {
        Row: {
          achats_valide_le: string | null
          achats_valide_par: string | null
          bc_emis_le: string | null
          bc_emis_par: string | null
          bc_fichier: string | null
          categorie: string | null
          cloture_le: string | null
          cloture_par: string | null
          controle_valide_fournisseur_le: string | null
          controle_valide_fournisseur_par: string | null
          created_at: string
          cree_par: string | null
          date_besoin: string | null
          date_creation: string | null
          decision_autorisee: boolean | null
          decision_autorisee_le: string | null
          decision_autorisee_par: string | null
          decision_autorisee_profil: string | null
          decision_confirmee_le: string | null
          decision_confirmee_par: string | null
          decision_confirmee_profil: string | null
          delai_douane_estime: string | null
          demandeur: string | null
          devise: string | null
          dg_confirme_le: string | null
          dg_confirme_par: string | null
          economie_realisee: number | null
          filiale: string | null
          fournisseur_propose_le: string | null
          fournisseur_propose_par: string | null
          id: string
          incoterm: string | null
          jours: number | null
          lignes: Json | null
          modifie_apres_coup_detail: string | null
          modifie_apres_coup_le: string | null
          modifie_apres_coup_par: string | null
          montant: number | null
          motif_selection: string | null
          offre_retenue: Json | null
          pays_fournisseur: string | null
          pieces_jointes: Json | null
          projet_ref: string | null
          reception_bl_fichier: string | null
          reception_commentaire: string | null
          reception_date: string | null
          reception_statut: string | null
          ref: string | null
          service: string | null
          statut: string | null
          taux_change: number | null
          titre: string | null
          transitaire: string | null
          type_achat: string | null
          urgence: string | null
        }
        ComputedFields: never
        Insert: {
          achats_valide_le?: string | null
          achats_valide_par?: string | null
          bc_emis_le?: string | null
          bc_emis_par?: string | null
          bc_fichier?: string | null
          categorie?: string | null
          cloture_le?: string | null
          cloture_par?: string | null
          controle_valide_fournisseur_le?: string | null
          controle_valide_fournisseur_par?: string | null
          created_at?: string
          cree_par?: string | null
          date_besoin?: string | null
          date_creation?: string | null
          decision_autorisee?: boolean | null
          decision_autorisee_le?: string | null
          decision_autorisee_par?: string | null
          decision_autorisee_profil?: string | null
          decision_confirmee_le?: string | null
          decision_confirmee_par?: string | null
          decision_confirmee_profil?: string | null
          delai_douane_estime?: string | null
          demandeur?: string | null
          devise?: string | null
          dg_confirme_le?: string | null
          dg_confirme_par?: string | null
          economie_realisee?: number | null
          filiale?: string | null
          fournisseur_propose_le?: string | null
          fournisseur_propose_par?: string | null
          id?: string
          incoterm?: string | null
          jours?: number | null
          lignes?: Json | null
          modifie_apres_coup_detail?: string | null
          modifie_apres_coup_le?: string | null
          modifie_apres_coup_par?: string | null
          montant?: number | null
          motif_selection?: string | null
          offre_retenue?: Json | null
          pays_fournisseur?: string | null
          pieces_jointes?: Json | null
          projet_ref?: string | null
          reception_bl_fichier?: string | null
          reception_commentaire?: string | null
          reception_date?: string | null
          reception_statut?: string | null
          ref?: string | null
          service?: string | null
          statut?: string | null
          taux_change?: number | null
          titre?: string | null
          transitaire?: string | null
          type_achat?: string | null
          urgence?: string | null
        }
        Update: {
          achats_valide_le?: string | null
          achats_valide_par?: string | null
          bc_emis_le?: string | null
          bc_emis_par?: string | null
          bc_fichier?: string | null
          categorie?: string | null
          cloture_le?: string | null
          cloture_par?: string | null
          controle_valide_fournisseur_le?: string | null
          controle_valide_fournisseur_par?: string | null
          created_at?: string
          cree_par?: string | null
          date_besoin?: string | null
          date_creation?: string | null
          decision_autorisee?: boolean | null
          decision_autorisee_le?: string | null
          decision_autorisee_par?: string | null
          decision_autorisee_profil?: string | null
          decision_confirmee_le?: string | null
          decision_confirmee_par?: string | null
          decision_confirmee_profil?: string | null
          delai_douane_estime?: string | null
          demandeur?: string | null
          devise?: string | null
          dg_confirme_le?: string | null
          dg_confirme_par?: string | null
          economie_realisee?: number | null
          filiale?: string | null
          fournisseur_propose_le?: string | null
          fournisseur_propose_par?: string | null
          id?: string
          incoterm?: string | null
          jours?: number | null
          lignes?: Json | null
          modifie_apres_coup_detail?: string | null
          modifie_apres_coup_le?: string | null
          modifie_apres_coup_par?: string | null
          montant?: number | null
          motif_selection?: string | null
          offre_retenue?: Json | null
          pays_fournisseur?: string | null
          pieces_jointes?: Json | null
          projet_ref?: string | null
          reception_bl_fichier?: string | null
          reception_commentaire?: string | null
          reception_date?: string | null
          reception_statut?: string | null
          ref?: string | null
          service?: string | null
          statut?: string | null
          taux_change?: number | null
          titre?: string | null
          transitaire?: string | null
          type_achat?: string | null
          urgence?: string | null
        }
        Relationships: []
      }
      demandes_impression: {
        Row: {
          created_at: string
          cree_par: string | null
          date_creation: string | null
          date_traitement: string | null
          demandeur: string | null
          document: string | null
          filiale: string | null
          id: string
          quantite: number | null
          ref: string | null
          statut: string | null
          traite_par: string | null
          type_document: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_traitement?: string | null
          demandeur?: string | null
          document?: string | null
          filiale?: string | null
          id?: string
          quantite?: number | null
          ref?: string | null
          statut?: string | null
          traite_par?: string | null
          type_document?: string | null
        }
        Update: {
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_traitement?: string | null
          demandeur?: string | null
          document?: string | null
          filiale?: string | null
          id?: string
          quantite?: number | null
          ref?: string | null
          statut?: string | null
          traite_par?: string | null
          type_document?: string | null
        }
        Relationships: []
      }
      documents_administratifs: {
        Row: {
          created_at: string
          cree_par: string | null
          date_ajout: string | null
          date_emission: string | null
          date_expiration: string | null
          fichier: string | null
          id: string
          nom: string | null
          type: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          cree_par?: string | null
          date_ajout?: string | null
          date_emission?: string | null
          date_expiration?: string | null
          fichier?: string | null
          id?: string
          nom?: string | null
          type?: string | null
        }
        Update: {
          created_at?: string
          cree_par?: string | null
          date_ajout?: string | null
          date_emission?: string | null
          date_expiration?: string | null
          fichier?: string | null
          id?: string
          nom?: string | null
          type?: string | null
        }
        Relationships: []
      }
      domaines_achats_personnalises: {
        Row: {
          created_at: string
          cree_par: string | null
          date_creation: string | null
          id: string
          nom: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          id?: string
          nom?: string | null
        }
        Update: {
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          id?: string
          nom?: string | null
        }
        Relationships: []
      }
      dossiers_ao: {
        Row: {
          activite_concernee: string | null
          autorite_contractante: string | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          id: string
          intitule: string | null
          mode_reglement: Json | null
          ref: string | null
          sections: Json | null
        }
        ComputedFields: never
        Insert: {
          activite_concernee?: string | null
          autorite_contractante?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          id?: string
          intitule?: string | null
          mode_reglement?: Json | null
          ref?: string | null
          sections?: Json | null
        }
        Update: {
          activite_concernee?: string | null
          autorite_contractante?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          id?: string
          intitule?: string | null
          mode_reglement?: Json | null
          ref?: string | null
          sections?: Json | null
        }
        Relationships: []
      }
      employes: {
        Row: {
          approval_exempt: boolean
          approval_exempt_at: string | null
          approval_exempt_by: string | null
          approval_exempt_reason: string | null
          controle_valide_le: string | null
          controle_valide_par: string | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          date_embauche: string | null
          date_validation_dg: string | null
          department: string | null
          filiale: string | null
          id: string
          modification_en_attente: Json | null
          motif_rejet: string | null
          nom: string | null
          poste: string | null
          position_code: string | null
          position_level: string | null
          ref: string | null
          salaire_base: number | null
          service: string | null
          solde_conges: number | null
          statut_validation_dg: string | null
          type_contrat: string | null
          valide_par_dg: string | null
        }
        ComputedFields: never
        Insert: {
          approval_exempt?: boolean
          approval_exempt_at?: string | null
          approval_exempt_by?: string | null
          approval_exempt_reason?: string | null
          controle_valide_le?: string | null
          controle_valide_par?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_embauche?: string | null
          date_validation_dg?: string | null
          department?: string | null
          filiale?: string | null
          id?: string
          modification_en_attente?: Json | null
          motif_rejet?: string | null
          nom?: string | null
          poste?: string | null
          position_code?: string | null
          position_level?: string | null
          ref?: string | null
          salaire_base?: number | null
          service?: string | null
          solde_conges?: number | null
          statut_validation_dg?: string | null
          type_contrat?: string | null
          valide_par_dg?: string | null
        }
        Update: {
          approval_exempt?: boolean
          approval_exempt_at?: string | null
          approval_exempt_by?: string | null
          approval_exempt_reason?: string | null
          controle_valide_le?: string | null
          controle_valide_par?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_embauche?: string | null
          date_validation_dg?: string | null
          department?: string | null
          filiale?: string | null
          id?: string
          modification_en_attente?: Json | null
          motif_rejet?: string | null
          nom?: string | null
          poste?: string | null
          position_code?: string | null
          position_level?: string | null
          ref?: string | null
          salaire_base?: number | null
          service?: string | null
          solde_conges?: number | null
          statut_validation_dg?: string | null
          type_contrat?: string | null
          valide_par_dg?: string | null
        }
        Relationships: []
      }
      factures_sonap: {
        Row: {
          created_at: string
          date_facture: string | null
          filiale: string | null
          id: string
          montant_total: number | null
          produit: string | null
          quantite: number | null
          ref: string | null
          regime_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date_facture?: string | null
          filiale?: string | null
          id?: string
          montant_total?: number | null
          produit?: string | null
          quantite?: number | null
          ref?: string | null
          regime_id?: string | null
        }
        Update: {
          created_at?: string
          date_facture?: string | null
          filiale?: string | null
          id?: string
          montant_total?: number | null
          produit?: string | null
          quantite?: number | null
          ref?: string | null
          regime_id?: string | null
        }
        Relationships: []
      }
      factures_transport: {
        Row: {
          bl_ref: string | null
          categorie: string | null
          client: string | null
          created_at: string
          destination: string | null
          depot_origine: string | null
          filiale: string | null
          id: string
          montant: number | null
          montant_forfait: number | null
          mode_tarif: string | null
          prix_litre: number | null
          quantite: number | null
          ref: string | null
          transporteur: string | null
        }
        ComputedFields: never
        Insert: {
          bl_ref?: string | null
          categorie?: string | null
          client?: string | null
          created_at?: string
          destination?: string | null
          depot_origine?: string | null
          filiale?: string | null
          id?: string
          montant?: number | null
          montant_forfait?: number | null
          mode_tarif?: string | null
          prix_litre?: number | null
          quantite?: number | null
          ref?: string | null
          transporteur?: string | null
        }
        Update: {
          bl_ref?: string | null
          categorie?: string | null
          client?: string | null
          created_at?: string
          destination?: string | null
          depot_origine?: string | null
          filiale?: string | null
          id?: string
          montant?: number | null
          montant_forfait?: number | null
          mode_tarif?: string | null
          prix_litre?: number | null
          quantite?: number | null
          ref?: string | null
          transporteur?: string | null
        }
        Relationships: []
      }
      forfaits_categories: {
        Row: {
          categorie: string | null
          created_at: string
          destinations_export: Json | null
          id: string
          prix_gnf_litre: number | null
        }
        ComputedFields: never
        Insert: {
          categorie?: string | null
          created_at?: string
          destinations_export?: Json | null
          id?: string
          prix_gnf_litre?: number | null
        }
        Update: {
          categorie?: string | null
          created_at?: string
          destinations_export?: Json | null
          id?: string
          prix_gnf_litre?: number | null
        }
        Relationships: []
      }
      fournisseurs: {
        Row: {
          adresse: string | null
          categorie: string | null
          contact: string | null
          created_at: string
          date_expiration_docs: string | null
          email: string | null
          filiale: string | null
          id: string
          informel: boolean | null
          nom: string | null
          pieces: Json | null
          ref: string | null
          secteur: string | null
          telephone: string | null
        }
        ComputedFields: never
        Insert: {
          adresse?: string | null
          categorie?: string | null
          contact?: string | null
          created_at?: string
          date_expiration_docs?: string | null
          email?: string | null
          filiale?: string | null
          id?: string
          informel?: boolean | null
          nom?: string | null
          pieces?: Json | null
          ref?: string | null
          secteur?: string | null
          telephone?: string | null
        }
        Update: {
          adresse?: string | null
          categorie?: string | null
          contact?: string | null
          created_at?: string
          date_expiration_docs?: string | null
          email?: string | null
          filiale?: string | null
          id?: string
          informel?: boolean | null
          nom?: string | null
          pieces?: Json | null
          ref?: string | null
          secteur?: string | null
          telephone?: string | null
        }
        Relationships: []
      }
      fournisseurs_autres: {
        Row: {
          accord_cadre: boolean | null
          contact: string | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          derniere_consultation: string | null
          domaine: string | null
          email: string | null
          filiale: string | null
          id: string
          nom: string | null
          telephone: string | null
        }
        ComputedFields: never
        Insert: {
          accord_cadre?: boolean | null
          contact?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          derniere_consultation?: string | null
          domaine?: string | null
          email?: string | null
          filiale?: string | null
          id?: string
          nom?: string | null
          telephone?: string | null
        }
        Update: {
          accord_cadre?: boolean | null
          contact?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          derniere_consultation?: string | null
          domaine?: string | null
          email?: string | null
          filiale?: string | null
          id?: string
          nom?: string | null
          telephone?: string | null
        }
        Relationships: []
      }
      fournisseurs_transport: {
        Row: {
          banque: string | null
          comptable_enregistre_le: string | null
          comptable_enregistre_par: string | null
          contact: string | null
          contrat_fichier: string | null
          controle_motif: string | null
          controle_valide_le: string | null
          controle_valide_par: string | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          email: string | null
          id: string
          incidents: Json | null
          nif: string | null
          nom: string | null
          numero_compte: string | null
          pieces: Json | null
          prenom: string | null
          quitus_date_expiration: string | null
          quitus_fichier: string | null
          rccm: string | null
          statut: string | null
        }
        ComputedFields: never
        Insert: {
          banque?: string | null
          comptable_enregistre_le?: string | null
          comptable_enregistre_par?: string | null
          contact?: string | null
          contrat_fichier?: string | null
          controle_motif?: string | null
          controle_valide_le?: string | null
          controle_valide_par?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          email?: string | null
          id?: string
          incidents?: Json | null
          nif?: string | null
          nom?: string | null
          numero_compte?: string | null
          pieces?: Json | null
          prenom?: string | null
          quitus_date_expiration?: string | null
          quitus_fichier?: string | null
          rccm?: string | null
          statut?: string | null
        }
        Update: {
          banque?: string | null
          comptable_enregistre_le?: string | null
          comptable_enregistre_par?: string | null
          contact?: string | null
          contrat_fichier?: string | null
          controle_motif?: string | null
          controle_valide_le?: string | null
          controle_valide_par?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          email?: string | null
          id?: string
          incidents?: Json | null
          nif?: string | null
          nom?: string | null
          numero_compte?: string | null
          pieces?: Json | null
          prenom?: string | null
          quitus_date_expiration?: string | null
          quitus_fichier?: string | null
          rccm?: string | null
          statut?: string | null
        }
        Relationships: []
      }
      gapd_dossiers: {
        Row: {
          banque_beneficiaire: string | null
          banque_emettrice: string | null
          created_at: string
          controle_statut: string
          controle_valide_le: string | null
          controle_valide_par: string | null
          date_envoi_dg: string | null
          dg_code: string | null
          dg_signe_le: string | null
          dg_signe_par: string | null
          duree: number | null
          facture_sonap_ref: string | null
          id: string
          institution_beneficiaire: string | null
          lettre_statut: string | null
          montant: number | null
          numero_compte: string | null
          piece_jointe: string | null
          quantite_litres: number | null
          quantite_mise_a_disposition_cumulee: number | null
          ref: string | null
          statut: string | null
          taux_pct: number | null
          titulaire_compte: string | null
          type_produit: string | null
        }
        ComputedFields: never
        Insert: {
          banque_beneficiaire?: string | null
          banque_emettrice?: string | null
          created_at?: string
          controle_statut?: string
          controle_valide_le?: string | null
          controle_valide_par?: string | null
          date_envoi_dg?: string | null
          dg_code?: string | null
          dg_signe_le?: string | null
          dg_signe_par?: string | null
          duree?: number | null
          facture_sonap_ref?: string | null
          id?: string
          institution_beneficiaire?: string | null
          lettre_statut?: string | null
          montant?: number | null
          numero_compte?: string | null
          piece_jointe?: string | null
          quantite_litres?: number | null
          quantite_mise_a_disposition_cumulee?: number | null
          ref?: string | null
          statut?: string | null
          taux_pct?: number | null
          titulaire_compte?: string | null
          type_produit?: string | null
        }
        Update: {
          banque_beneficiaire?: string | null
          banque_emettrice?: string | null
          created_at?: string
          controle_statut?: string
          controle_valide_le?: string | null
          controle_valide_par?: string | null
          date_envoi_dg?: string | null
          dg_code?: string | null
          dg_signe_le?: string | null
          dg_signe_par?: string | null
          duree?: number | null
          facture_sonap_ref?: string | null
          id?: string
          institution_beneficiaire?: string | null
          lettre_statut?: string | null
          montant?: number | null
          numero_compte?: string | null
          piece_jointe?: string | null
          quantite_litres?: number | null
          quantite_mise_a_disposition_cumulee?: number | null
          ref?: string | null
          statut?: string | null
          taux_pct?: number | null
          titulaire_compte?: string | null
          type_produit?: string | null
        }
        Relationships: []
      }
      intentions_commande: {
        Row: {
          created_at: string
          cree_par: string | null
          date_creation: string | null
          date_enregistrement: string | null
          date_envoi_sonap: string | null
          date_reponse_sonap: string | null
          dg_motif: string | null
          dg_valide_le: string | null
          dg_valide_par: string | null
          document_sonap: string | null
          enregistre_par: string | null
          envoi_confirme: boolean | null
          filiale: string | null
          id: string
          justification: string | null
          produit: string | null
          quantite: number | null
          quantite_validee_sonap: number | null
          recue_le: string | null
          recue_par_dispatching_ref: string | null
          ref: string | null
          statut: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_enregistrement?: string | null
          date_envoi_sonap?: string | null
          date_reponse_sonap?: string | null
          dg_motif?: string | null
          dg_valide_le?: string | null
          dg_valide_par?: string | null
          document_sonap?: string | null
          enregistre_par?: string | null
          envoi_confirme?: boolean | null
          filiale?: string | null
          id?: string
          justification?: string | null
          produit?: string | null
          quantite?: number | null
          quantite_validee_sonap?: number | null
          recue_le?: string | null
          recue_par_dispatching_ref?: string | null
          ref?: string | null
          statut?: string | null
        }
        Update: {
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_enregistrement?: string | null
          date_envoi_sonap?: string | null
          date_reponse_sonap?: string | null
          dg_motif?: string | null
          dg_valide_le?: string | null
          dg_valide_par?: string | null
          document_sonap?: string | null
          enregistre_par?: string | null
          envoi_confirme?: boolean | null
          filiale?: string | null
          id?: string
          justification?: string | null
          produit?: string | null
          quantite?: number | null
          quantite_validee_sonap?: number | null
          recue_le?: string | null
          recue_par_dispatching_ref?: string | null
          ref?: string | null
          statut?: string | null
        }
        Relationships: []
      }
      marches: {
        Row: {
          annee: number | null
          attributaire: string | null
          autorite_contractante: string | null
          created_at: string
          cree_par: string | null
          date_attribution: string | null
          date_creation: string | null
          depenses_totales: number | null
          finance_par: string | null
          id: string
          intitule: string | null
          montant_ht: number | null
          montant_paye: number | null
          numero_contrat: string | null
          observation: string | null
          paiements: Json | null
          preuve_document: string | null
          ref: string | null
          statut: string | null
          type: string | null
        }
        ComputedFields: never
        Insert: {
          annee?: number | null
          attributaire?: string | null
          autorite_contractante?: string | null
          created_at?: string
          cree_par?: string | null
          date_attribution?: string | null
          date_creation?: string | null
          depenses_totales?: number | null
          finance_par?: string | null
          id?: string
          intitule?: string | null
          montant_ht?: number | null
          montant_paye?: number | null
          numero_contrat?: string | null
          observation?: string | null
          paiements?: Json | null
          preuve_document?: string | null
          ref?: string | null
          statut?: string | null
          type?: string | null
        }
        Update: {
          annee?: number | null
          attributaire?: string | null
          autorite_contractante?: string | null
          created_at?: string
          cree_par?: string | null
          date_attribution?: string | null
          date_creation?: string | null
          depenses_totales?: number | null
          finance_par?: string | null
          id?: string
          intitule?: string | null
          montant_ht?: number | null
          montant_paye?: number | null
          numero_contrat?: string | null
          observation?: string | null
          paiements?: Json | null
          preuve_document?: string | null
          ref?: string | null
          statut?: string | null
          type?: string | null
        }
        Relationships: []
      }
      messages: {
        Row: {
          auteur: string | null
          auteur_id: string | null
          channel: string | null
          contenu: string | null
          created_at: string
          fichiers: Json | null
          id: string
          role_label: string | null
        }
        ComputedFields: never
        Insert: {
          auteur?: string | null
          auteur_id?: string | null
          channel?: string | null
          contenu?: string | null
          created_at?: string
          fichiers?: Json | null
          id?: string
          role_label?: string | null
        }
        Update: {
          auteur?: string | null
          auteur_id?: string | null
          channel?: string | null
          contenu?: string | null
          created_at?: string
          fichiers?: Json | null
          id?: string
          role_label?: string | null
        }
        Relationships: []
      }
      mouvements_stock: {
        Row: {
          created_at: string
          date: string | null
          filiale: string | null
          id: string
          produit: string | null
          quantite: number | null
          reference: string | null
          type: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date?: string | null
          filiale?: string | null
          id?: string
          produit?: string | null
          quantite?: number | null
          reference?: string | null
          type?: string | null
        }
        Update: {
          created_at?: string
          date?: string | null
          filiale?: string | null
          id?: string
          produit?: string | null
          quantite?: number | null
          reference?: string | null
          type?: string | null
        }
        Relationships: []
      }
      notes_service: {
        Row: {
          contenu: string | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          destinataires: Json | null
          filiale: string | null
          id: string
          ref: string | null
          titre: string | null
        }
        ComputedFields: never
        Insert: {
          contenu?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          destinataires?: Json | null
          filiale?: string | null
          id?: string
          ref?: string | null
          titre?: string | null
        }
        Update: {
          contenu?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          destinataires?: Json | null
          filiale?: string | null
          id?: string
          ref?: string | null
          titre?: string | null
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string
          created_at: string
          dedupe_key: string
          id: string
          processed_at: string | null
          profile_id: string
          read_at: string | null
          scope: string
          source_id: string | null
          source_table: string | null
          status: string
          title: string
          type: string
          view: string | null
        }
        Insert: {
          body: string
          created_at?: string
          dedupe_key: string
          id?: string
          processed_at?: string | null
          profile_id: string
          read_at?: string | null
          scope: string
          source_id?: string | null
          source_table?: string | null
          status?: string
          title: string
          type: string
          view?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          dedupe_key?: string
          id?: string
          processed_at?: string | null
          profile_id?: string
          read_at?: string | null
          scope?: string
          source_id?: string | null
          source_table?: string | null
          status?: string
          title?: string
          type?: string
          view?: string | null
        }
        Relationships: []
      }
      opportunites: {
        Row: {
          client: string | null
          created_at: string
          etape: string | null
          filiale: string | null
          id: string
          montant: number | null
          ref: string | null
          relance: string | null
          sans_reponse: boolean | null
          secteur: string | null
          transmis: boolean | null
        }
        ComputedFields: never
        Insert: {
          client?: string | null
          created_at?: string
          etape?: string | null
          filiale?: string | null
          id?: string
          montant?: number | null
          ref?: string | null
          relance?: string | null
          sans_reponse?: boolean | null
          secteur?: string | null
          transmis?: boolean | null
        }
        Update: {
          client?: string | null
          created_at?: string
          etape?: string | null
          filiale?: string | null
          id?: string
          montant?: number | null
          ref?: string | null
          relance?: string | null
          sans_reponse?: boolean | null
          secteur?: string | null
          transmis?: boolean | null
        }
        Relationships: []
      }
      ordres_virement: {
        Row: {
          banque_beneficiaire: string | null
          banque_emettrice: string | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          date_decaissement: string | null
          date_reception: string | null
          filiale: string | null
          fournisseur: string | null
          id: string
          montant: number | null
          numero_ordre: string | null
          preuve_physique: string | null
          ref: string | null
          statut: string | null
        }
        ComputedFields: never
        Insert: {
          banque_beneficiaire?: string | null
          banque_emettrice?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_decaissement?: string | null
          date_reception?: string | null
          filiale?: string | null
          fournisseur?: string | null
          id?: string
          montant?: number | null
          numero_ordre?: string | null
          preuve_physique?: string | null
          ref?: string | null
          statut?: string | null
        }
        Update: {
          banque_beneficiaire?: string | null
          banque_emettrice?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_decaissement?: string | null
          date_reception?: string | null
          filiale?: string | null
          fournisseur?: string | null
          id?: string
          montant?: number | null
          numero_ordre?: string | null
          preuve_physique?: string | null
          ref?: string | null
          statut?: string | null
        }
        Relationships: []
      }
      parametres_groupe: {
        Row: {
          cle: string | null
          created_at: string
          id: string
          valeur: string | null
        }
        ComputedFields: never
        Insert: {
          cle?: string | null
          created_at?: string
          id?: string
          valeur?: string | null
        }
        Update: {
          cle?: string | null
          created_at?: string
          id?: string
          valeur?: string | null
        }
        Relationships: []
      }
      parametres_rh: {
        Row: {
          cle: string | null
          created_at: string
          id: string
          valeur: string | null
        }
        ComputedFields: never
        Insert: {
          cle?: string | null
          created_at?: string
          id?: string
          valeur?: string | null
        }
        Update: {
          cle?: string | null
          created_at?: string
          id?: string
          valeur?: string | null
        }
        Relationships: []
      }
      performances: {
        Row: {
          commentaire: string | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          deduction_pct: number | null
          employe_nom: string | null
          employe_ref: string | null
          filiale: string | null
          id: string
          jours_absence: number | null
          jours_retard: number | null
          mois: string | null
          montant_deduction: number | null
          ref: string | null
        }
        ComputedFields: never
        Insert: {
          commentaire?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          deduction_pct?: number | null
          employe_nom?: string | null
          employe_ref?: string | null
          filiale?: string | null
          id?: string
          jours_absence?: number | null
          jours_retard?: number | null
          mois?: string | null
          montant_deduction?: number | null
          ref?: string | null
        }
        Update: {
          commentaire?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          deduction_pct?: number | null
          employe_nom?: string | null
          employe_ref?: string | null
          filiale?: string | null
          id?: string
          jours_absence?: number | null
          jours_retard?: number | null
          mois?: string | null
          montant_deduction?: number | null
          ref?: string | null
        }
        Relationships: []
      }
      pointages: {
        Row: {
          commentaire: string | null
          created_at: string
          cree_par: string | null
          date: string | null
          employe_nom: string | null
          employe_ref: string | null
          filiale: string | null
          id: string
          minutes_retard: number | null
          type: string | null
        }
        ComputedFields: never
        Insert: {
          commentaire?: string | null
          created_at?: string
          cree_par?: string | null
          date?: string | null
          employe_nom?: string | null
          employe_ref?: string | null
          filiale?: string | null
          id?: string
          minutes_retard?: number | null
          type?: string | null
        }
        Update: {
          commentaire?: string | null
          created_at?: string
          cree_par?: string | null
          date?: string | null
          employe_nom?: string | null
          employe_ref?: string | null
          filiale?: string | null
          id?: string
          minutes_retard?: number | null
          type?: string | null
        }
        Relationships: []
      }
      procedures_ao: {
        Row: {
          annee: number | null
          autorite_contractante: string | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          date_limite_soumission: string | null
          etapes: Json | null
          id: string
          intitule: string | null
          marche_ref: string | null
          preuve_achat_dao: string | null
          ref: string | null
          ref_ao: string | null
        }
        ComputedFields: never
        Insert: {
          annee?: number | null
          autorite_contractante?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_limite_soumission?: string | null
          etapes?: Json | null
          id?: string
          intitule?: string | null
          marche_ref?: string | null
          preuve_achat_dao?: string | null
          ref?: string | null
          ref_ao?: string | null
        }
        Update: {
          annee?: number | null
          autorite_contractante?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_limite_soumission?: string | null
          etapes?: Json | null
          id?: string
          intitule?: string | null
          marche_ref?: string | null
          preuve_achat_dao?: string | null
          ref?: string | null
          ref_ao?: string | null
        }
        Relationships: []
      }
      proces_verbaux: {
        Row: {
          contenu: string | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          date_reunion: string | null
          fichier: string | null
          filiale: string | null
          id: string
          participants: Json | null
          ref: string | null
          titre: string | null
        }
        ComputedFields: never
        Insert: {
          contenu?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_reunion?: string | null
          fichier?: string | null
          filiale?: string | null
          id?: string
          participants?: Json | null
          ref?: string | null
          titre?: string | null
        }
        Update: {
          contenu?: string | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_reunion?: string | null
          fichier?: string | null
          filiale?: string | null
          id?: string
          participants?: Json | null
          ref?: string | null
          titre?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          actif: boolean | null
          created_at: string
          department: string | null
          employee_id: string | null
          email: string | null
          full_name: string | null
          id: string
          manager_id: string | null
          position_level: string
          position_code: string | null
          role: string | null
          scope: string | null
        }
        ComputedFields: never
        Insert: {
          actif?: boolean | null
          created_at?: string
          department?: string | null
          employee_id?: string | null
          email?: string | null
          full_name?: string | null
          id: string
          manager_id?: string | null
          position_level?: string
          position_code?: string | null
          role?: string | null
          scope?: string | null
        }
        Update: {
          actif?: boolean | null
          created_at?: string
          department?: string | null
          employee_id?: string | null
          email?: string | null
          full_name?: string | null
          id?: string
          manager_id?: string | null
          position_level?: string
          position_code?: string | null
          role?: string | null
          scope?: string | null
        }
        Relationships: []
      }
      projets_extension: {
        Row: {
          budget_previsionnel: number | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          date_debut: string | null
          date_fin_prevue: string | null
          description: string | null
          filiale: string | null
          id: string
          nom: string | null
          phases: Json | null
          ref: string | null
          statut: string | null
        }
        ComputedFields: never
        Insert: {
          budget_previsionnel?: number | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_debut?: string | null
          date_fin_prevue?: string | null
          description?: string | null
          filiale?: string | null
          id?: string
          nom?: string | null
          phases?: Json | null
          ref?: string | null
          statut?: string | null
        }
        Update: {
          budget_previsionnel?: number | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          date_debut?: string | null
          date_fin_prevue?: string | null
          description?: string | null
          filiale?: string | null
          id?: string
          nom?: string | null
          phases?: Json | null
          ref?: string | null
          statut?: string | null
        }
        Relationships: []
      }
      rapprochements_bancaires: {
        Row: {
          controle_verifie_le: string | null
          controle_verifie_par: string | null
          created_at: string
          cree_par: string | null
          date_chargement: string | null
          filiale: string | null
          grand_livre_fichier: string | null
          id: string
          observations: string | null
          periode: string | null
          ref: string | null
          statut: string | null
        }
        ComputedFields: never
        Insert: {
          controle_verifie_le?: string | null
          controle_verifie_par?: string | null
          created_at?: string
          cree_par?: string | null
          date_chargement?: string | null
          filiale?: string | null
          grand_livre_fichier?: string | null
          id?: string
          observations?: string | null
          periode?: string | null
          ref?: string | null
          statut?: string | null
        }
        Update: {
          controle_verifie_le?: string | null
          controle_verifie_par?: string | null
          created_at?: string
          cree_par?: string | null
          date_chargement?: string | null
          filiale?: string | null
          grand_livre_fichier?: string | null
          id?: string
          observations?: string | null
          periode?: string | null
          ref?: string | null
          statut?: string | null
        }
        Relationships: []
      }
      rapprochements_stock_physique: {
        Row: {
          commentaire: string | null
          constate_par: string | null
          created_at: string
          date: string | null
          id: string
          produit: string | null
          stock_physique: number | null
          stock_systeme: number | null
        }
        ComputedFields: never
        Insert: {
          commentaire?: string | null
          constate_par?: string | null
          created_at?: string
          date?: string | null
          id?: string
          produit?: string | null
          stock_physique?: number | null
          stock_systeme?: number | null
        }
        Update: {
          commentaire?: string | null
          constate_par?: string | null
          created_at?: string
          date?: string | null
          id?: string
          produit?: string | null
          stock_physique?: number | null
          stock_systeme?: number | null
        }
        Relationships: []
      }
      risques: {
        Row: {
          anomalies_liees: Json | null
          created_at: string
          cree_par: string | null
          date_creation: string | null
          description: string | null
          filiale: string | null
          id: string
          impact: string | null
          probabilite: string | null
          processus: string | null
          ref: string | null
          type: string | null
        }
        ComputedFields: never
        Insert: {
          anomalies_liees?: Json | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          description?: string | null
          filiale?: string | null
          id?: string
          impact?: string | null
          probabilite?: string | null
          processus?: string | null
          ref?: string | null
          type?: string | null
        }
        Update: {
          anomalies_liees?: Json | null
          created_at?: string
          cree_par?: string | null
          date_creation?: string | null
          description?: string | null
          filiale?: string | null
          id?: string
          impact?: string | null
          probabilite?: string | null
          processus?: string | null
          ref?: string | null
          type?: string | null
        }
        Relationships: []
      }
      stock_carburant: {
        Row: {
          created_at: string
          essence: number | null
          gasoil: number | null
          id: string
          ref: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          essence?: number | null
          gasoil?: number | null
          id?: string
          ref?: string | null
        }
        Update: {
          created_at?: string
          essence?: number | null
          gasoil?: number | null
          id?: string
          ref?: string | null
        }
        Relationships: []
      }
      tarifs_transport: {
        Row: {
          ancien_prix_gnf_litre: number | null
          created_at: string
          depot_origine: string | null
          destination: string | null
          id: string
          prix_gnf_litre: number | null
        }
        ComputedFields: never
        Insert: {
          ancien_prix_gnf_litre?: number | null
          created_at?: string
          depot_origine?: string | null
          destination?: string | null
          id?: string
          prix_gnf_litre?: number | null
        }
        Update: {
          ancien_prix_gnf_litre?: number | null
          created_at?: string
          depot_origine?: string | null
          destination?: string | null
          id?: string
          prix_gnf_litre?: number | null
        }
        Relationships: []
      }
      workflow_approvals: {
        Row: {
          comment: string | null
          created_at: string
          decided_by: string
          decided_by_name: string | null
          decided_by_role: string
          decision: string
          id: string
          record_id: string
          record_ref: string | null
          stage: string
          table_name: string
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          decided_by: string
          decided_by_name?: string | null
          decided_by_role: string
          decision: string
          id?: string
          record_id: string
          record_ref?: string | null
          stage: string
          table_name: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          decided_by?: string
          decided_by_name?: string | null
          decided_by_role?: string
          decision?: string
          id?: string
          record_id?: string
          record_ref?: string | null
          stage?: string
          table_name?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      marquer_appels_manques_lus: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      current_app_role: { Args: Record<PropertyKey, never>; Returns: string }
      signaler_paiement_creance: {
        Args: { p_montant: number; p_preuve: string; p_ref: string }
        Returns: Json
      }
      confirmer_encaissement_creance: {
        Args: { p_recu_banque: string; p_ref: string }
        Returns: Json
      }
      marquer_facture_client_imprimee: {
        Args: { p_ref: string }
        Returns: Json
      }
      has_app_role: { Args: { allowed_roles: string[] }; Returns: boolean }
      traiter_gapd_controle: {
        Args: { p_decision: string; p_ref: string }
        Returns: Json
      }
      creer_notifications_ordre_dg: {
        Args: { p_order_id: string; p_roles: string[]; p_view: string }
        Returns: number
      }
      traiter_notification_ordre_dg: {
        Args: { p_notification_id: string }
        Returns: Json
      }
      traiter_notification_persistante: {
        Args: { p_notification_id: string }
        Returns: Json
      }
      resoudre_modification_employe: {
        Args: {
          p_comment?: string | null
          p_decision: string
          p_employe_id: string
          p_stage: string
        }
        Returns: Json
      }
      autoriser_paiement_partiel_atomique: {
        Args: {
          p_directive: string
          p_id: string
          p_pct: number
        }
        Returns: Json
      }
      record_workflow_approval: {
        Args: {
          p_comment?: string
          p_decision: string
          p_record_id: string
          p_stage: string
          p_table_name: string
        }
        Returns: Json
      }
      soumettre_modification_employe: {
        Args: {
          p_employe_id: string
          p_modifications: Json
        }
        Returns: Json
      }
      creer_facture_transport_atomique: {
        Args: {
          p_autorisation: Json
          p_facture: Json
        }
        Returns: Json
      }
      creer_facture_transport_consolidee: {
        Args: {
          p_autorisation: Json
          p_bls: Json
          p_facture: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
