# DC Energy — porting guide (vanilla HTML/JS reference → React + TypeScript)

You are porting part of a 21k-line single-file vanilla JS management tool (used by 4 subsidiaries of a
group) into a **standalone React app for the DC Energy subsidiary only** (fuel distribution, Guinea, GNF).

- Reference (base64 images stripped): `/Users/mohamedkaba/Desktop/Doumbs/.ref/slim.html` — READ-ONLY.
- Function index with line numbers: `/Users/mohamedkaba/Desktop/Doumbs/.ref/funcs.tsv`.
- Ownership manifest (which module ports which original function): `dc-energy/MANIFEST.md`.
- App root: `/Users/mohamedkaba/Desktop/Doumbs/dc-energy/` (own package.json, React 19, Vite, TS non-strict).
- **Only write inside `dc-energy/src/modules/<your module>/`.** Never edit core files, other modules, or
  anything outside `dc-energy/`. Other agents are working in parallel in the parent folder; do not touch it.
  If you believe a core helper is missing, implement a private helper inside your module instead.
- Do NOT run `npm install`. You may run `npx tsc -p tsconfig.json --noEmit` from `dc-energy/` to check your
  files (errors in other modules that are still being written are expected — only fix YOUR files).

## Scope rules (very important)
- Keep **every** functionality, workflow, status transition, validation, field, label, toast message,
  printable document and DB write of your functions — this is a faithful port, not a rewrite.
  User-facing text stays in French, identical to the original.
- **Exclude other companies.** `currentFiliale()` is always `"DC Energy"`. Keep only the DC Energy branch of
  any `if(currentFiliale()==="DC Energy")` / `isDCEnergy` / `filiale==="DC Energy"` condition and drop
  branches for "Doumb Multi-Services" (isDoumb, imprimerie, pro-forma, produits DMS, factures définitives),
  "Kourako Immo", "DMS Group Logistics" (flotte), and the "Groupe" view (`scope==="Groupe"`, dg__groupe,
  dgGroupeSurDCEnergy, multi-filiale switch). Functions listed under `EXCLU` in MANIFEST.md are not ported.
- Every DB row you insert keeps `filiale: FILIALE` when the original set a filiale.
- Fix obvious original bugs only if trivial; never drop behaviour.

