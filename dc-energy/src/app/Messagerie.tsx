/*
 * Messagerie interne — UI matched to Kourako Immo standalone
 * (two-pane portal, named groups, DMs, file attachments).
 * Persistence: messages and chat groups in Supabase. Read markers stay on this device.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Check, Download, FileText, MessageSquare, Paperclip, Pencil, Phone, Send, Trash2, Users, Video, X } from "lucide-react";
import { lancerAppel, type AppelKind } from "@/lib/appels";
import { FILIALE } from "@/lib/config";
import { ACCEPT_DOCUMENTS } from "@/lib/documents";
import { dbDelete, dbInsert, dbSelect, dbUpdate, dbUpsert, sb } from "@/lib/db";
import { makeInitials, uid } from "@/lib/format";
import { toast } from "@/lib/ui";
import { DATA, commit, loadProfiles, useData } from "@/store/data";
import { fromDbMessage } from "@/store/mappers";
import { roleShortLabel } from "@/store/roles";
import { currentProfile, currentRole } from "@/store/session";

export type MessageFichier = { name: string; mime: string; size: number; dataUrl?: string; path?: string; url?: string };
export type ChatGroup = {
  id: string;
  channel: string;
  name: string;
  memberIds: string[];
  createdBy: string;
  createdAt: string;
};

const GROUP_CHANNEL = FILIALE;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 4;
const FICHIERS_KEY = "dce_msg_fichiers";

function loadFichiersCache(): Record<string, MessageFichier[]> {
  try {
    return JSON.parse(localStorage.getItem(FICHIERS_KEY) || "{}") || {};
  } catch {
    return {};
  }
}
function fichiersFor(id: string, fromRow?: MessageFichier[]) {
  if (fromRow?.length) return fromRow;
  return loadFichiersCache()[id];
}

/* Unread ---------------------------------------------------------------- */
type MessagerieUnread = {
  profileId: string;
  count: number;
  channels: Record<string, boolean>;
  conversations: string[];
};
const EMPTY_MESSAGERIE_UNREAD: MessagerieUnread = {
  profileId: "",
  count: 0,
  channels: {},
  conversations: [],
};
let unread = EMPTY_MESSAGERIE_UNREAD;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function useMessagerieUnread() {
  const getSnapshot = () => unread.profileId === myId() ? unread : EMPTY_MESSAGERIE_UNREAD;
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getSnapshot,
    getSnapshot,
  );
}

function myId(): string {
  return currentProfile()?.id || "";
}
function me() {
  return currentRole()?.person || "";
}
const vuKey = (channel: string) => `dce_msg_vu__${myId()}__${channel}`;
const ancienneVuKey = (channel: string) => "dce_msg_vu__" + channel;
function marquerVu(channel: string) {
  localStorage.setItem(vuKey(channel), new Date().toISOString());
}
function dernierVu(channel: string) {
  const key = vuKey(channel);
  const profileReadAt = localStorage.getItem(key);
  if (profileReadAt) return profileReadAt;
  const legacyReadAt = localStorage.getItem(ancienneVuKey(channel));
  if (!legacyReadAt) return "1970-01-01T00:00:00Z";
  localStorage.setItem(key, legacyReadAt);
  localStorage.removeItem(ancienneVuKey(channel));
  return legacyReadAt;
}

let groupsCache: ChatGroup[] = [];

function mapGroup(r: any): ChatGroup {
  return {
    id: r.id,
    channel: r.channel,
    name: r.name,
    memberIds: Array.isArray(r.member_ids) ? r.member_ids : [],
    createdBy: r.created_by || "",
    createdAt: r.created_at,
  };
}

async function chargerGroupes(): Promise<ChatGroup[]> {
  const { data, error } = await dbSelect("chat_groupes", { order: "created_at" });
  if (error || !data) return groupsCache;
  groupsCache = data.map(mapGroup);
  return groupsCache;
}

async function enregistrerGroupe(g: ChatGroup): Promise<boolean> {
  const ok = await dbUpsert(
    "chat_groupes",
    [{
      id: g.id,
      channel: g.channel,
      name: g.name,
      member_ids: g.memberIds,
      created_by: g.createdBy,
    }],
    "channel",
  );

  if (!ok) {
    toast("Le groupe n'a pas été enregistré pour les autres postes.");
    return false;
  }

  groupsCache = groupsCache.some((x) => x.channel === g.channel)
    ? groupsCache.map((x) => x.channel === g.channel ? g : x)
    : [...groupsCache, g];

  return true;
}

