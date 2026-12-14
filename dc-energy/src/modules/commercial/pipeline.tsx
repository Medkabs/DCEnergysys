import type { ReactNode } from "react";
import { useState } from "react";
import { Download, Megaphone, Plus } from "lucide-react";
import { DATA, commit, saveSetting, useData, scoped } from "@/store/data";
import { currentPerson, go } from "@/store/session";
import { fmtGNF, fmtM, todayISOGuinee, uid } from "@/lib/format";
import { stageLabel } from "@/lib/statuts";
import { toast } from "@/lib/ui";
import { EmptyRow, Panel, KpiGrid, Kpi, Greet, TableWrap } from "@/components/kit";
import { simpleTablePanel } from "@/modules/shared";
import { opportuniteAvancer, opportuniteRelancer, supprimerOpportunite } from "@/modules/ventes";

function marketingStore(): { campagnes: any[]; contenus: any[] } {
  const d = DATA as any;
  if (!d.marketing) d.marketing = { campagnes: [], contenus: [] };
  d.marketing.campagnes = d.marketing.campagnes || [];
  d.marketing.contenus = d.marketing.contenus || [];
  return d.marketing;
}
function persistMarketing() {
  commit();
  void saveSetting("marketing", marketingStore()).then((ok) => {
    if (!ok) toast("Échec d'enregistrement marketing — réessaie.");
  });
}