## Core API (already written — import, don't re-implement)
```ts
import { DATA, commit, render, useData, scoped, currentFiliale, saveSetting } from "@/store/data";
//  DATA: same shape as the original DATA (DATA.demandes, DATA.paiements, DATA.clients (keyed by name), …)
//  commit()/render(): call after mutating DATA (original: render()). useData(): hook, returns DATA + re-renders.
//  scoped(arr): keeps DC Energy rows (original scoped()).  saveSetting(key, json): persist a setting.
import { currentRole, currentPerson, currentDirection, currentProfile, go, switchView, useSession, activeView } from "@/store/session";
//  ROLES[currentRole].person  -> currentPerson()
//  ROLES[currentRole].label/direction/roleBase/initials -> currentRole().label / .direction / .roleBase / .initials
//  activeView[currentRole]="x"; render();  -> go("x")   (view ids are the menu ids, see "View map" below)
//  currentProfile && currentProfile.id -> currentProfile()?.id
import { dbInsert, dbUpdate, dbDelete, dbSelect, dbUpsert, insertAvecRefUnique, nextRefFrais, invokeFunction, sb } from "@/lib/db";
//  Same signatures/semantics as the original (they toast on error). `sb` is null in local mode:
//  replace `if(sb && !ok)` with `if(!ok)`. sb.functions.invoke(name,{body}) -> invokeFunction(name, body).
//  Direct `sb.from(t).select()...` -> dbSelect(t, {eq:{col:val}, order:"col", ascending, limit, ilike:[col,pattern]}).
import { toast, openModal, closeModal, Modal, confirmDialog, confirmerSuppression, promptDialog, openErrorBanner } from "@/lib/ui";
import { uploadAttachment, PJ, pjLabelHtml, parsePJ, openPJ, printHtml, exportToExcel } from "@/lib/documents";
//  pjLabel(raw) in JSX -> <PJ value={raw}/>; in printable HTML strings -> pjLabelHtml(raw)
//  window.open + document.write(html) -> printHtml(fullHtmlString)
import { fmtGNF, fmtGNF2, fmtM, fmtLitres, parseLitres, parseMontant, montantEnLettres, numberToFrenchWords, nombreEnLettresGNF,
  uid, nextRef, makeInitials, dateDuJourFR, heureActuelleFR, todayISOGuinee, parseFrenchDateSort, parseFrenchDateObj, isoToFr,
  parseJsonArray, parseJsonObject, sumBy, countBy, escapeHtml, MOIS_FR } from "@/lib/format";
//  TODAY_ISO -> todayISOGuinee();  DATA.today is kept up to date (French long date).
import { CATEGORIES, CAT_COLOR, CATEGORIES_RESERVEES_ROLE, CatTag, Tag, TONES, Late, statutLabel, statutTagClass,
  paiementLiePourDemande, demandeStatutDetaille, demandeStatutDetailleClass, statutDecaissementLabel, statutCommandeLabel,
  TypeTag, stageLabel, repartitionCategorie, repartitionFiliale, ctStatut, ctStatutLabel, ctStatutColor, calculerEcheance, POSTES_AYANTS_DROIT, posteValeur, regimeLabel } from "@/lib/statuts";
//  catTag(cat) -> <CatTag cat={cat}/>; lateHtml(j,s) -> <Late jours={j} seuil={s}/>; typeTag(t) -> <TypeTag type={t}/>
import { FILIALE, ENTREPRISE, DC_ENERGY_LETTERHEAD_URL, letterheadAbsoluteUrl, GROS_CLIENT_SEUIL_LITRES, SEUIL_VALIDATION_FOURNISSEUR_ACHAT, TYPES_DOCUMENT_IMPRESSION } from "@/lib/config";
//  DC_ENERGY_LETTERHEAD_B64 -> letterheadAbsoluteUrl() (inside print windows use the absolute URL)
import { Panel, KpiGrid, Kpi, Empty, EmptyRow, Field, Grid, FileDrop, StatRow, SeuilBar, Distrib, Greet, Stepper, Pills, TableWrap, AsyncButton } from "@/components/kit";
import { DIRECTION_LABELS, ROLES_DISPONIBLES, PEOPLE } from "@/store/roles";
// Icons: import { Plus, Printer, Check, X, … } from "lucide-react" (use sparingly inside buttons: <Plus size={14}/>).
```

## Conversion patterns
1. **Views** `function viewX_y(){ return \`<html>\` }` → exported React component
   `export function ViewX_y(){ const data = useData(); … return (<>…</>); }`. Name = original name with
   `view` → `View` (e.g. `viewComptable_gapd` → `ViewComptable_gapd`). Always call `useData()` in views
   so they re-render on commit(). Parameterised views (e.g. `viewAchats_filtreType("local")`) take props
   (`<ViewAchats_filtreType type="local"/>`).
2. **Markup**: keep the original CSS classes — they are restyled by the new design system:
   `panel, panel-head (h3, .count), kpi-grid, kpi (.lbl .val .sub), layout2, greet, stat-row (.v .pos .neg),
   tag, tag-neutral|immobilisations|consommations|fournitures|marchandises|transport, btn (gold|ghost|danger|sm),
   rowtitle, rowsub, ref, amount, empty, lateflag, seuilbar/.fill, distrib, legend, alert-item, quicklink,
   stage-pill stage-*, offer-row(.selected .fn .dl .mt), radio2(label.picked-ok/.picked-bad), citerne-row, citerne-num,
   bl-doc/bl-head/bl-brand/bl-sub/bl-grid/bl-lbl/bl-val/bl-visas/bl-visa, reliquat-box, proc-stepper…, field-label,
   field-input, file-drop, report-grid, report-card, report-card-title, attachment-chip`.
   Prefer kit components where they fit (`<Panel title count actions>`, `<Kpi>`, `<Field>`, `<FileDrop>`, `<EmptyRow>`).
   Wrap every `<table>` in `<TableWrap>` (horizontal scroll). `class=` → `className=`, inline
   `style="a:b;c:d"` → `style={{a:"b", c:"d"}}`, `onclick="fn('x')"` → `onClick={() => fn("x")}`.
   Emojis in labels may be replaced by lucide icons, but keep all text.
