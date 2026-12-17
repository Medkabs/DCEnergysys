import { useState } from "react";
import { CalendarDays, Plus } from "lucide-react";
import { DATA, commit, useData, saveSetting } from "@/store/data";
import { dbInsert, dbUpdate } from "@/lib/db";
import { toast, openModal, closeModal, Modal } from "@/lib/ui";
import { fmtGNF2, uid } from "@/lib/format";
import { Panel, EmptyRow, Field, TableWrap } from "@/components/kit";

let structurePrixFilter = "";
let structurePrixTab: "transport" | "carburant" = "transport";

const parsePrix = (v: string) => parseFloat(String(v || "").replace(",", ".").replace(/[^\d.]/g, ""));

async function persistStructurePrixCarburant() {
  const ok = await saveSetting("structure_prix_carburant", DATA.structurePrixCarburant);
  if (!ok) toast("Échec — la structure des prix carburant n'a pas été enregistrée en base, réessaie.");
  return ok;
}

export function ViewComptable_structurePrix() {
  useData();
  const setTab = (t: "transport" | "carburant") => { structurePrixTab = t; commit(); };
  return (
    <>
      <div className="panel" style={{ marginBottom: 0, paddingBottom: 0 }}>
        <div style={{ display: "flex", gap: 8, paddingBottom: 14 }}>
          <button className={`btn ${structurePrixTab === "transport" ? "gold" : "ghost"} sm`} onClick={() => setTab("transport")}>Structure des prix — Transport</button>
          <button className={`btn ${structurePrixTab === "carburant" ? "gold" : "ghost"} sm`} onClick={() => setTab("carburant")}>Structure des prix — Carburant</button>
        </div>
      </div>
      {structurePrixTab === "transport" ? <ViewStructurePrixTransport /> : <ViewStructurePrixCarburant />}
    </>
  );
}

