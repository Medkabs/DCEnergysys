import type { ReactNode } from "react";
import { Download, Megaphone, Plus } from "lucide-react";
import { useData, scoped } from "@/store/data";
import { currentPerson } from "@/store/session";
import { toast } from "@/lib/ui";
import { fmtGNF, fmtM } from "@/lib/format";
import { stageLabel } from "@/lib/statuts";
import { Panel, KpiGrid, Kpi, Greet, TableWrap } from "@/components/kit";
import { simpleTablePanel } from "@/modules/shared";
import { opportuniteAvancer, opportuniteRelancer, supprimerOpportunite } from "@/modules/ventes";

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
  if (o.etape === "gagne") return <button className="btn ghost sm" onClick={() => toast("Contrat transmis à la Comptabilité pour facturation.")}>Voir contrat</button>;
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
            <div className="quicklink" onClick={() => toast("Nouvelle opportunité créée.")}><Plus size={14} /> Créer une opportunité</div>
            <div className="quicklink" onClick={() => toast("Campagne marketing lancée.")}><Megaphone size={14} /> Lancer une campagne marketing</div>
            <div className="quicklink" onClick={() => toast("Pipeline exporté.")}><Download size={14} /> Exporter le pipeline</div>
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
  return (
    <Panel title="Campagnes marketing">
      <div className="rowsub">Module de gestion de campagnes détaillé — à développer en phase suivante.</div>
    </Panel>
  );
}

export function ViewCommercial_contenus() {
  return (
    <Panel title="Contenus & communication">
      <div className="rowsub">Bibliothèque de contenus, visuels et communiqués — module à détailler en phase suivante, une fois le pipeline commercial validé.</div>
    </Panel>
  );
}
