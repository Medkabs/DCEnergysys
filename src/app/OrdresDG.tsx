import { Megaphone } from "lucide-react";
import { useData } from "@/store/data";
import { go, useSession } from "@/store/session";
import {
  directionLabelOrdre, listOrdresDG, marquerOrdreVu, ordreVuPar, ordresPourMoi, vueDeOrdre, type OrdreDG,
} from "@/store/ordresDG";
import { Empty, Panel, TableWrap } from "@/components/kit";

function quand(iso: string) {
  try {
    return new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Conakry", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  } catch { return iso; }
}

function ouvrir(o: OrdreDG) {
  marquerOrdreVu(o.id);
  go(vueDeOrdre(o), o.ref ? { highlight: o.ref } : null);
}

/** Bannière affichée aux rôles (hors DG/DGA) quand la Direction Générale a agi sur leur périmètre. */
export function OrdreDGBanner() {
  useData();
  const { role, profile } = useSession();
  if (!role || role.key === "dg" || role.key === "dga" || role.key === "administrateur") return null;
  const mine = ordresPourMoi(role.direction, profile?.id);
  if (mine.length === 0) return null;
  const shown = mine.slice(0, 3);
  return (
    <div className="ordre-dg-banner" role="status">
      <div className="ordre-dg-head">
        <Megaphone size={16} aria-hidden />
        <strong>Ordre de la Direction Générale</strong>
        <span className="ordre-dg-count">{mine.length}</span>
        <button type="button" className="btn ghost sm" onClick={() => go("ordres_dg")}>Tout voir</button>
      </div>
      {shown.map((o) => (
        <div key={o.id} className="ordre-dg-row">
          <div>
            <span className="ordre-dg-tag">Ordre {o.parRole}</span>{" "}
            <b>{o.par}</b> {o.action} — {o.objet}{o.ref ? ` ${o.ref}` : ""}{o.detail ? ` · ${o.detail}` : ""}
            <span className="rowsub"> · {quand(o.ts)}</span>
          </div>
          <div className="ordre-dg-actions">
            <button type="button" className="btn gold sm" onClick={() => ouvrir(o)}>Voir le dossier</button>
            <button type="button" className="btn ghost sm" onClick={() => marquerOrdreVu(o.id)}>Pris en compte</button>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Écran « Ordres de la Direction Générale » — chaque rôle voit ce qui le concerne, la DG voit tout. */
export function ViewOrdresDG() {
  useData();
  const { role, profile } = useSession();
  const exec = role?.key === "dg" || role?.key === "dga" || role?.key === "administrateur";
  const rows = listOrdresDG().filter((o) => exec || o.dir === role?.direction);
  return (
    <Panel
      title="Ordres de la Direction Générale"
      sub={exec
        ? "Tout ce que le DG / DGA ont engagé ou décidé — avec la direction prévenue et qui l'a pris en compte."
        : "Actions engagées ou décisions prises par le DG / DGA sur votre périmètre. Si vous étiez occupé, c'est déjà fait."}
      count={`${rows.length}`}
    >
      {rows.length === 0 ? <Empty>Aucun ordre de la Direction Générale pour le moment.</Empty> : (
        <TableWrap>
          <table>
            <thead>
              <tr><th>Quand</th><th>Émis par</th><th>Dossier</th><th>Action</th><th>Direction</th><th>Pris en compte</th><th /></tr>
            </thead>
            <tbody>
              {rows.map((o) => {
                const vu = profile?.id ? ordreVuPar(o, profile.id) : false;
                return (
                  <tr key={o.id}>
                    <td className="rowsub">{quand(o.ts)}</td>
                    <td><span className="ordre-dg-tag">Ordre {o.parRole}</span> {o.par}</td>
                    <td><div className="rowtitle">{o.objet}</div><div className="ref">{o.ref}</div></td>
                    <td className="rowsub">{o.action}{o.detail ? ` — ${o.detail}` : ""}</td>
                    <td>{directionLabelOrdre(o.dir)}</td>
                    <td className="rowsub">{o.vuPar.length ? o.vuPar.map((v) => v.nom).join(", ") : "—"}</td>
                    <td>
                      <button type="button" className="btn ghost sm" onClick={() => ouvrir(o)}>Ouvrir</button>
                      {!exec && !vu ? <button type="button" className="btn gold sm" style={{ marginLeft: 6 }} onClick={() => marquerOrdreVu(o.id)}>Pris en compte</button> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Panel>
  );
}