export function ViewStructurePrixTransport() {
  const data = useData();
  const q = structurePrixFilter.toLowerCase();
  const all = data.tarifsTransport || [];
  const tarifs = all.filter((t: any) =>
    !structurePrixFilter || String(t.destination || "").toLowerCase().includes(q) || String(t.depotOrigine || "").toLowerCase().includes(q),
  );
  const forfaits = data.forfaitsCategories || [];
  const depots = [...new Set(all.map((t: any) => t.depotOrigine))];
  return (
    <>
      <Panel title="Transport — péréquation par destination" count={`${all.length} tarifs référencés — ${depots.length} dépôts`}>
        <div className="toolbar-row">
          <input type="text" className="field-input" style={{ flex: 1 }} placeholder="Rechercher une destination ou un dépôt..." value={structurePrixFilter}
            onChange={(e) => { structurePrixFilter = e.target.value; commit(); }} />
          <button className="btn gold sm" onClick={() => openTarifNouveauModal()}><Plus size={14} /> Nouveau tarif</button>
        </div>
        <TableWrap>
          <table>
            <thead><tr><th>Dépôt d'origine</th><th>Destination</th><th>Prix / litre</th><th>Ancien tarif</th><th></th></tr></thead>
            <tbody>
              {tarifs.length === 0
                ? <EmptyRow cols={5}>{all.length === 0 ? "Aucun tarif enregistré — cliquez sur « + Nouveau tarif » pour commencer." : "Aucun résultat pour cette recherche."}</EmptyRow>
                : null}
              {tarifs.slice(0, 150).map((t: any) => (
                <tr key={t.id}>
                  <td>{t.depotOrigine}</td>
                  <td className="rowtitle">{t.destination}</td>
                  <td className="amount">{fmtGNF2(t.prix)}</td>
                  <td className="rowsub">{t.ancienPrix ? fmtGNF2(t.ancienPrix) : "—"}</td>
                  <td><button className="btn ghost sm" onClick={() => openTarifEditModal(t.id)}>Modifier</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        {tarifs.length > 150 ? <div className="rowsub" style={{ marginTop: 10 }}>{tarifs.length - 150} résultats supplémentaires — affinez la recherche.</div> : null}
      </Panel>
      <Panel title="Forfait par catégorie de client" count="Applicable aux exports Kamsar / Moribayah / Dakar / Sierra Leone">
        <button className="btn gold sm" style={{ marginBottom: 12 }} onClick={() => openForfaitNouveauModal()}><Plus size={14} /> Nouveau forfait</button>
        <TableWrap>
          <table>
            <thead><tr><th>Catégorie</th><th>Prix / litre</th><th></th></tr></thead>
            <tbody>
              {forfaits.length === 0 ? <EmptyRow cols={3}>Aucun forfait importé.</EmptyRow> : null}
              {forfaits.map((f: any) => (
                <tr key={f.id}>
                  <td className="rowtitle">{f.categorie}</td><td className="amount">{fmtGNF2(f.prix)}</td>
                  <td><button className="btn ghost sm" onClick={() => openForfaitEditModal(f.id)}>Modifier</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
    </>
  );
}

export function ViewStructurePrixCarburant() {
  const data = useData();
  const sp = data.structurePrixCarburant;
  return (
    <Panel title="Carburant — structure des prix par régime" count={`En vigueur depuis le ${sp.dateEffet} — Source : Comité Paritaire des Prix des Produits Pétroliers (SONAP)`}>
      <div className="rowsub" style={{ marginBottom: 12 }}>Ces prix sont fixés mensuellement par arrêté ministériel et s'appliquent au litre, selon le régime douanier applicable à chaque commande. À mettre à jour chaque mois lors de la publication de la nouvelle structure.</div>
      <div className="toolbar-row">
        <button className="btn ghost sm" onClick={() => openEditMoisCarburantModal()}><CalendarDays size={14} /> Modifier le mois / la date d'effet</button>
        <button className="btn ghost sm" onClick={() => assurerRegimesCanoniques()}>Initialiser Réseau TTC / Hors TTC / Minier</button>
        <button className="btn gold sm" onClick={() => openNouveauRegimeCustom()}><Plus size={14} /> Régime personnalisé</button>
        <span className="rowsub">Mois en cours : <b>{sp.moisEnCours}</b></span>
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Régime douanier</th><th>Essence (GNF/L)</th><th>Gasoil (GNF/L)</th><th></th></tr></thead>
          <tbody>
            {(sp.regimes || []).map((r: any) => (
              <tr key={r.id}>
                <td className="rowtitle">{r.nom}</td>
                <td className="amount">{r.essence != null ? fmtGNF2(r.essence).replace(" GNF/L", "") : "—"}</td>
                <td className="amount">{r.gasoil != null ? fmtGNF2(r.gasoil).replace(" GNF/L", "") : "—"}</td>
                <td><button className="btn ghost sm" onClick={() => openRegimeCarburantModal(r.id)}>Modifier</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

function footer(onSubmit: () => void) {
  return <>
    <button className="btn ghost" onClick={closeModal}>Annuler</button>
    <button className="btn gold" onClick={onSubmit}>Enregistrer</button>
  </>;
}

function EditMoisCarburantModal() {
  const sp = DATA.structurePrixCarburant;
  const [mois, setMois] = useState(sp.moisEnCours || "");
  const [date, setDate] = useState(sp.dateEffet || "");
  const submit = () => {
    const prev = { moisEnCours: sp.moisEnCours, dateEffet: sp.dateEffet };
    sp.moisEnCours = mois.trim() || sp.moisEnCours;
    sp.dateEffet = date.trim() || sp.dateEffet;
    closeModal(); commit();
    toast("Période de la structure des prix mise à jour.");
    persistStructurePrixCarburant().then((ok) => { if (!ok) { Object.assign(sp, prev); commit(); } });
  };
  return (
    <Modal title="Mois de la structure des prix carburant" footer={footer(submit)}>
      <Field label="Mois en cours"><input type="text" className="field-input" value={mois} onChange={(e) => setMois(e.target.value)} placeholder="Ex : Septembre 2026" /></Field>
      <Field label="Date d'effet"><input type="text" className="field-input" value={date} onChange={(e) => setDate(e.target.value)} placeholder="Ex : 01/09/2026" /></Field>
    </Modal>
  );
}

export function openEditMoisCarburantModal() {
  openModal(<EditMoisCarburantModal />);
}

function RegimeCarburantModal({ r }: { r: any }) {
  const [essence, setEssence] = useState(r.essence != null ? String(r.essence) : "");
  const [gasoil, setGasoil] = useState(r.gasoil != null ? String(r.gasoil) : "");
  const submit = () => {
    const prev = { essence: r.essence, gasoil: r.gasoil };
    const eVal = essence.replace(/[^\d.]/g, "");
    const gVal = gasoil.replace(/[^\d.]/g, "");
    r.essence = eVal ? parseFloat(eVal) : null;
    r.gasoil = gVal ? parseFloat(gVal) : null;
    closeModal(); commit();
    toast(`${r.nom} mis à jour.`);
    persistStructurePrixCarburant().then((ok) => { if (!ok) { Object.assign(r, prev); commit(); } });
  };
  return (
    <Modal title={r.nom} sub={`Structure des prix carburant — ${DATA.structurePrixCarburant.moisEnCours}`} footer={footer(submit)}>
      <Field label="Essence (GNF/L) — laisser vide si non applicable"><input type="text" className="field-input" value={essence} onChange={(e) => setEssence(e.target.value)} placeholder="Ex : 12000" /></Field>
      <Field label="Gasoil (GNF/L) — laisser vide si non applicable"><input type="text" className="field-input" value={gasoil} onChange={(e) => setGasoil(e.target.value)} placeholder="Ex : 12000" /></Field>
    </Modal>
  );
}

export function openRegimeCarburantModal(id: string) {
  const r = (DATA.structurePrixCarburant.regimes || []).find((x: any) => x.id === id);
  if (!r) return;
  openModal(<RegimeCarburantModal r={r} />);
}

/** Ensure the three canonical regimes exist; keep any custom ones already entered. */
export function assurerRegimesCanoniques() {
  const sp = DATA.structurePrixCarburant;
  sp.regimes = sp.regimes || [];
  const canon = [
    { id: "ttc_reseau", nom: "Réseau TTC" },
    { id: "ttc_hors_reseau", nom: "Réseau Hors TTC" },
    { id: "minier", nom: "Minier" },
  ];
  let added = 0;
  for (const c of canon) {
    if (sp.regimes.some((r: any) => r.id === c.id)) continue;
    sp.regimes.push({ id: c.id, nom: c.nom, essence: null, gasoil: null });
    added++;
  }
  commit();
  if (!added) { toast("Les régimes Réseau TTC, Hors TTC et Minier sont déjà présents."); return; }
  toast(`${added} régime(s) canonique(s) ajouté(s) — renseignez les prix officiels.`);
  void persistStructurePrixCarburant();
}

function NouveauRegimeCustomModal() {
  const [nom, setNom] = useState("");
  const [essence, setEssence] = useState("");
  const [gasoil, setGasoil] = useState("");
  const submit = () => {
    const label = nom.trim();
    if (!label) { toast("Indiquez le nom du régime."); return; }
    const id = `custom_${label.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_")}`.replace(/_+$/, "");
    const sp = DATA.structurePrixCarburant;
    sp.regimes = sp.regimes || [];
    if (sp.regimes.some((r: any) => r.id === id || r.nom.toLowerCase() === label.toLowerCase())) {
      toast("Ce régime existe déjà.");
      return;
    }
    sp.regimes.push({
      id, nom: label, custom: true,
      essence: essence ? parseFloat(essence.replace(",", ".")) : null,
      gasoil: gasoil ? parseFloat(gasoil.replace(",", ".")) : null,
    });
    closeModal(); commit();
    toast(`Régime « ${label} » ajouté.`);
    void persistStructurePrixCarburant();
  };
  return (
    <Modal title="Nouveau régime personnalisé" sub="Extensible au-delà de Réseau TTC, Hors TTC et Minier" footer={footer(submit)}>
      <Field label="Nom du régime"><input className="field-input" value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Ex : Ambassades, EDG…" /></Field>
      <Field label="Essence (GNF/L)"><input className="field-input" value={essence} onChange={(e) => setEssence(e.target.value)} /></Field>
      <Field label="Gasoil (GNF/L)"><input className="field-input" value={gasoil} onChange={(e) => setGasoil(e.target.value)} /></Field>
    </Modal>
  );
}

export function openNouveauRegimeCustom() {
  openModal(<NouveauRegimeCustomModal />);
}

function TarifNouveauModal() {
  const depots = [...new Set((DATA.tarifsTransport || []).map((t: any) => t.depotOrigine))] as string[];
  const [depot, setDepot] = useState("");
  const [destination, setDestination] = useState("");
  const [prixTxt, setPrixTxt] = useState("");
  const submit = () => {
    const depotOrigine = depot.trim();
    const dest = destination.trim();
    const prix = parsePrix(prixTxt);
    if (!depotOrigine || !dest || isNaN(prix)) { toast("Merci de compléter tous les champs."); return; }
    const newT: any = { id: uid("tarif"), depotOrigine, destination: dest, prix, ancienPrix: null };
    DATA.tarifsTransport = DATA.tarifsTransport || [];
    DATA.tarifsTransport.push(newT);
    closeModal();
    toast(`Tarif ${depotOrigine} → ${dest} ajouté (${fmtGNF2(prix)}).`);
    commit();
    dbInsert("tarifs_transport", { depot_origine: depotOrigine, destination: dest, prix_gnf_litre: prix })
      .then((inserted) => {
        if (inserted) { newT.id = inserted.id; commit(); }
        else {
          DATA.tarifsTransport = (DATA.tarifsTransport || []).filter((x: any) => x !== newT);
          toast(`Échec de l'enregistrement du tarif ${depotOrigine} → ${dest} — réessaie de l'ajouter.`);
          commit();
        }
      });
  };
  return (
    <Modal title="Nouveau tarif transport" footer={footer(submit)}>
      <Field label="Dépôt d'origine">
        <input type="text" className="field-input" list="fin-depots-existants" value={depot} onChange={(e) => setDepot(e.target.value)} placeholder="Ex : Dépôt Conakry" />
        <datalist id="fin-depots-existants">{depots.map((d) => <option key={d} value={d} />)}</datalist>
      </Field>
      <Field label="Destination"><input type="text" className="field-input" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Ex : Kindia" /></Field>
      <Field label="Prix / litre (GNF)"><input type="text" className="field-input" value={prixTxt} onChange={(e) => setPrixTxt(e.target.value)} placeholder="Ex : 185" /></Field>
    </Modal>
  );
}

export function openTarifNouveauModal() {
  openModal(<TarifNouveauModal />);
}

function ForfaitNouveauModal() {
  const [cat, setCat] = useState("");
  const [prixTxt, setPrixTxt] = useState("");
  const submit = () => {
    const categorie = cat.trim();
    const prix = parsePrix(prixTxt);
    if (!categorie || isNaN(prix)) { toast("Merci de compléter tous les champs."); return; }
    const newF: any = { id: uid("forf"), categorie, prix };
    DATA.forfaitsCategories = DATA.forfaitsCategories || [];
    DATA.forfaitsCategories.push(newF);
    closeModal();
    toast(`Forfait « ${categorie} » ajouté (${fmtGNF2(prix)}).`);
    commit();
    dbInsert("forfaits_categories", { categorie, prix_gnf_litre: prix })
      .then((inserted) => {
        if (inserted) { newF.id = inserted.id; commit(); }
        else {
          DATA.forfaitsCategories = (DATA.forfaitsCategories || []).filter((x: any) => x !== newF);
          toast(`Échec de l'enregistrement du forfait « ${categorie} » — réessaie de l'ajouter.`);
          commit();
        }
      });
  };
  return (
    <Modal title="Nouveau forfait par catégorie" footer={footer(submit)}>
      <Field label="Catégorie"><input type="text" className="field-input" value={cat} onChange={(e) => setCat(e.target.value)} placeholder="Ex : Export Kamsar" /></Field>
      <Field label="Prix / litre (GNF)"><input type="text" className="field-input" value={prixTxt} onChange={(e) => setPrixTxt(e.target.value)} placeholder="Ex : 210" /></Field>
    </Modal>
  );
}

export function openForfaitNouveauModal() {
  openModal(<ForfaitNouveauModal />);
}

function PrixEditModal({ title, sub, initial, onSave }: { title: string; sub?: string; initial: any; onSave: (val: number) => void }) {
  const [v, setV] = useState(initial ? String(initial) : "");
  const submit = () => {
    const val = parsePrix(v);
    if (isNaN(val)) { toast("Entrez un prix valide."); return; }
    onSave(val);
  };
  return (
    <Modal title={title} sub={sub} footer={footer(submit)}>
      <Field label="Prix / litre (GNF)">
        <input type="text" className="field-input" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") submit(); }} />
      </Field>
    </Modal>
  );
}

export function openTarifEditModal(id: string) {
  const t = (DATA.tarifsTransport || []).find((x: any) => x.id === id);
  if (!t) return;
  openModal(<PrixEditModal title={t.destination} sub={`Dépôt : ${t.depotOrigine}`} initial={t.prix} onSave={(val) => {
    const prevPrix = t.prix;
    t.prix = val;
    closeModal(); commit();
    dbUpdate("tarifs_transport", id, { prix_gnf_litre: val }, "id").then((ok) => {
      if (!ok) { t.prix = prevPrix; toast(`Échec — le tarif pour ${t.destination} n'a pas été enregistré, réessaie.`); commit(); }
    });
  }} />);
}

export function openForfaitEditModal(id: string) {
  const f = (DATA.forfaitsCategories || []).find((x: any) => x.id === id);
  if (!f) return;
  openModal(<PrixEditModal title={f.categorie} initial={f.prix} onSave={(val) => {
    const prevPrix = f.prix;
    f.prix = val;
    closeModal(); commit();
    dbUpdate("forfaits_categories", id, { prix_gnf_litre: val }, "id").then((ok) => {
      if (!ok) { f.prix = prevPrix; toast(`Échec — le forfait pour ${f.categorie} n'a pas été enregistré, réessaie.`); commit(); }
    });
  }} />);
}
