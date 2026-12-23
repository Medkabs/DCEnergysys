# Manuel d’utilisation détaillé — DC Energy
mk
Document de référence pour chaque rôle de l’application CRM DC Energy (interface en français, données Supabase).

---

## A. Principes généraux

### A.1 Connexion et profil

1. Ouvrez l’application DC Energy et connectez-vous avec l’e-mail / mot de passe fournis.
2. Votre **rôle** (DG, Comptable, Opérations…) et votre **niveau** (directeur / employé / spécialiste / exécutif) définissent les menus visibles.
3. Si le mot de passe est oublié : circuit de demande (RH / Admin selon l’organisation) → écran *Demandes de mot de passe*.

### A.2 Interface

| Élément | Utilité |
|--------|---------|
| Onglets du haut | Raccourcis métier du rôle |
| Menu **+** | Tous les modules autorisés |
| Loupe | Recherche globale (référence, client, marché…) |
| **?** Aide | Checklist « Premiers pas » + visite guidée du rôle |
| Messagerie | Échanges internes |
| Téléphone (appels) | Appel vocal / vidéo, individuel ou **de groupe** (voir A.6) |
| Cloche | Alertes / dossiers en retard |
| Paramètres | Préférences, mot de passe, (selon rôle) configuration métier |
| **Mon RH** | Espace personnel (congés / informations) |

### A.3 Directeur vs employé

Dans Achats, Commercial, Opérations, Comptabilité, RH, Projets & Marchés et Secrétariat général :

- **Directeur** : vue sur tout le département, actions de structure, menus réservés (exports, créations structurantes, etc.).
- **Employé** : ses dossiers / file commune non assignée ; pas les exports ni les créations réservées au directeur.

### A.4 Circuit type (exemple)

Expression de besoin → Achats → (Contrôle Interne) → (DG / DGA) → Comptabilité / paiement → exécution Opérations (dont **Transit**) selon le cas.

### A.5 Aide in-app

- **Première connexion** : visite guidée automatique adaptée au rôle.
- Ensuite : icône **?** → checklist et *Relancer la visite guidée*.
- **Paramètres** → *Relancer le guide de mon rôle*.

### A.6 Appels vocaux, vidéo et de groupe

- **Lancer un appel** : bouton **téléphone** de la barre du haut → cocher une personne (appel direct) ou plusieurs (appel de groupe) → *Appel vocal* ou *Appel vidéo*. Depuis la **Messagerie**, les boutons *Appeler* / *Vidéo* de l'en-tête de conversation appellent la personne ou tout le groupe.
- **Recevoir** : une alerte sonore apparaît en haut de l'écran → *Répondre* (vert) ou *Refuser* (rouge). Si vous n'étiez pas connecté, un message « Appel lancé par… » reste dans la Messagerie.
- **Pendant l'appel** : couper le micro, couper la caméra, **ajouter quelqu'un** à l'appel en cours (il devient un appel de groupe), raccrocher. Un appel individuel se termine quand l'autre raccroche.
- Prérequis : navigateur récent, **accès https**, autorisation micro (et caméra). Les appels passent poste à poste ; sur des réseaux d'entreprise très restrictifs un serveur TURN peut être nécessaire (variables `VITE_TURN_URL`, `VITE_TURN_USER`, `VITE_TURN_CREDENTIAL`).

### A.7 « Ordre DG » — décisions du DG / DGA visibles de tous

Toute action métier faite par le DG ou le DGA (validation, décision, création, modification) est marquée **Ordre DG** :

- un **bandeau** s'affiche aux rôles concernés (« Ordre de la Direction Générale »), avec bouton **Pris en compte** ;
- un **message privé** et une **alerte** sont envoyés aux rôles de la direction concernée ;
- l'écran **Ordres DG** (menu Décisions du DG, et alertes des autres rôles) liste tous les ordres, qui les a vus et à quel écran ils renvoient.

Ainsi, si l'équipe est très occupée, elle sait que l'action est déjà engagée par la Direction Générale.

---

## B. Directeur Général (DG)

### Mission