3. **Forms**: original reads inputs via `document.getElementById` or keeps a global draft object
   (`ebDraft`, `ccDraft`…). In React use component state (`useState`) — controlled inputs with class
   `field-input`. Keep the same validation rules, error highlighting (`Field error`), and messages.
   File inputs → `<FileDrop folder="…" value={draft.x} onChange={(stored)=>…}/>` (it uploads via uploadAttachment
   and returns the stored JSON string, exactly what the original stored in the DB).
4. **Modals**: `openXModal(args)` builds `#modal-root` HTML → keep an exported function with the SAME name that
   calls `openModal(<XModal {...args}/>)`, where `XModal` renders
   `<Modal title=… sub=… width={600} footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" onClick={submit}>…</button></>}>…</Modal>`.
   Modal content that shows live data must call `useData()` too.
5. **Actions** (status transitions, submits) stay plain exported functions with the SAME original name and
   logic: mutate DATA optimistically, `commit()`, persist with dbUpdate/dbInsert, roll back + toast on failure.
   Replace `render()` with `commit()` (or `render()` — same function). Replace `prompt()/confirm()` with
   `await promptDialog({...})` / `await confirmDialog({...})`.
6. **HTML-returning helpers** used inside templates (badges, action buttons…) → functions returning JSX
   (ReactNode), same name. Printable documents (`imprimer…`, `open…Document`) keep building an HTML string
   and call `printHtml(html)`.
7. **Exports**: every ported function/component is `export`ed under its original name (views with the
   `View` prefix), and your module's `index.ts` re-exports everything: `export * from "./file";`.
   To call a function owned by another module (see MANIFEST.md), import it from that module's index,
   e.g. `import { openControleModal } from "@/modules/comptable";` — it will exist under its original name.
   Split your module into a few files by theme (e.g. `actions.ts`, `views.tsx`, `modals.tsx`).
8. TypeScript is non-strict (`any` is fine). Keep code readable; no comments that just narrate.

## View map (menu id → component the router will render, per direction)
The router (`src/app/viewMap.tsx`, written by the core) imports these exact names from `@/modules/<module>`.
Your module MUST export the components listed for it:

- shared: ViewExpressionBesoin, ViewDecaissement, ViewDG_decaissementsAValider, ViewComptable_decaissementsAConfirmer,
  ViewComptable_decaissementsAExecuter, ViewComptable_decaissementsSupprimes, ViewControle_decaissementsAVerifier,
  ViewComptable_ebProjetsMarches, ViewAudit_export, ViewExport_generic
- achats: ViewAchats_dashboard, ViewAchats_filtreType (prop type "local"|"international"), ViewAchats_bc,
  ViewAchats_paiementsJustificatif, ViewAchats_historique, ViewAchats_fournisseurs (= the DC Energy variant
  viewAchats_fournisseursDCEnergy: SONAP + transporteurs + autres fournisseurs), ViewControle_fournisseurAchatAValider,
  ViewDG_fournisseurAchatAValider, ViewControle_fournisseursAValider, ViewComptable_fournisseursAEnregistrer
- comptable: ViewComptable_dashboard, ViewComptable_facturesFournisseurs, ViewComptable_filtre (prop statut),
  ViewComptable_tresorerie, ViewComptable_facturesClients, ViewComptable_recouvrement, ViewComptable_chequesFournisseurs,
  ViewComptable_ordresVirement, ViewComptable_chequesClients, ViewComptable_rapprochementBancaire,
  ViewControle_chequesVirements, ViewControle_rapprochementsAValider, ViewDG_parametres (DG panel to edit
  "trésorerie d'ouverture" + "objectif de CA mensuel" — port renderParametresGroupePanel/parametresGroupeSubmit,
  persisting with saveSetting("tresorerie_base", n) and saveSetting("ca_objectif_mensuel", n))
