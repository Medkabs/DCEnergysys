import { Building2, UserRound, Users } from "lucide-react";
import { Empty, Greet, Kpi, KpiGrid, Panel } from "@/components/kit";
import { useData } from "@/store/data";
import { positionMetierLabel } from "@/store/positionAccess";
import { go, useSession } from "@/store/session";
const DEPARTMENT_LABELS: Record<string, string> = {
  achats: "Achats",
  comptabilite: "Comptabilité",
  controle: "Contrôle interne",
  commercial: "Commercial",
  operations: "Opérations",
  projets_marches: "Projets & Marchés",
  secretariat_general: "Secrétariat général",
  rh: "Ressources humaines",
  transitaire: "Transit",
};

function profileName(profile: any) {
  return profile.full_name || profile.person || profile.email || "Compte sans nom";
}

export function ViewDepartmentHome() {
  const data = useData();
  const { role, profile } = useSession();
  if (!role?.department || !profile) {
    return <div className="panel"><div className="alert-box danger">Aucun département n'est associé à ce compte.</div></div>;
  }

  const department = role.department;
  const departmentLabel = DEPARTMENT_LABELS[department] || department;
  const members = data.profilesComptes.filter((account: any) =>
    account.department === department && account.actif !== false,
  );
  const directReports = members.filter((account: any) => account.manager_id === profile.id);
  const manager = role.managerId
    ? data.profilesComptes.find((account: any) => account.id === role.managerId && account.actif !== false)
    : null;
  const isDirector = role.positionLevel === "director";
  const quickLinks = role.menu
    .flatMap((group) => group.items)
    .filter((item) => !["department_home", "dashboard", "parametres"].includes(item.id))
    .slice(0, 6);

  return (
    <>
      <Greet
        title={isDirector
          ? (department === "comptabilite" ? `Vue Chef Comptable — ${departmentLabel}` : `Vue de direction — ${departmentLabel}`)
          : `Mon espace — ${departmentLabel}`}
        sub={`${profileName(profile)} · ${positionMetierLabel(role.positionLevel, department)} · ${role.scope}`}
      />

      <div style={{ marginBottom: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn gold sm" onClick={() => go("mon_rh")}>Ouvrir Mon RH</button>
        {["achats", "commercial", "operations", "comptabilite", "controle", "transitaire", "rh", "projets_marches", "secretariat_general"].includes(department) ? (
          <button type="button" className="btn ghost sm" onClick={() => go(department === "transitaire" || (department === "operations" && role.key === "transitaire") ? "transit_file" : department === "controle" ? "attente" : "pilotage_equipe")}>
            {department === "transitaire" || role.key === "transitaire"
              ? "File chargements"
              : department === "secretariat_general"
                ? "File impressions"
                : department === "projets_marches"
                  ? "Échéances AO"
                  : department === "controle"
                    ? (isDirector ? "File unique CI" : "Ma file")
                  : isDirector
                    ? (department === "comptabilite" ? "Pilotage Chef Comptable" : "Pilotage équipe")
                    : "Mes dossiers"}
          </button>
        ) : null}
      </div>

      {isDirector ? (
        <>
          <KpiGrid cols={2}>
            <Kpi label="Comptes actifs du département" value={members.length} icon={<Users size={17} />} />
            <Kpi label="Collaborateurs rattachés à vous" value={directReports.length} icon={<UserRound size={17} />} />
          </KpiGrid>
          <Panel title="Équipe du département" sub="La vue de direction inclut les dossiers créés par les collaborateurs de votre département.">
            {directReports.length ? (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Collaborateur</th><th>Fonction</th><th>Rôle applicatif</th></tr></thead>
                  <tbody>
                    {directReports.map((account: any) => (
                      <tr key={account.id}>
                        <td className="rowtitle">{profileName(account)}</td>
                        <td>{positionMetierLabel(account.position_level, department)}</td>
                        <td><span className="tag tag-neutral">{account.role || "—"}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <Empty>Aucun collaborateur actif n'est rattaché directement à votre compte.</Empty>}
          </Panel>
        </>
      ) : (
        <Panel
          title="Mon rattachement"
          sub="Vos listes incluent vos propres dossiers et ceux qui vous sont transmis pour traitement ou validation."
        >
          <div className="row wrap" style={{ gap: 10 }}>
            <span className="tag tag-neutral"><Building2 size={13} /> {departmentLabel}</span>
            <span className="tag tag-neutral">{positionMetierLabel(role.positionLevel, department)}</span>
          </div>
          <div className="rowsub" style={{ marginTop: 14 }}>
            {manager
              ? <>Responsable hiérarchique : <strong>{profileName(manager)}</strong></>
              : role.managerId
                ? "Votre responsable hiérarchique n'apparaît pas dans la liste des comptes actifs."
                : "Aucun responsable hiérarchique n'est renseigné pour ce compte."}
          </div>
        </Panel>
      )}

      <Panel title={isDirector ? "Accès de votre direction" : "Accès de votre département"} sub="Ces raccourcis correspondent aux écrans autorisés pour votre rôle applicatif.">
        <div className="row wrap" style={{ gap: 8 }}>
          {quickLinks.map((item) => (
            <button key={item.id} type="button" className="btn ghost sm" onClick={() => go(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
      </Panel>
    </>
  );
}