Décider **et pouvoir agir dans tous les rôles** : tout ce que les autres rôles peuvent faire, le DG peut le faire (pour ne jamais bloquer un dossier si l'équipe est occupée). Chaque action du DG est affichée comme **Ordre DG** aux autres rôles (voir A.7).

### Barre de navigation

- **Onglets** : BOARD, Décisions, Commandes, Caisse.
- **Un menu par direction** (Achats, Comptabilité, Contrôle, Commercial, Opérations — dont Transit —, Projets & Marchés, Secrétariat, RH) : cliquer sur la direction ouvre ses écrans complets. Ces accès remplacent l'ancien contenu du menu **+**, qui ne garde que les modules propres à la DG.

### Menus principaux

- **Décisions** : demandes d'achat, autorisations de paiement, décaissements, **sorties d'argent à valider (après visa du Contrôle)**, fournisseurs au-dessus du seuil, SONAP, commandes clients, suppressions, approvisionnements de caisse
- **Ordres DG** : journal des ordres émis et accusés de réception
- **Paramètres DC Energy**, Audit / Procédures, Mon RH

### Procédures détaillées

**1. Valider une demande d'achat** — Décisions → *Demandes d'achat à confirmer* → Examiner → Confirmer ou Rejeter (motif).

**2. Autoriser un paiement / un décaissement** — arrive **après** le visa du Contrôle Interne (voir F, « Sorties d'argent »). Le DG ne peut pas remplacer le visa du Contrôle (séparation des tâches).

**3. Commande client** — *Commandes clients à valider*, ou la direction **Commercial** pour agir directement.

**4. Projets & Marchés / Transit** — menus **Projets & Marchés** et **Opérations → Transit** : le DG peut suivre et, si nécessaire, agir (marquer *Chargé*, avancer une étape…). L'action est alors signalée « Ordre DG ».

**5. RH** — valider dossiers, contrats et congés ; accès complet à la direction RH.

### Limites

Le **visa du Contrôle Interne** reste réservé au Contrôle (le DG/DGA peut tout faire ailleurs). Le mot de passe et la double authentification d'un autre utilisateur restent hors périmètre.

---

## C. Directeur Général Adjoint (DGA)

### Mission

Même périmètre de **décision** et de **consultation** que le DG.

### Différence avec le DG

Mêmes accès à tous les rôles et mêmes onglets par direction. Pas de groupe **Administration / Paramètres DC Energy** globaux (paramètres du compte uniquement).

### Menus

BOARD, Décisions (dont sorties d'argent à valider), Commandes, Caisse, **menus par direction**, Ordres DG, Mon RH.

---

## D. Administrateur

### Mission

Comptes, hiérarchie, configuration de l’application, support.

### À faire

1. **Gérer les comptes et la hiérarchie** — créer un utilisateur, lui attribuer un rôle, une direction, un niveau (directeur / employé / spécialiste), un manager si besoin.
2. **Demandes de mot de passe** — traiter les demandes de réinitialisation.
3. **Paramètres et configuration** — seuils (engagement, validation fournisseur…), délais d’alerte métier ; les changements sensibles passent souvent par un circuit de validation (CI / DG / DGA).
4. Raccourcis de saisie / support : profils clients, fournisseurs, nouvelle commande, intentions SONAP, sélection fournisseur Achats.

### Bonnes pratiques

Ne pas utiliser le compte administrateur pour le travail métier quotidien ; privilégier des comptes nominatifs par direction.

---

## E. Direction des Achats

### Directeur Achats

Pilotage de l’équipe, vision de toutes les DA du service, accès aux **exports Excel** et aux **DA supprimées**, validation de la structure et des paramètres Achats (selon droits).

### Employé Achats

Ses demandes et consultations ; menus filtrés (pas d’export complet ni d’historique des suppressions).

### Menus

- Pilotage : tableau de bord, pilotage équipe / mes dossiers, demandes d’achat
- Achats : expression de besoin, décaissement, locaux, internationaux, bons de commande, factures à fournir (retour Comptabilité), historique, fournisseurs, contrats fournisseurs
- Achats internationaux : fournisseurs, recherches de prix, commandes & expéditions, factures, base de prix
- Impression, Paramètres compte

### Parcours détaillé — demande d’achat locale

1. Saisir ou recevoir une *Expression de besoin*.
2. Ouvrir *Demandes d'achat* ou *Achats locaux*.
3. Lancer / suivre la consultation fournisseurs ; retenir une offre.
4. Si le montant dépasse le seuil de validation fournisseur → passage Contrôle Interne puis DG.
5. Émettre / suivre le bon de commande.
6. Répondre aux *Factures à fournir* si la Comptabilité renvoie le dossier.
7. Utiliser *Décaissement* lorsque le circuit le demande.

### Achats internationaux

Enchaîner : fournisseurs internationaux → recherches de prix → commandes & expéditions → factures reçues → base de prix (avec étapes de visa CI selon le paramétrage).

### Pilotage

*Pilotage équipe / mes dossiers* : retards, files, bascule directeur (tout le département) vs employé (mes dossiers).

---

## F. Comptabilité (Comptable / Chef Comptable)

### Chef Comptable (niveau directeur)

Accès supplémentaire notamment à :

- Reporting financier
- Structure des prix
- Restes à payer (directives DG)
- Garanties carburant / proformas & passifs
- Exports Excel
- Décaissements supprimés

### Comptable (employé)

Autorisations de paiement, caisse, banque, facturation opérationnelle, import Excel / rapprochement — sans les menus sensibles listés ci-dessus.

### Menus

- Pilotage : tableau de bord, file, AP, expressions Projets & Marchés
- Caisse : solde & journal, approvisionnements
- Achats liés : EB, décaissement, à confirmer / à exécuter
- Trésorerie : restes à payer, factures fournisseurs, paiements exécutés, position de trésorerie
- Clients : BC chargés, factures clients, recouvrement (consultation), seuil de créance, profils
- Banque : chèques fournisseurs, ordres de virement, chèques clients, **Import Excel / Rapprochement**
- Frais financiers : GAPD, structure des prix, garanties, reporting
- Factures structure : transport, SONAP, prévisions, décade douane, DA douane
- Fournisseurs à enregistrer, Exports, Impression

### Parcours — Autorisation de paiement

1. Ouvrir *Autorisations de paiement*.
2. Vérifier la conformité du dossier (montant, pièces, circuit).
3. Confirmer, renvoyer au Contrôle Interne, ou faire remonter selon le cas.
4. Si le montant dépasse le plafond employé (paramètre), seul le Chef Comptable confirme.

### Sorties d'argent — circuit obligatoire

**Toute sortie d'argent** (paiement, décaissement, sortie de caisse) suit : **Comptable → Contrôle Interne → DG/DGA**.

1. Le Comptable prépare la sortie (écran *Sorties d'argent — validation* ; bouton « − Sortie (à valider) » en Caisse ; *Décaisser* en Banque).
2. Le **Contrôle** vise (menu *Sorties d'argent à vérifier*) ou refuse avec motif.
3. Le **DG/DGA** valide (*Sorties d'argent à valider*) — impossible avant le visa du Contrôle.
4. Seulement alors le Comptable peut exécuter (le solde caisse / banque ne bouge pas avant).
5. En cas de refus, le Comptable corrige et **resoumet**.

### Caisse

1. *Caisse — solde & journal* : consulter et enregistrer les mouvements.
2. *Demandes d'approvisionnement* : créer / suivre ; la DG peut autoriser ; le CI contrôle.

### Banque

- Chèques fournisseurs et ordres de virement : faire évoluer le statut jusqu’à **décaissé**.
- Chèques clients : jusqu’à **encaissé**.

### Import Excel / Rapprochement (détail)

1. Aller dans **Banque et Caisse** → *Import Excel / Rapprochement*  
   (également accessible via l’onglet **Caisse**).
2. Cliquer **Importer Excel / CSV**.
3. Renseigner la **période** et l’**origine** du fichier :
   - Sage
   - Extrait bancaire
   - Autre logiciel comptable
   - Fichier préparé manuellement
4. Cliquer la zone **« Cliquer ici pour ajouter le fichier »** et choisir un `.xlsx`, `.xls` ou `.csv`.
5. L’application reconnaît notamment les colonnes : Date, Libellé, N° pièce / Réf., Compte, Tiers, Débit, Crédit (ou Montant).
6. Appariement automatique avec les mouvements de l’app :
   - chèques fournisseurs / clients décaissés ou encaissés
   - ordres de virement décaissés
   - paiements au statut **payée**
   - encaissements sur créances
   - mouvements de caisse
7. Critères de rapprochement : montant, date (± 7 jours), référence et tiers.
8. Revoir les onglets **Matchés**, **Absents app**, **Absents fichier**.
9. Ajouter des observations si besoin, puis **Enregistrer & envoyer au CI**.
10. Utiliser **Modèle Excel** pour un fichier modèle de colonnes.
11. Dans l’historique : **Détail** d’un import, export des écarts, suivi du statut (attente CI / validé / rejeté).

### Autres tâches fréquentes

- Consulter les **BC chargés par le transitaire** pour enchaîner la facturation client.
- Traiter les commandes en **seuil de créance**.
- Gérer GAPD, factures SONAP / transport / douane selon le périmètre de l’équipe.
- Traiter les **Expressions — Projets & Marchés** (file dédiée).

---

## G. Contrôle Interne

### Mission

Visa, conformité et respect de la **séparation des tâches** : ne pas valider un dossier que l’on a soi-même créé.

### Menus

- File unique — dossiers à vérifier ; Dossier 360° / recherche
- Ventes du mois & soldes
- Contrôle des caisses ; approvisionnements de caisse
- Achats / décaissements à vérifier ; fournisseur au-dessus du seuil
- Achats internationaux (à vérifier, prix, fournisseurs, commandes, factures, base, suppressions)
- Contrôle : AP, DA, anomalies, cartographie des risques, évaluation fournisseurs/transporteurs, contrats, dossiers RH, congés, seuils de créance, BC carburant à viser, **rapprochements bancaires**, modifications après coup, investigations
- Supervision Comptabilité : chèques & virements, GAPD (consultation)
- Anti-fraude carburant : pilotage, stock temps réel, audit stock
- Audit : conformité, échantillonnage, ségrégation des fonctions, journal

### Contrôles typiques

| Sujet | Écran |
|------|--------|
| AP / DA | Vues Contrôle dédiées / file unique |
| Décaissements | Décaissements à vérifier |
| Fournisseur > seuil | Sélection fournisseur à valider |
| Seuils créance | Dépassements de seuil |
| BC carburant | Bons de commande à viser |
| Contrats / RH / congés | Menus Contrôle correspondants |
| Import Excel Comptabilité | *Rapprochements bancaires à valider* → Détail → Valider ou Rejeter (motif) |
| Anomalies | Signaler + suivre |
| Stock | Pilotage anti-fraude + audit & rapprochement |
| Audit | Conformité, échantillonnage, ségrégation, journal |

### Dossier 360°

Rechercher un dossier par référence pour une vision transverse (achats, paiements, ventes, etc.).

---

## H. Commercial & Marketing

### Directeur Commercial

Accès aux **campagnes**, **contenus & communication**, **exports**, et pilotage de tout le portefeuille du service.

### Employé Commercial

Son portefeuille / opportunités assignées ; pas les menus marketing / export réservés.

### Menus

- Pilotage : tableau de bord, portefeuille, opportunités
- Commercial : prospects & clients, devis & offres, contrats, commandes, nouvelle commande
- Clients : BC chargés, profils, encaissements / recouvrement
- Marketing (directeur) : campagnes, contenus
- Stock en consultation, expression de besoin, décaissement, exports, impression

### Paramètres par client (seuils d'engagement)

Dans **Comptes clients**, le bouton **Paramètres** de chaque client règle ses propres seuils (engagement, validation DG, contrôle, comptabilité…). Si un client n'a pas de valeur propre, la configuration globale s'applique ; le seuil d'engagement n'est appliqué qu'aux clients qui en ont un.

### Parcours vente carburant (schéma)

1. Qualifier un **prospect** ou ouvrir un **profil client**.
2. Établir **devis & offres**.
3. Créer une **nouvelle commande client**. Si le client n’a pas encore de profil, choisir **Nouveau client**, renseigner ses coordonnées et son seuil de créance, puis créer et sélectionner la fiche avant d’enregistrer la commande.
4. La commande suit le circuit : Commercial → (Comptabilité si seuil de créance) → Opérations → Contrôle Interne → DG/DGA selon les étapes.
5. Après chargement Transitaire : les **BC chargés** sont visibles ; facturation / recouvrement avec la Comptabilité.
   Une nouvelle commande carburant pour ce client reste bloquée tant que le reliquat précédent n'est pas affecté à une citerne et que toutes les citernes de la commande précédente ne sont pas marquées **Chargé** (ou un statut ultérieur).
6. Gérer les **contrats** clients (signature DG si requis).

---

## I. Opérations

### Directeur Opérations

Pilotage de toutes les prises en charge du service ; **exports** ; paramètres Ops (SLA, alertes stock).

### Employé Opérations

Ses prises en charge et dossiers en cours.

### Menus

- Commandes à prendre en charge ; pilotage équipe
- Traitement : commandes en cours, BL, suivi BL, journal des enlèvements
- Stock : gestion de stock, intentions de commande SONAP
- Expression de besoin, décaissement, exports, impression

### Parcours

1. *Commandes à prendre en charge* — prendre le dossier.
2. *Commandes en cours* — traitement opérationnel.
3. *Bons de livraison (BL)* et *Suivi BL*.
4. *Journal des enlèvements*.
5. *Gestion de stock* et *Intentions de commande* (peuvent remonter à la DG pour validation).

### Menu Transit (ex-rôle Transitaire)

Le rôle **Transitaire** est rattaché aux **Opérations** : le menu/onglet **Transit** regroupe tableau de bord, file chargements / SLA, *Bons à charger* et *Bons déjà chargés*. Voir la section M.

---

## J. Projets & Marchés

### Directeur Projets & Marchés

- Créer un **marché** et un **projet**
- Appliquer le **modèle de phases** (études → autorisations & marchés → travaux → réception)
- **Assigner** un responsable
- Suivre la **rentabilité** des AO
- Structurer (ajouter / retirer phases et étapes)

### Employé Projets & Marchés

- Cocher les **étapes** terminées
- Faire avancer l’**avancement** des phases
- Suivre marchés, AO et documents
- **Ne peut pas** créer marché/projet ni restructurer les phases

### Menus

- Pilotage AO / échéances, activité
- Marchés : registre, nouveau marché (directeur), procédures AO, dossiers AO, documents admin
- Contrats PM, rentabilité AO (directeur)
- Projets : suivi (étapes), nouveau projet (directeur)
- Recherches de prix / base de prix (intl), expression de besoin, décaissement, impression

### Projets (étapes) — détail

1. Ouvrir *Suivi projets (étapes)*.
2. Filtrer : Actifs / En retard / Terminés / Tous ; bascule « Mes / assignés » vs tout le département (directeur / consultation).
3. Cliquer **Suivre** : phases, cases à cocher, dates, budget / coûts engagés.
4. L’avancement % se calcule à partir des étapes cochées ; le statut passe planification / en cours / terminé.
5. Directeur : *Nouveau projet* (nom, budget, dates, statut prospect/planification/en cours, responsable, modèle de phases).

### Appels d’offre

1. *Gestion des appels d'offre* — procédure de l’achat du DAO au paiement.
2. *Préparation des appels d'offre* — dossier pièce à pièce, génération du dossier.
3. *Documents administratifs* — RCCM, quitus, attestations, alertes d’expiration.

### Marchés

Registre (AO / cotation / exceptionnel), montants, marges, restes à payer, financements inter-filiales, contrats liés.

---

## K. Secrétariat Général

### Directeur (Secrétaire Général)

Pilotage de la file ; **notes de service** (création) selon les droits directeur.

### Employé SG

Courrier, archives, impressions opérationnelles.

### Menus

- File impressions / courrier, activité
- Archives, nouvelle archive, classeur intelligent
- Courrier, nouveau courrier
- Procès-verbaux, nouveau PV
- Demandes d’impression, historique
- Notes de service / nouvelle note (directeur)
- Expression de besoin, Paramètres compte

### Parcours type

1. Consulter la **file** du jour (impressions prioritaires, courrier).
2. Enregistrer ou traiter un **courrier**.
3. Classer en **archives** / utiliser le classeur intelligent.
4. Rédiger un **PV** de réunion si besoin.
5. Traiter les **demandes d’impression** des directions.
6. Diffuser une **note de service** (niveau directeur).

---

## L. Ressources Humaines

### Directeur RH

+ **Paie**, **paramètres RH**, **rapports RH**.

### Employé RH

Dossiers, congés, pointage, recrutement opérationnel — sans paie / paramètres / rapports réservés.

### Menus

- Pilotage, alertes contrats & essais, rapports (directeur)
- Employés : effectifs, dossiers, nouveau dossier, documents
- Recrutement : candidats & pipeline, onboarding
- Contrats de travail
- Congés & absences, demandes de congé
- Pointage
- Demandes de mot de passe
- Performance
- Paie & paramètres (directeur)
- Expression de besoin, impression, Mon RH

### Parcours

1. *Nouveau dossier employé* → circuit de validation CI / DG selon les règles.
2. Gérer les **contrats de travail** et leurs renouvellements / fins.
3. Traiter les **congés** (file RH, puis visas CI / DG).
4. Surveiller les **alertes** fins de contrat / période d’essai.
5. Suivre **recrutement** et **onboarding**.
6. Saisir le **pointage** et les éléments de **performance**.
7. Directeur : lancer la **paie** et ajuster les **paramètres RH**.

---

## M. Transit (Opérations)

### Contrainte d’affichage

**Aucun montant** n’est affiché sur les écrans Transit. Les anciens comptes « Transitaire » sont automatiquement ouverts comme **Opérations**.

### Menus

- Tableau de bord, file chargements / SLA
- Bons à charger, bons déjà chargés
- Expression de besoin, Paramètres compte

### Procédure de chargement (pas à pas)

1. Ouvrir *File chargements / SLA* pour voir les volumes et retards (SLA heures / alerte jours).
2. Aller dans *Bons à charger*.
3. Pour chaque citerne / bon :
   - contrôler client, produit, quantité, destination ;
   - saisir le **N° BL papier**, la **plaque**, le **chauffeur**, le **téléphone** (tous obligatoires) ;
   - éventuellement *Réutiliser plaque / chauffeur* du dernier chargement.
4. Cliquer **Chargé**.
5. Le statut passe **en route** ; une sortie de stock peut être enregistrée ; le dossier devient visible Comptabilité / Commercial.
6. Consulter *Bons déjà chargés* pour l’historique (en route / livré).
7. La **livraison** finale reste du ressort des **Opérations**.

### Paramètres utiles (via configuration métier)

- SLA de chargement (heures)
- Alerte d’attente (jours)
- Blocage des BL en doublon (oui / non)

---

## N. Annexes

### N.1 Où ajouter un fichier Excel de rapprochement (Comptabilité)

1. Se connecter en **Comptable** ou **Chef Comptable**.
2. Menu **Banque et Caisse** → *Import Excel / Rapprochement*  
   (ou onglet **Caisse** → même écran).
3. Bouton **Importer Excel / CSV**.
4. Zone **« Cliquer ici pour ajouter le fichier »** — c’est là que le fichier est choisi.
5. Après analyse : **Enregistrer & envoyer au CI**.
6. Le fichier reste attaché à la ligne d’historique (colonne **Fichier**).

### N.2 Formats et origines acceptés

- Extensions : `.xlsx`, `.xls`, `.csv`
- Origines : Sage, extrait bancaire, autre logiciel comptable, fichier manuel
- Colonnes souples (en-têtes reconnus même avec accents / synonymes)

### N.3 Migrations techniques liées (administrateurs système)

- Colonnes d’assignation des projets PM (`assigne_a`, `assigne_a_id`)
- Colonnes `lignes`, `resume`, `source` sur `rapprochements_bancaires` pour l’import Excel

- `20261207220000_dg_assigned_stage_access.sql` : droits RLS du DG/DGA sur les dossiers en `attente_dg` / `attente_dg_final`, et push pour décaissements / intentions.
- `20261207190000_parametres_sorties_ordres.sql` : droits d'écriture des paramètres partagés `ordres_dg` (Ordres DG), `visas_sorties` (visas Contrôle/DG des sorties d'argent) et `clients_parametres` (seuils par client). **Obligatoire** pour que le Contrôle puisse viser les sorties et que les seuils par client s'enregistrent.

Appliquer les fichiers SQL correspondants dans `supabase/migrations/` avant d’utiliser ces fonctions en production.

### N.4 Support

| Besoin | Où |
|--------|-----|
| Tutoriel / checklist | Icône **?** (Aide) |
| Relancer le guide | Aide ou Paramètres → *Relancer le guide de mon rôle* |
| Mot de passe | Paramètres → préférences / changer le mot de passe |
| Impression | *Demande d'impression* |
| Infos personnelles / congés | *Mon RH* |
| Recherche d’un dossier | Loupe (header) |
| Comptes utilisateurs | Administrateur → *Gérer les comptes* |

---

*Fin du manuel — DC Energy CRM.*