- finance: ViewComptable_gapd, ViewDG_gapdSignature, ViewControle_gapd, ViewComptable_facturesTransport,
  ViewComptable_structurePrix, ViewComptable_reportingFinancier, ViewComptable_factureSonap, ViewComptable_decadeDouane
- dg_controle (folder `src/modules/dg`): ViewDG_dashboard (the per-activity DG dashboard = viewDG_dashboardActivite),
  ViewDG_daConfirmer, ViewDG_apAutoriser, ViewDG_procedureAchats, ViewDG_procedureVente, ViewAdministration_comptes,
  ViewControle_dashboard, ViewControle_apView, ViewControle_daView, ViewControle_anomalies, ViewControle_nouvelleAnomalie,
  ViewControle_cartographieRisques, ViewControle_evaluationFournisseurs, ViewConformite (renderConformitePanel)
- ventes: ViewCommercial_nouvelleCommande, ViewCommercial_commandesClients, ViewComptable_commandesClientsSeuil,
  ViewControle_seuilsAValider, ViewControle_bcAValider, ViewControle_commandesClientsAValider, ViewDG_commandesAValider,
  ViewDG_commandesVueEnsemble
- operations: ViewOperations_dashboard, ViewOperations_encours, ViewOperations_bl, ViewOperations_suiviBL,
  ViewOperations_gestionStock, ViewOperations_intentionsCommande, ViewControle_auditFraudeCarburant, ViewDG_intentionsAValider
- commercial: ViewCommercial_dashboard, ViewCommercial_prospects, ViewCommercial_devis, ViewCommercial_contrats,
  ViewCommercial_campagnes, ViewCommercial_contenus, ViewClientsProfils, ViewAchats_contratsFournisseurs,
  ViewDG_contratsSignature, ViewControle_contratsAValider
- projets: ViewProjetsMarches_dashboard, ViewProjetsMarches_marches, ViewProjetsMarches_nouveauMarche,
  ViewProjetsMarches_financements, ViewProjetsMarches_projets, ViewProjetsMarches_nouveauProjet,
  ViewProjetsMarches_procedureAO, ViewProjetsMarches_nouvelleProcedureAO, ViewProjetsMarches_dossiersAO,
  ViewProjetsMarches_documentsAdmin, ViewProjetsMarches_contrats, ViewProjetsMarches_rentabilite
- sg_rh (folder `src/modules/sgrh`): ViewSG_dashboard, ViewSG_archives, ViewSG_nouvelleArchive, ViewSG_classeurIntelligent,
  ViewSG_courrier, ViewSG_nouveauCourrier, ViewSG_pv, ViewSG_nouveauPV, ViewSG_impressions, ViewSG_historiqueImpressions,
  ViewSG_notes, ViewSG_nouvelleNote, ViewDirection_demandeImpression, ViewRH_dashboard, ViewRH_dossiers, ViewRH_nouveauDossier,
  ViewRH_contrats, ViewRH_conges, ViewRH_nouveauConge, ViewRH_pointage, ViewRH_performance, ViewRH_paie, ViewRH_parametres,
  ViewDG_employesAValider, ViewDG_contratsTravailAValider, ViewControle_employesAValider, ViewControle_contratsTravailAValider

Module folder names: `shared, achats, comptable, finance, dg, ventes, operations, commercial, projets, sgrh`
(`@/modules/dg` for dg_controle, `@/modules/sgrh` for sg_rh).

## Already provided by core (do not port)
Login/auth, roles & menus, sidebar/topbar, badges, global search, internal messaging (messagerie), realtime
sync, loading (`loadFromSupabase` → core `loadAll`), mappers (`fromDb*` are in `@/store/mappers` — import them
if you need e.g. `fromDbCommandeClient`), uid/nextRef/fmt*, statut helpers listed above, toast/modals.

## Definition of done
- All functions of your module in MANIFEST.md ported (except EXCLU / core), exported, wired.
- `npx tsc -p tsconfig.json --noEmit` shows no errors in your module's files (imports of other modules'
  functions that don't exist yet are acceptable only if they are listed under that module in MANIFEST.md).
- Reply with: files created, list of exported names, any original behaviour you could not port and why,
  and any cross-module function you import.
