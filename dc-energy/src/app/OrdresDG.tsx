import { Megaphone } from "lucide-react";
import { DATA, commit, useData } from "@/store/data";
import { SCOPE_KEY } from "@/lib/config";
import { toast } from "@/lib/ui";
import { currentRole, go, useSession } from "@/store/session";
import {
  directionLabelOrdre, listOrdresDG, marquerOrdrePrisEnCompte, marquerOrdreVu, ordreVuPar, ordresPourMoi,
  vueDeOrdre, type OrdreDG,
} from "@/store/ordresDG";
import {
  marquerNotificationLue, ordreDGNotificationKey, traiterNotificationOrdreDG, type OrdreDGNotification,
} from "@/store/notifications";
import { Empty, Panel, TableWrap } from "@/components/kit";

function quand(iso: string) {
  try {
    return new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Conakry", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  } catch { return iso; }
}

function ouvrir(o: OrdreDG, profileId?: string) {
  marquerOrdreVu(o.id);
  const notification = notificationsPourOrdre(o).find((item) => item.profile_id === profileId);
  if (notification && profileId) {
    void marquerNotificationLue(notification).then((readAt) => {
      if (readAt) notification.read_at = readAt;
      commit();
    }).catch((error) => {
      console.error("[ordreDG] lecture notification", error);
      toast(error instanceof Error ? error.message : "La notification n'a pas pu être marquée comme lue.");
    });
  }
  const view = vueDeOrdre(o);
  const role = currentRole();
  const executive = role?.key === "dg" || role?.key === "dga" || role?.key === "administrateur";
  // DG / DGA ouvrent l'écran de la direction concernée, pas leur propre tableau de bord.
  const target = executive && o.dir && o.dir !== "dg" ? `${o.dir}:${view}` : view;
  go(target, {
    ...(o.ref ? { highlight: o.ref } : {}),
    notificationTarget: {
      sourceTable: "dce_ordres_dg",
      sourceId: o.id,
      ref: o.ref || undefined,
      title: `Ordre ${o.parRole} — ${o.objet}`,
      detail: [o.par, o.action, o.detail].filter(Boolean).join(" "),
    },
  });
}

function notificationsPourOrdre(o: OrdreDG): OrdreDGNotification[] {
  return ((DATA.notifications || []) as OrdreDGNotification[])
    .filter((n) => n.dedupe_key === ordreDGNotificationKey(o.id) && n.scope === SCOPE_KEY);
}

async function traiterNotification(n: OrdreDGNotification) {
  try {
    const processedAt = await traiterNotificationOrdreDG(n.id);
    const current = (DATA.notifications || []).find((item: OrdreDGNotification) => item.id === n.id);
    if (current) {
      current.status = "traitee";
      current.processed_at = processedAt;
    }
    commit();
    toast("Notification marquée comme traitée.");
  } catch (error) {
    console.error("[ordreDG] traitement notification", error);
    toast(error instanceof Error ? error.message : "Le traitement de la notification a échoué.");
  }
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
      {shown.map((o) => {
        const notification = notificationsPourOrdre(o).find((n) => n.profile_id === profile?.id);
        const prisEnCompte = (o.prisEnComptePar || []).some((v) => v.id === profile?.id);
        return (
          <div key={o.id} className="ordre-dg-row">
            <div>
              <span className="ordre-dg-tag">Ordre {o.parRole}</span>{" "}
              <b>{o.par}</b> {o.action} — {o.objet}{o.ref ? ` ${o.ref}` : ""}{o.detail ? ` · ${o.detail}` : ""}
              <span className="rowsub"> · {quand(o.ts)}</span>
            </div>
            <div className="ordre-dg-actions">
              <button type="button" className="btn gold sm" onClick={() => ouvrir(o, profile?.id)}>Voir le dossier</button>
              {!prisEnCompte ? <button type="button" className="btn ghost sm" onClick={() => marquerOrdrePrisEnCompte(o.id)}>Pris en compte</button> : null}
              {notification && notification.status !== "traitee"
                ? <button type="button" className="btn ghost sm" onClick={() => void traiterNotification(notification)}>Marquer comme traité</button>
                : null}
            </div>
          </div>
        );
      })}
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
              <tr><th>Quand</th><th>Émis par</th><th>Dossier</th><th>Action</th><th>Direction</th><th>Consulté par</th><th>Pris en compte par</th><th>Notification</th><th /></tr>
            </thead>
            <tbody>
              {rows.map((o) => {
                const vu = profile?.id ? ordreVuPar(o, profile.id) : false;
                const prisEnCompte = o.prisEnComptePar || [];
                const notifications = notificationsPourOrdre(o);
                return (
                  <tr key={o.id}>
                    <td className="rowsub">{quand(o.ts)}</td>
                    <td><span className="ordre-dg-tag">Ordre {o.parRole}</span> {o.par}</td>
                    <td><div className="rowtitle">{o.objet}</div><div className="ref">{o.ref}</div></td>
                    <td className="rowsub">{o.action}{o.detail ? ` — ${o.detail}` : ""}</td>
                    <td>{directionLabelOrdre(o.dir)}</td>
                    <td className="rowsub">{(o.vuPar || []).length ? o.vuPar.map((v) => v.nom).join(", ") : "—"}</td>
                    <td className="rowsub">{prisEnCompte.length ? prisEnCompte.map((v) => v.nom).join(", ") : "—"}</td>
                    <td>
                      {notifications.length === 0 ? "—" : notifications.map((n) => {
                        const peutTraiter = n.status !== "traitee" &&
                          (role?.key === "administrateur" ||
                            (role?.direction === o.dir && n.profile_id === profile?.id));
                        return (
                          <div key={n.id} style={{ marginBottom: 4 }}>
                            {n.status === "traitee"
                              ? <span className="rowsub">Traitée</span>
                              : peutTraiter
                                ? <button type="button" className="btn ghost sm" onClick={() => void traiterNotification(n)}>
                                    Marquer comme traité{exec && n.profile_id !== profile?.id ? ` · ${n.profile_id.slice(0, 8)}` : ""}
                                  </button>
                                : <span className="rowsub">À traiter</span>}
                          </div>
                        );
                      })}
                    </td>
                    <td>
                      <button type="button" className="btn ghost sm" onClick={() => ouvrir(o, profile?.id)}>Ouvrir</button>
                      {!exec && !prisEnCompte.some((v) => v.id === profile?.id)
                        ? <button type="button" className="btn gold sm" style={{ marginLeft: 6 }} onClick={() => marquerOrdrePrisEnCompte(o.id)}>Pris en compte</button>
                        : null}
                      {vu ? <span className="rowsub" style={{ marginLeft: 6 }}>Consulté</span> : null}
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