function CommercialPipelinePanel({ withActions }: { withActions?: boolean }) {
  const data = useData();
  const opps = scoped(data.opportunites);
  const list = [...opps].sort((a: any, b: any) => b.montant - a.montant);
  const secteurs: Record<string, number> = {};
  opps.forEach((o: any) => { secteurs[o.secteur] = (secteurs[o.secteur] || 0) + o.montant; });
  const total = Object.values(secteurs).reduce((a, b) => a + b, 0) || 1;
  const colors = ["var(--blue)", "var(--gold2)", "var(--purple)", "var(--green)"];
  const rep = Object.keys(secteurs).map((k, i) => ({ label: k, pct: Math.round((secteurs[k] / total) * 100), color: colors[i % 4] }));
  return (
    <>
      <Panel title="Pipeline commercial" count={`${list.length} opportunités — triées par montant`}>
        <TableWrap>
          <table>
            <thead><tr><th>Référence</th><th>Opportunité</th><th>Étape</th><th>Montant est.</th>{withActions ? <th></th> : null}</tr></thead>
            <tbody>
              {list.map((o: any) => (
                <tr key={o.id}>
                  <td className="ref">{o.ref}</td>
                  <td>
                    <div className="rowtitle">{o.client}</div>
                    <div className="rowsub">{o.secteur}</div>
                    {o.etape === "devis_envoye" && o.sansReponse >= 5 ? <div className="lateflag">Devis sans réponse depuis {o.sansReponse} jours</div> : null}
                  </td>
                  <td><span className={`stage-pill stage-${o.etape}`}>{stageLabel(o.etape)}</span></td>
                  <td className="amount">{fmtGNF(o.montant)}</td>
                  {withActions ? (
                    <td style={{ whiteSpace: "nowrap" }}>
                      {opportuniteActionBtn(o)}{" "}
                      <button className="btn danger sm" onClick={() => supprimerOpportunite(o.id, o.ref)}>Supprimer</button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <Panel title="Pipeline par secteur">
        <div className="distrib">{rep.map((x) => <div key={x.label} style={{ width: `${x.pct}%`, background: x.color }} />)}</div>
        <div className="legend">{rep.map((x) => <span key={x.label} style={{ color: x.color }}>{x.label} — {x.pct}%</span>)}</div>
      </Panel>
    </>
  );
}
export function commercialPipelinePanel(withActions?: boolean): ReactNode {
  return <CommercialPipelinePanel withActions={withActions} />;
}

export function opportuniteActionBtn(o: any): ReactNode {
  if (o.etape === "prospection") return <button className="btn gold sm" onClick={() => opportuniteAvancer(o.id)}>Ouvrir</button>;
  if (o.etape === "devis_envoye") return <button className="btn gold sm" onClick={() => opportuniteRelancer(o.id)}>Relancer</button>;
  if (o.etape === "negociation") return <button className="btn gold sm" onClick={() => opportuniteAvancer(o.id)}>Ouvrir</button>;
  if (o.etape === "gagne") return <button className="btn ghost sm" onClick={() => go("contrats")}>Voir contrats</button>;
  return null;
}

export function ViewCommercial_dashboard() {
  const data = useData();
  const opportunites = scoped(data.opportunites);
  const caRealise = opportunites.filter((o: any) => o.etape === "gagne").reduce((s: number, o: any) => s + o.montant, 0);
  const actives = opportunites.filter((o: any) => o.etape !== "gagne" && o.etape !== "perdu").length;
  const aRelancer = opportunites.filter((o: any) => o.etape === "devis_envoye" && o.sansReponse >= 5).length;
  const gagnees = opportunites.filter((o: any) => o.etape === "gagne").length;
  const perdues = opportunites.filter((o: any) => o.etape === "perdu").length;
  const tauxConversion = gagnees + perdues > 0 ? Math.round((gagnees / (gagnees + perdues)) * 100) : 0;
  const caObjectif = data.stats?.caObjectif || 0;
  const alertes = [
    ...opportunites.filter((o: any) => o.etape === "devis_envoye" && o.sansReponse >= 5).map((o: any) => (
      <div key={"r" + o.id} className="alert-item">
        <span className="ic warn">!</span>
        <div><div className="tt">Devis sans réponse depuis {o.sansReponse} jours</div><div className="ds">{o.ref} — {o.client} — relance recommandée</div></div>
      </div>
    )),
    ...opportunites.filter((o: any) => o.etape === "gagne" && o.transmis).map((o: any) => (
      <div key={"g" + o.id} className="alert-item">
        <span className="ic ok">✓</span>
        <div><div className="tt">{o.ref} gagnée — {o.client}</div><div className="ds">Contrat signé, transmis à la Comptabilité pour facturation</div></div>
      </div>
    )),
  ];

  return (
    <>
      <Greet title={`Bonjour, ${currentPerson().split(" ")[0]}`} sub={`${data.today}, ${data.heure} — ${actives} opportunités actives dans le pipeline`} />
      <KpiGrid>
        <Kpi label="CA réalisé — août" value={fmtM(caRealise)} sub={`${caObjectif > 0 ? Math.round((caRealise / caObjectif) * 100) : 0}% de l'objectif mensuel`} />
        <Kpi label="Opportunités actives" value={String(actives).padStart(2, "0")} />
        <Kpi label="Devis à relancer" value={String(aRelancer).padStart(2, "0")} tone={aRelancer > 0 ? "danger" : undefined} sub="Sans réponse depuis plus de 5 jours" />
        <Kpi label="Taux de conversion" value={`${tauxConversion}%`} sub="Sur les dossiers clôturés (gagnés/perdus)" />
      </KpiGrid>
      <div className="layout2">
        <div><CommercialPipelinePanel withActions /></div>
        <div>
          <Panel title="Alertes">{alertes}</Panel>
          <Panel title="Actions rapides">
            <div className="quicklink" onClick={() => go("devis")}><Plus size={14} /> Voir / traiter les devis</div>
            <div className="quicklink" onClick={() => go("campagnes")}><Megaphone size={14} /> Campagnes marketing</div>
            <div className="quicklink" onClick={() => go("export")}><Download size={14} /> Exporter les données</div>
          </Panel>
        </div>
      </div>
    </>
  );
}

export function ViewCommercial_prospects() {
  const data = useData();
  const opps = scoped(data.opportunites);
  const clients = [...new Set(opps.map((o: any) => o.client))] as string[];
  return (
    <Panel title="Prospects & clients" count={`${clients.length} comptes`}>
      {clients.map((c) => {
        const n = opps.filter((o: any) => o.client === c).length;
        return <div key={c} className="stat-row"><span>{c}</span><span className="v">{n} opportunité{n > 1 ? "s" : ""}</span></div>;
      })}
    </Panel>
  );
}

export function ViewCommercial_devis() {
  const data = useData();
  const list = scoped(data.opportunites).filter((o: any) => o.etape === "devis_envoye" || o.etape === "negociation");
  return (
    <>
      {simpleTablePanel("Devis & offres", list.map((o: any) => ({
        ref: o.ref, titre: o.client, sub: o.secteur, montant: o.montant, jours: o.sansReponse, cat: null,
        action: opportuniteActionBtn(o),
      })))}
    </>
  );
}

export function ViewCommercial_campagnes() {
  useData();
  const [nom, setNom] = useState("");
  const [canal, setCanal] = useState("Email");
  const [objectif, setObjectif] = useState("");
  const list = marketingStore().campagnes;
  const ajouter = () => {
    if (!nom.trim()) { toast("Indiquez le nom de la campagne."); return; }
    list.unshift({
      id: uid("camp"), nom: nom.trim(), canal, objectif: objectif.trim() || "—",
      statut: "planifiee", date: todayISOGuinee(), par: currentPerson(),
    });
    setNom(""); setObjectif("");
    persistMarketing();
    toast("Campagne enregistrée.");
  };
  return (
    <Panel
      title="Campagnes marketing"
      count={`${list.length}`}
      sub="Suivi des campagnes commerciales (email, terrain, partenaires)."
      actions={<button type="button" className="btn gold sm" onClick={ajouter}><Plus size={14} /> Ajouter</button>}
    >
      <div className="r-grid" style={{ marginBottom: 12 }}>
        <input className="field-input" placeholder="Nom de la campagne" value={nom} onChange={(e) => setNom(e.target.value)} />
        <select className="field-input" value={canal} onChange={(e) => setCanal(e.target.value)}>
          <option>Email</option><option>Terrain</option><option>Réseaux</option><option>Partenaire</option>
        </select>
        <input className="field-input" placeholder="Objectif (optionnel)" value={objectif} onChange={(e) => setObjectif(e.target.value)} />
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Campagne</th><th>Canal</th><th>Objectif</th><th>Statut</th><th>Par</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={6}>Aucune campagne — créez la première ci-dessus.</EmptyRow> : null}
            {list.map((c: any) => (
              <tr key={c.id}>
                <td className="rowtitle">{c.nom}<div className="rowsub">{c.date}</div></td>
                <td>{c.canal}</td>
                <td className="rowsub">{c.objectif}</td>
                <td>{c.statut}</td>
                <td className="rowsub">{c.par}</td>
                <td>
                  {c.statut !== "terminee" ? (
                    <button type="button" className="btn ghost sm" onClick={() => { c.statut = "terminee"; persistMarketing(); }}>Terminer</button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}

export function ViewCommercial_contenus() {
  useData();
  const [titre, setTitre] = useState("");
  const [type, setType] = useState("Visuel");
  const [lien, setLien] = useState("");
  const list = marketingStore().contenus;
  const ajouter = () => {
    if (!titre.trim()) { toast("Indiquez un titre."); return; }
    list.unshift({
      id: uid("cnt"), titre: titre.trim(), type, lien: lien.trim() || null,
      date: todayISOGuinee(), par: currentPerson(),
    });
    setTitre(""); setLien("");
    persistMarketing();
    toast("Contenu enregistré.");
  };
  return (
    <Panel
      title="Contenus & communication"
      count={`${list.length}`}
      sub="Bibliothèque de contenus, visuels et communiqués pour l'équipe commerciale."
      actions={<button type="button" className="btn gold sm" onClick={ajouter}><Plus size={14} /> Ajouter</button>}
    >
      <div className="r-grid" style={{ marginBottom: 12 }}>
        <input className="field-input" placeholder="Titre" value={titre} onChange={(e) => setTitre(e.target.value)} />
        <select className="field-input" value={type} onChange={(e) => setType(e.target.value)}>
          <option>Visuel</option><option>Communiqué</option><option>Brochure</option><option>Vidéo</option>
        </select>
        <input className="field-input" placeholder="Lien / référence (optionnel)" value={lien} onChange={(e) => setLien(e.target.value)} />
      </div>
      <TableWrap>
        <table>
          <thead><tr><th>Titre</th><th>Type</th><th>Lien</th><th>Date</th><th>Par</th></tr></thead>
          <tbody>
            {list.length === 0 ? <EmptyRow cols={5}>Aucun contenu — ajoutez le premier ci-dessus.</EmptyRow> : null}
            {list.map((c: any) => (
              <tr key={c.id}>
                <td className="rowtitle">{c.titre}</td>
                <td>{c.type}</td>
                <td className="rowsub">{c.lien || "—"}</td>
                <td className="rowsub">{c.date}</td>
                <td className="rowsub">{c.par}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </Panel>
  );
}