/** Alertes de circuit, pas un texte saisi dans la messagerie. */
function estMessageAutomatique(contenu: unknown): boolean {
  const t = String(contenu || "").trim();
  if (!t) return false;
  if (/📌?\s*ORDRE\s+(DG|DGA)\b/i.test(t)) return true;
  if (/^(📅|📞)\s/.test(t)) return true;
  if (/^\[[^\]]+\]/.test(t)) return true;
  return /^(Commande client|Décaissement|Sortie d'argent|Dossier employé|Contrat de travail|Congé |Intention de commande|Autorisation de paiement|Demande d'achat|Fournisseur retenu|Demande de congé|Alertes RH)\b/.test(t);
}

function canSeeChannel(channel: string, id: string, groups: ChatGroup[]) {
  if (channel === GROUP_CHANNEL) return true;
  if (channel.startsWith("DM:") && channel.includes(id)) return true;
  if (channel.startsWith("GRP:")) {
    const g = groups.find((x) => x.channel === channel);
    if (g) return g.memberIds.includes(id);
    return channel.includes(id);
  }
  return false;
}

export async function rafraichirBadgeMessagerie() {
  if (!currentProfile()) return;
  const id = myId();
  const groups = await chargerGroupes();
  try {
    const [g, d] = await Promise.all([
      dbSelect("messages", { eq: { channel: GROUP_CHANNEL }, order: "created_at", ascending: false, limit: 50 }),
      dbSelect("messages", { ilike: ["channel", `%${id}%`], order: "created_at", ascending: false, limit: 100 }),
    ]);
    const all = [...(g.data || []), ...(d.data || [])];
    let count = 0;
    const channels: Record<string, boolean> = {};
    all.forEach((m: any) => {
      if (estMessageAutomatique(m.contenu)) return;
      if (m.auteur === me()) return;
      if (!canSeeChannel(m.channel, id, groups)) return;
      if (new Date(m.created_at) > new Date(dernierVu(m.channel))) {
        count++;
        channels[m.channel] = true;
      }
    });
    const seen = new Set<string>();
    const conversations: string[] = [];
    groups.forEach((gr) => {
      if (gr.memberIds.includes(id) && !seen.has(gr.channel)) {
        seen.add(gr.channel);
        conversations.push(gr.channel);
      }
    });
    (d.data || []).forEach((m: any) => {
      if ((m.channel.startsWith("GRP:") || m.channel.startsWith("DM:")) && canSeeChannel(m.channel, id, groups) && !seen.has(m.channel)) {
        seen.add(m.channel);
        conversations.push(m.channel);
      }
    });
    unread = { profileId: id, count, channels, conversations };
    DATA.messagerieNonLu = count;
    DATA.messagerieCanauxNonLus = channels;
    DATA.messagerieConversations = conversations;
    emit();
  } catch {
    /* badge must never break the app */
  }
}

/* Channels -------------------------------------------------------------- */
function dmChannel(otherId: string) {
  return "DM:" + [myId(), otherId].sort().join("|");
}

function interlocuteurs() {
  return (DATA.profilesComptes || [])
    .filter((c: any) => c.actif !== false && c.id !== currentProfile()?.id)
    .map((c: any) => ({ id: c.id, person: c.full_name || c.email, label: roleShortLabel(c.role) }))
    .sort((a: any, b: any) => a.person.localeCompare(b.person));
}

function nomsDe(ids: string[]) {
  const comptes = DATA.profilesComptes || [];
  return ids.map((id) => {
    const c = comptes.find((x: any) => x.id === id);
    return c ? c.full_name || c.email : "?";
  });
}

function groupByChannel(channel: string, groups: ChatGroup[]) {
  return groups.find((g) => g.channel === channel);
}

function participants(channel: string, groups: ChatGroup[]): string[] {
  if (channel.startsWith("DM:")) {
    return channel.slice(3).split("|").filter((x) => x !== myId());
  }
  if (channel.startsWith("GRP:")) {
    const g = groupByChannel(channel, groups);
    if (g) return g.memberIds.filter((x) => x !== myId());
    return channel.slice(4).split("|").filter((x) => x !== myId());
  }
  return [];
}

function auteurColor(auteur: string) {
  const palette = ["#1c3f77", "#8a2626", "#276029", "#4f3b7a", "#8a6520"];
  let h = 0;
  for (const ch of String(auteur || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}

function formatSize(n: number) {
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} Ko`;
  return `${(n / (1024 * 1024)).toFixed(1)} Mo`;
}

function readFileAsAttachment(file: File): Promise<MessageFichier> {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_FILE_BYTES) {
      reject(new Error(`« ${file.name} » dépasse ${formatSize(MAX_FILE_BYTES)}.`));
      return;
    }
    const reader = new FileReader();
    reader.onload = () =>
      resolve({
        name: file.name,
        mime: file.type || "application/octet-stream",
        size: file.size,
        dataUrl: String(reader.result || ""),
      });
    reader.onerror = () => reject(new Error(`Impossible de lire « ${file.name} ».`));
    reader.readAsDataURL(file);
  });
}

async function chargerMessages(channel: string) {
  const { data, error } = await dbSelect("messages", { eq: { channel }, order: "created_at", limit: 200 });
  if (!error && data) {
    DATA.messages = (DATA.messages || []).filter((m: any) => m.channel !== channel).concat(
      data.map((r: any) => {
        const m = fromDbMessage(r);
        const fichiers = fichiersFor(m.id, m.fichiers);
        return fichiers?.length ? { ...m, fichiers } : m;
      }),
    );
    commit();
  }
}

async function deposerPiece(f: MessageFichier): Promise<MessageFichier> {
  if (f.path) return { name: f.name, mime: f.mime, size: f.size, path: f.path };
  if (!f.dataUrl) return { name: f.name, mime: f.mime, size: f.size };
  const blob = await (await fetch(f.dataUrl)).blob();
  const safe = f.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `messagerie/${Date.now()}_${safe}`;
  const { error } = await sb.storage.from("documents").upload(path, blob, { contentType: f.mime || undefined, upsert: false });
  if (error) throw new Error(error.message);
  return { name: f.name, mime: f.mime, size: f.size, path };
}

/** Les alertes de circuit vont dans les notifications, pas dans la messagerie. */
export async function envoyerAuxRoles(roles: string[], contenu: string): Promise<number> {
  void contenu;
  const destinataires = (DATA.profilesComptes || []).filter((c: any) =>
    c.actif !== false && roles.includes(c.role) && c.id !== currentProfile()?.id);
  return destinataires.length;
}

/** DM simple (invitation réunion, etc.). */
export async function envoyerDm(profileId: string, contenu: string): Promise<void> {
  if (!profileId || !contenu.trim()) return;
  await envoyerMessage(contenu.trim(), dmChannel(profileId));
}

async function envoyerMessage(contenu: string, channel: string, fichiers: MessageFichier[] = []) {
  const r = currentRole();
  let pieces: MessageFichier[] = [];
  try {
    pieces = [];
    for (const f of fichiers) pieces.push(await deposerPiece(f));
  } catch (e) {
    toast(e instanceof Error ? e.message : "Échec de l'envoi du fichier.");
    return;
  }
  const msg: any = {
    id: uid("msg"),
    channel,
    auteur: r.person,
    auteurId: myId(),
    roleLabel: r.label,
    contenu,
    createdAt: new Date().toISOString(),
    ...(pieces.length ? { fichiers: pieces } : {}),
  };
  DATA.messages = DATA.messages || [];
  DATA.messages.push(msg);
  commit();
  marquerVu(channel);
  rafraichirBadgeMessagerie();
  const row: any = { channel, auteur: msg.auteur, auteur_id: msg.auteurId, role_label: msg.roleLabel, contenu: msg.contenu };
  if (pieces.length) row.fichiers = pieces;
  const inserted = await dbInsert("messages", row);
  if (inserted && inserted.id) {
    msg.id = inserted.id;
    msg.createdAt = inserted.created_at || msg.createdAt;
    commit();
  } else {
    DATA.messages = DATA.messages.filter((x: any) => x !== msg);
    toast("Échec de l'envoi du message — réessaie de l'envoyer.");
    commit();
  }
}

function heure(iso: string) {
  try {
    return new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function MessageAttachments({ fichiers, mine }: { fichiers?: MessageFichier[]; mine?: boolean }) {
  const [hrefs, setHrefs] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancel = false;
    (fichiers || []).forEach(async (f, i) => {
      const key = f.path || f.dataUrl || `${f.name}-${i}`;
      if (f.dataUrl) {
        if (!cancel) setHrefs((h) => ({ ...h, [key]: f.dataUrl! }));
        return;
      }
      if (!f.path) return;
      const { data } = await sb.storage.from("documents").createSignedUrl(f.path, 60 * 60);
      if (!cancel && data?.signedUrl) setHrefs((h) => ({ ...h, [key]: data.signedUrl }));
    });
    return () => { cancel = true; };
  }, [fichiers]);
  if (!fichiers?.length) return null;
  return (
    <div className={`msg-files ${mine ? "mine" : ""}`}>
      {fichiers.map((f, i) => {
        const key = f.path || f.dataUrl || `${f.name}-${i}`;
        const href = hrefs[key] || f.url || "";
        const isImg = f.mime.startsWith("image/");
        return (
          <a key={key} className="msg-file" href={href || undefined} download={f.name} title={f.name}>
            {isImg && href ? <img src={href} alt={f.name} className="msg-file-img" /> : <FileText size={14} />}
            <span className="msg-file-meta">
              <span className="msg-file-name">{f.name}</span>
              <span className="msg-file-size">
                {formatSize(f.size)} · <Download size={10} />
              </span>
            </span>
          </a>
        );
      })}
    </div>
  );
}

/* Modal ----------------------------------------------------------------- */
function MessagerieModal({ onClose }: { onClose: () => void }) {
  const data = useData();
  const badge = useMessagerieUnread();
  const [channel, setChannel] = useState(GROUP_CHANNEL);
  const [picker, setPicker] = useState<"none" | "dm" | "group">("none");
  const [selection, setSelection] = useState<string[]>([]);
  const [groupName, setGroupName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editVal, setEditVal] = useState("");
  const [text, setText] = useState("");
  const [pendingFiles, setPendingFiles] = useState<MessageFichier[]>([]);
  const [renaming, setRenaming] = useState(false);
  const [renameVal, setRenameVal] = useState("");
  const [chatGroups, setChatGroups] = useState<ChatGroup[]>([]);
  const [profilesLoading, setProfilesLoading] = useState(true);
  const [profilesFailed, setProfilesFailed] = useState(false);
  /** On narrow screens: list of channels vs active thread. */
  const [mobilePane, setMobilePane] = useState<"list" | "thread">("list");
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const people = useMemo(() => interlocuteurs(), [data.profilesComptes]);
  const peopleStatus = profilesLoading
    ? "Chargement des profils…"
    : profilesFailed
      ? "Impossible de charger les profils. Ferme et rouvre la messagerie pour réessayer."
      : "Aucun autre compte actif. Une fiche Employé seule ne peut pas recevoir de message : demande à un administrateur de créer son compte.";

  const open = async (ch: string, pane: "list" | "thread" = "thread") => {
    setEditing(null);
    setPicker("none");
    setChannel(ch);
    setPendingFiles([]);
    setRenaming(false);
    setMobilePane(pane);
    await chargerMessages(ch);
    if (pane === "thread") {
      marquerVu(ch);
      rafraichirBadgeMessagerie();
    }
  };

  const openPicker = (mode: "dm" | "group") => {
    setPicker((p) => {
      const next = p === mode ? "none" : mode;
      setMobilePane(next === "none" ? "list" : "thread");
      return next;
    });
    setSelection([]);
    if (mode === "group") setGroupName("");
  };

  useEffect(() => {
    void (async () => {
      setChatGroups(await chargerGroupes());
      await rafraichirBadgeMessagerie();
      const unreadChannels = Object.keys(unread.channels);
      const cibleDemandee = ouvrirSur;
      const cible = cibleDemandee || unreadChannels[0] || GROUP_CHANNEL;
      const mobile = window.matchMedia("(max-width: 720px)").matches;
      await open(cible, mobile && !cibleDemandee ? "list" : "thread");
      ouvrirSur = null;
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const ok = await loadProfiles();
        if (!active) return;
        if (ok) commit();
        else {
          setProfilesFailed(true);
          toast("Impossible de charger les profils pour la messagerie.");
        }
      } catch (error) {
        console.error("[messagerie] Échec du chargement des profils", error);
        if (active) {
          setProfilesFailed(true);
          toast("Impossible de charger les profils pour la messagerie.");
        }
      } finally {
        if (active) setProfilesLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let rt: any = null;
    const reload = async () => {
      await chargerMessages(channel);
      marquerVu(channel);
      rafraichirBadgeMessagerie();
    };
    rt = sb
      .channel("dce-messagerie-" + channel)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `channel=eq.${channel}` }, (payload: any) => {
        DATA.messages = DATA.messages || [];
        if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
          const m = fromDbMessage(payload.new);
          const i = DATA.messages.findIndex((x: any) => x.id === m.id);
          if (i > -1) DATA.messages[i] = m;
          else DATA.messages.push(m);
        } else if (payload.eventType === "DELETE") {
          DATA.messages = DATA.messages.filter((x: any) => x.id !== payload.old.id);
        }
        marquerVu(channel);
        commit();
        rafraichirBadgeMessagerie();
      })
      .subscribe();
    const poll = setInterval(reload, 25000);
    return () => {
      clearInterval(poll);
      sb.removeChannel(rt);
    };
  }, [channel]);

  const list = (data.messages || [])
    .filter((m: any) => m.channel === channel && !estMessageAutomatique(m.contenu))
    .sort((a: any, b: any) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [list.length, channel, pendingFiles.length]);

  const isDM = channel.startsWith("DM:");
  const isGrp = channel.startsWith("GRP:");
  const currentGroup = isGrp ? chatGroups.find((g) => g.channel === channel) : undefined;
  const others = participants(channel, chatGroups);
  const titre = isDM
    ? `Message privé — ${nomsDe(others)[0] || "?"}`
    : isGrp
      ? currentGroup?.name || `Groupe — ${nomsDe(others).join(", ")}`
      : `Discussion de groupe — ${GROUP_CHANNEL}`;
  const sousTitre = isDM
    ? "Conversation privée — visible seulement par vous deux."
    : isGrp
      ? `${others.length + 1} participants · ${nomsDe(others).join(", ") || "vous seul"}`
      : `Visible par tous les postes de ${GROUP_CHANNEL}.`;

  const send = () => {
    const v = text.trim();
    if (!v && pendingFiles.length === 0) return;
    envoyerMessage(v || (pendingFiles.length ? `📎 ${pendingFiles.map((f) => f.name).join(", ")}` : ""), channel, pendingFiles);
    setText("");
    setPendingFiles([]);
  };

  const saveEdit = async (id: string) => {
    const v = editVal.trim();
    if (!v) return;
    const m = (DATA.messages || []).find((x: any) => x.id === id);
    const prev = m?.contenu;
    if (m) m.contenu = v;
    setEditing(null);
    commit();
    const ok = await dbUpdate("messages", id, { contenu: v }, "id");
    if (!ok && m) {
      m.contenu = prev;
      toast("Échec — le message n'a pas pu être modifié, réessaie.");
      commit();
    }
  };

  const remove = (id: string) => {
    if (!window.confirm("Supprimer ce message ?\nIl sera retiré de la conversation pour tout le monde.")) return;
    const idx = (DATA.messages || []).findIndex((x: any) => x.id === id);
    const removed = idx >= 0 ? DATA.messages[idx] : null;
    if (idx >= 0) DATA.messages.splice(idx, 1);
    commit();
    dbDelete("messages", id, "id").then((ok) => {
      if (!ok && removed) {
        DATA.messages.splice(idx, 0, removed);
        toast("Échec de la suppression du message — rien n'a été supprimé, réessaie.");
        commit();
      }
    });
  };

  const demarrerDm = () => {
    if (selection.length === 0) {
      toast("Sélectionne au moins un destinataire.");
      return;
    }
    if (selection.length === 1) {
      const ch = dmChannel(selection[0]);
      setSelection([]);
      open(ch);
      return;
    }
    setPicker("group");
    toast("Pour plusieurs personnes, donne un nom au groupe.");
  };

  const creerGroupe = async () => {
    const name = groupName.trim();

    if (!name) {
      toast("Donne un nom au groupe.");
      return;
    }
    if (selection.length < 1) {
      toast("Ajoute au moins un collaborateur.");
      return;
    }

    const id = crypto.randomUUID();
    const memberIds = [...new Set([myId(), ...selection])];
    const ch = `GRP:${id}`;

    const group: ChatGroup = {
      id,
      channel: ch,
      name,
      memberIds,
      createdBy: myId(),
      createdAt: new Date().toISOString(),
    };

    const saved = await enregistrerGroupe(group);

    if (!saved) return;

    setChatGroups([...chatGroups, group]);

    await envoyerMessage(`Groupe « ${name} » créé.`, ch);

    setGroupName("");
    setSelection([]);
    await open(ch);

    toast(`Groupe « ${name} » créé.`);
  };

  const appeler = async (kind: AppelKind) => {
    const ids = channel === GROUP_CHANNEL ? people.map((p: any) => p.id) : participants(channel, chatGroups);
    const cibles = ids.map((id) => ({ id, nom: nomsDe([id])[0] })).filter((c) => c.nom !== "?");
    if (!cibles.length) { toast("Aucun correspondant à appeler dans cette conversation."); return; }
    const ok = await lancerAppel(cibles, kind, cibles.length > 1 ? titre : "");
    if (ok) void envoyerMessage(`📞 ${kind === "video" ? "Appel vidéo" : "Appel vocal"}${cibles.length > 1 ? " de groupe" : ""} lancé par ${me()} — réponds depuis l'alerte d'appel.`, channel);
  };

  const saveRename = () => {
    const name = renameVal.trim();
    if (!name || !currentGroup) return;
    const next = chatGroups.map((g) => (g.channel === channel ? { ...g, name } : g));
    setChatGroups(next);
    const updated = next.find((g) => g.channel === channel);
    if (updated) void enregistrerGroupe(updated);
    setRenaming(false);
    toast("Nom du groupe mis à jour.");
  };

  const onPickFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const room = MAX_FILES - pendingFiles.length;
    if (room <= 0) {
      toast(`Maximum ${MAX_FILES} fichiers par message.`);
      return;
    }
    const slice = Array.from(files).slice(0, room);
    try {
      const next: MessageFichier[] = [];
      for (const f of slice) next.push(await readFileAsAttachment(f));
      setPendingFiles((prev) => [...prev, ...next]);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Échec de lecture du fichier.");
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  const groupes = chatGroups.filter((g) => g.memberIds.includes(myId()));
  const legacyGroupes = badge.conversations.filter((c) => c.startsWith("GRP:") && !groupes.some((g) => g.channel === c));
  const listedDm = new Set(people.map((p: any) => dmChannel(p.id)));
  const orphanDms = badge.conversations.filter((c) => c.startsWith("DM:") && !listedDm.has(c));
  const dot = (ch: string) => (badge.channels[ch] ? <span className="msg-unread" /> : null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return createPortal(
    <div
      className="msg-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="msg-modal" role="dialog" aria-modal="true">
        <div className="msg-modal-header">
          <div>
            <h3>Messagerie interne</h3>
            <div className="msg-sub">{GROUP_CHANNEL} — discussions d'équipe et messages privés</div>
          </div>
          <button className="msg-close" onClick={onClose} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>
        <div className={`msg-layout msg-pane-${mobilePane}`} style={{ flex: 1, minHeight: 0 }}>
          <aside className="msg-side">
            <button className={`msg-chan ${channel === GROUP_CHANNEL && picker === "none" ? "active" : ""}`} onClick={() => open(GROUP_CHANNEL)}>
              <span className="msg-av">
                <Users size={14} />
              </span>
              <span>
                <div>{GROUP_CHANNEL}</div>
                <div className="mc-sub">Discussion de groupe</div>
              </span>
              {dot(GROUP_CHANNEL)}
            </button>

            <button
              className="msg-btn-ghost"
              onClick={() => openPicker("group")}
            >
              <Users size={13} /> {picker === "group" ? "Annuler" : "Créer un groupe…"}
            </button>
            <button
              className="msg-btn-ghost"
              style={{ marginTop: 4 }}
              onClick={() => openPicker("dm")}
            >
              <MessageSquare size={13} /> {picker === "dm" ? "Annuler" : "Message privé…"}
            </button>

            {(groupes.length > 0 || legacyGroupes.length > 0) && <div className="ms-label">Mes groupes</div>}
            {groupes.map((g) => (
              <button key={g.channel} className={`msg-chan ${channel === g.channel && picker === "none" ? "active" : ""}`} onClick={() => open(g.channel)}>
                <span className="msg-av">
                  <Users size={13} />
                </span>
                <span className="msg-chan-text">
                  <div className="msg-chan-ellipsis">{g.name}</div>
                  <div className="mc-sub">{g.memberIds.length} membres</div>
                </span>
                {dot(g.channel)}
              </button>
            ))}
            {legacyGroupes.map((c) => (
              <button key={c} className={`msg-chan ${channel === c && picker === "none" ? "active" : ""}`} onClick={() => open(c)}>
                <span className="msg-av">
                  <Users size={13} />
                </span>
                <span className="msg-chan-ellipsis">{nomsDe(participants(c, chatGroups)).join(", ")}</span>
                {dot(c)}
              </button>
            ))}

            <div className="ms-label">Collaborateurs</div>
            {people.length === 0 && orphanDms.length === 0 && <div className="msg-empty-side">{peopleStatus}</div>}
            {people.map((p: any) => {
              const ch = dmChannel(p.id);
              return (
                <button key={p.id} className={`msg-chan ${channel === ch && picker === "none" ? "active" : ""}`} onClick={() => open(ch)}>
                  <span className="msg-av">{makeInitials(p.person)}</span>
                  <span className="msg-chan-text">
                    <div>{p.person}</div>
                    <div className="mc-sub">{p.label}</div>
                  </span>
                  {dot(ch)}
                </button>
              );
            })}
            {orphanDms.map((c) => {
              const autres = participants(c, chatGroups);
              const titre = nomsDe(autres).join(", ") || "Message privé";
              return (
                <button key={c} className={`msg-chan ${channel === c && picker === "none" ? "active" : ""}`} onClick={() => open(c)}>
                  <span className="msg-av">{makeInitials(titre)}</span>
                  <span className="msg-chan-text">
                    <div>{titre}</div>
                    <div className="mc-sub">Message privé</div>
                  </span>
                  {dot(c)}
                </button>
              );
            })}
          </aside>

          <section className="msg-main">
            {picker === "group" ? (
              <div className="msg-picker">
                <button type="button" className="msg-back" onClick={() => { setPicker("none"); setMobilePane("list"); }} aria-label="Retour aux conversations">
                  <ArrowLeft size={16} /> Conversations
                </button>
                <div className="msg-rowtitle">Créer un groupe</div>
                <div className="msg-rowsub">Choisis un nom et ajoute les collaborateurs.</div>
                <label className="msg-field">
                  <span>Nom du groupe</span>
                  <input
                    type="text"
                    className="msg-input"
                    placeholder="Ex. Opérations Conakry"
                    value={groupName}
                    maxLength={60}
                    autoFocus
                    onChange={(e) => setGroupName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        creerGroupe();
                      }
                    }}
                  />
                </label>
                <div className="ms-label" style={{ paddingLeft: 0 }}>
                  Membres
                </div>
                {people.length === 0 ? <div className="msg-empty-side">{peopleStatus}</div> : people.map((p: any) => (
                  <label key={p.id} className="msg-pick-row">
                    <input
                      type="checkbox"
                      checked={selection.includes(p.id)}
                      onChange={() => setSelection((s) => (s.includes(p.id) ? s.filter((x) => x !== p.id) : [...s, p.id]))}
                    />
                    {p.person} <span className="msg-muted">— {p.label}</span>
                  </label>
                ))}
                <div className="msg-pick-footer">
                  <span className="msg-rowsub">
                    {selection.length} membre{selection.length > 1 ? "s" : ""} (+ toi)
                  </span>
                  <button className="msg-btn-gold" onClick={creerGroupe}>
                    Créer le groupe
                  </button>
                </div>
              </div>
            ) : picker === "dm" ? (
              <div className="msg-picker">
                <button type="button" className="msg-back" onClick={() => { setPicker("none"); setMobilePane("list"); }} aria-label="Retour aux conversations">
                  <ArrowLeft size={16} /> Conversations
                </button>
                <div className="msg-rowtitle">Nouveau message privé</div>
                <div className="msg-rowsub">Sélectionne un collaborateur (ou plusieurs pour créer un groupe nommé).</div>
                {people.length === 0 ? <div className="msg-empty-side">{peopleStatus}</div> : people.map((p: any) => (
                  <label key={p.id} className="msg-pick-row">
                    <input
                      type="checkbox"
                      checked={selection.includes(p.id)}
                      onChange={() => setSelection((s) => (s.includes(p.id) ? s.filter((x) => x !== p.id) : [...s, p.id]))}
                    />
                    {p.person} <span className="msg-muted">— {p.label}</span>
                  </label>
                ))}
                <div className="msg-pick-footer">
                  <span className="msg-rowsub">
                    {selection.length} sélectionné{selection.length > 1 ? "s" : ""}
                  </span>
                  <button className="msg-btn-gold" onClick={demarrerDm}>
                    {selection.length > 1 ? "Continuer vers un groupe" : "Démarrer"}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="msg-head">
                  <button
                    type="button"
                    className="msg-back"
                    onClick={() => { setPicker("none"); setMobilePane("list"); }}
                    aria-label="Retour aux conversations"
                  >
                    <ArrowLeft size={16} /> Conversations
                  </button>
                  {renaming && currentGroup ? (
                    <div className="msg-rename">
                      <input className="msg-input" value={renameVal} autoFocus maxLength={60} onChange={(e) => setRenameVal(e.target.value)} onKeyDown={(e) => e.key === "Enter" && saveRename()} />
                      <button className="msg-btn-gold-xs" onClick={saveRename}>
                        <Check size={12} /> OK
                      </button>
                      <button className="msg-btn-ghost-xs" onClick={() => setRenaming(false)}>
                        Annuler
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="msg-head-row">
                        <div className="msg-rowtitle">{titre}</div>
                        <button className="msg-btn-ghost-xs msg-call-action-vocal" title="Appel vocal" onClick={() => void appeler("audio")}>
                          <Phone size={12} /> Appeler
                        </button>
                        <button className="msg-btn-ghost-xs msg-call-action-video" title="Appel vidéo" onClick={() => void appeler("video")}>
                          <Video size={12} /> Vidéo
                        </button>
                        {currentGroup && (
                          <button
                            className="msg-btn-ghost-xs"
                            title="Renommer le groupe"
                            onClick={() => {
                              setRenameVal(currentGroup.name);
                              setRenaming(true);
                            }}
                          >
                            <Pencil size={12} /> Renommer
                          </button>
                        )}
                      </div>
                      <div className="msg-rowsub">{sousTitre}</div>
                    </>
                  )}
                </div>
                <div className="msg-list" ref={listRef}>
                  {list.length === 0 && <div className="msg-empty">Aucun message pour l'instant — envoie le premier.</div>}
                  {list.map((m: any) => {
                    const mine = m.auteurId === myId() || m.auteur === me();
                    return (
                      <div key={m.id} className={`msg ${mine ? "mine" : ""}`}>
                        <div className="meta" style={{ color: auteurColor(m.auteur) }}>
                          {m.auteur} <span>— {m.roleLabel}</span>
                        </div>
                        {editing === m.id ? (
                          <div className="msg-edit">
                            <textarea className="msg-edit-input" rows={2} value={editVal} autoFocus onChange={(e) => setEditVal(e.target.value)} />
                            <div className="msg-edit-actions">
                              <button className="msg-btn-ghost-xs" onClick={() => setEditing(null)}>
                                Annuler
                              </button>
                              <button className="msg-btn-gold-xs" onClick={() => saveEdit(m.id)}>
                                <Check size={12} /> Enregistrer
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className={`msg-bubble-row ${mine ? "mine" : ""}`}>
                            {mine && (
                              <div className="tools">
                                <button
                                  title="Modifier"
                                  onClick={() => {
                                    setEditing(m.id);
                                    setEditVal(m.contenu || "");
                                  }}
                                >
                                  <Pencil size={13} />
                                </button>
                                <button title="Supprimer" onClick={() => remove(m.id)}>
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            )}
                            <div className={`bubble${/Appel manqué/i.test(String(m.contenu || "")) ? " msg-appel-manque" : ""}`}>
                              {m.contenu}
                              <MessageAttachments fichiers={m.fichiers} mine={mine} />
                            </div>
                          </div>
                        )}
                        <div className="time">{heure(m.createdAt)}</div>
                      </div>
                    );
                  })}
                </div>
                {pendingFiles.length > 0 && (
                  <div className="msg-pending">
                    {pendingFiles.map((f, i) => (
                      <span key={`${f.name}-${i}`} className="msg-pending-chip">
                        <FileText size={12} />
                        <span className="msg-chan-ellipsis">{f.name}</span>
                        <button type="button" aria-label="Retirer" onClick={() => setPendingFiles((p) => p.filter((_, j) => j !== i))}>
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="msg-compose">
                  <input ref={fileRef} type="file" accept={ACCEPT_DOCUMENTS} multiple hidden onChange={(e) => onPickFiles(e.target.files)} />
                  <button type="button" className="msg-attach" title="Joindre un fichier" onClick={() => fileRef.current?.click()}>
                    <Paperclip size={16} />
                  </button>
                  <textarea
                    rows={1}
                    placeholder="Écrire un message… (Maj+Entrée pour aller à la ligne)"
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value);
                      e.target.style.height = "auto";
                      e.target.style.height = Math.min(e.target.scrollHeight, 120) + "px";
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        send();
                      }
                    }}
                  />
                  <button className="msg-btn-gold" onClick={send}>
                    <Send size={14} /> Envoyer
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}

let setOpenExternal: ((v: boolean) => void) | null = null;
let ouvrirSur: string | null = null;
let messagerieOuvertureDemandee = false;

function demanderOuvertureMessagerie(open: boolean) {
  messagerieOuvertureDemandee = open;
  setOpenExternal?.(open);
}

export function openMessagerieModal() {
  demanderOuvertureMessagerie(true);
}

/** Opens a direct conversation with another account. */
export function ouvrirConversation(profileId: string) {
  const me = currentProfile()?.id || "";
  if (!me || !profileId || me === profileId) return;
  ouvrirSur = "DM:" + [me, profileId].sort().join("|");
  demanderOuvertureMessagerie(false);
  setTimeout(() => demanderOuvertureMessagerie(true), 0);
}

/** Mounted once in Shell — owns open state for the portal modal. */
export function MessagerieHost() {
  const [open, setOpen] = useState(messagerieOuvertureDemandee);
  useEffect(() => {
    setOpenExternal = (value) => {
      messagerieOuvertureDemandee = value;
      setOpen(value);
    };
    if (messagerieOuvertureDemandee) setOpen(true);
    return () => {
      setOpenExternal = null;
    };
  }, []);
  if (!open) return null;
  return <MessagerieModal onClose={() => demanderOuvertureMessagerie(false)} />;
}
