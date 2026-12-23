/* Attachments, printing and Excel export. */
import * as XLSX from "xlsx";
import { Paperclip } from "lucide-react";
import { FILIALE } from "./config";
import { dbInsert, nextRefFrais, sb, uploadFile } from "./db";
import { escapeHtml, uid } from "./format";
import { toast } from "./ui";
import { DATA } from "@/store/data";
import { getSession } from "@/store/session";

/** Office, spreadsheet, text and image types accepted wherever a document is attached. */
export const ACCEPT_DOCUMENTS = [
  "image/*",
  "image/png", "image/jpeg", "image/webp", "image/gif", "image/bmp", "image/tiff", "image/heic", "image/heif", "image/avif",
  ".png", ".jpg", ".jpeg", ".jfif", ".webp", ".gif", ".bmp", ".tif", ".tiff", ".heic", ".heif", ".avif",
  "application/pdf", ".pdf",
  ".doc", ".docx",
  ".xls", ".xlsx", ".xlsm", ".csv",
  ".ppt", ".pptx",
  ".txt", ".rtf",
  ".odt", ".ods", ".odp",
].join(",");

/** Spreadsheet files for imports that are read as a table (rapprochement bancaire). */
export const ACCEPT_TABLEURS = ".xlsx,.xls,.xlsm,.csv,.ods";

/**
 * Uploads a file and returns the stored attachment value: a JSON string {name, url}
 * (same format as the original, so existing database values keep working).
 * Every uploaded document is also auto-archived for the Secrétariat Général's smart filing.
 */
export async function uploadAttachment(file: File | null | undefined, folder: string): Promise<string> {
  if (!file) return "";
  const url = await uploadFile(file, folder);
  if (!url) return "";
  const result = JSON.stringify({ name: file.name, url });
  if (folder !== "archives") {
    try {
      const s = getSession();
      const { data: ref, error: refError } = await sb.rpc("next_archive_ref");
      if (refError || !ref) {
        console.error("[auto-archive] Impossible de réserver une référence", refError);
        return result;
      }
      const newA: any = {
        id: uid("arc"), ref, filiale: FILIALE, type: folder || "Autre", description: file.name,
        fichier: result,
        direction: s.role?.direction === "comptable" ? "comptabilite" : s.role?.direction || null,
        annee: new Date().getFullYear(), auto: true,
        creePar: s.role?.person || null, dateCreation: DATA.today,
      };
      DATA.archives = DATA.archives || [];
      const ins = await dbInsert("archives", {
        ref,
        filiale: newA.filiale,
        type: newA.type,
        description: newA.description,
        fichier: newA.fichier,
        direction: newA.direction,
        annee: newA.annee,
        auto: true,
        cree_par: newA.creePar,
        date_creation: new Date().toISOString(),
      });

      if (!ins) {
        console.error("[auto-archive] Échec de création de l'archive automatique", {
          ref,
          type: newA.type,
          direction: newA.direction,
        });
      } else {
        newA.id = ins.id;
        DATA.archives.push(newA);
      }
    } catch (error) {
      console.error("[auto-archive] Échec de préparation ou création de l'archive automatique", { folder, error });
    }
  }
  return result;
}

/** Parses a stored attachment (JSON {name,url} or legacy plain filename). */
export function parsePJ(raw: any): { name: string; url: string | null } | null {
  if (!raw) return null;
  if (typeof raw === "object") return { name: raw.name || "Document", url: raw.url || null };
  try {
    const o = JSON.parse(raw);
    if (o && typeof o === "object") return { name: o.name || "Document", url: o.url || null };
  } catch { /* legacy: plain filename */ }
  return { name: String(raw), url: null };
}

/** Opens a stored attachment (works for http URLs and local data URLs). */
export function openPJ(raw: any) {
  const pj = parsePJ(raw);
  if (!pj?.url) {
    toast("Aucun fichier consultable — seul le nom du document a été conservé.");
    return;
  }

  if (pj.url.startsWith("data:")) {
    const w = window.open();
    if (!w) {
      toast("Autorisez les fenêtres pop-up pour consulter ce document.");
      return;
    }

    w.document.write(
      `<title>${escapeHtml(pj.name)}</title><iframe src="${pj.url}" style="border:0;width:100%;height:100%;position:fixed;inset:0"></iframe>`
    );
    return;
  }

  const chemin = cheminDocument(pj.url);
  if (!chemin) {
    const w = window.open(pj.url, "_blank", "noopener");
    if (!w) {
      toast("Impossible d'ouvrir le document. Vérifiez les fenêtres pop-up.");
    }
    return;
  }

  // Open the tab synchronously so the browser does not block it after the async request.
  const w = window.open("", "_blank");
  if (!w) {
    toast("Autorisez les fenêtres pop-up pour consulter ce document.");
    return;
  }
  w.opener = null;

  try {
    w.document.title = "Ouverture du document";
    w.document.body.innerHTML =
      '<p style="font-family:Arial,sans-serif;padding:24px">Chargement du document...</p>';
  } catch {
    // The loading message is optional and must not prevent opening the document.
  }

  void (async () => {
    try {
      const { data, error } = await sb.storage
        .from("documents")
        .createSignedUrl(chemin, 600);

      if (error) throw error;
      if (!data?.signedUrl) {
        throw new Error("Supabase n'a retourné aucun lien de consultation.");
      }

      if (w.closed) {
        toast("Le document a été préparé, mais l'onglet a été fermé.");
        return;
      }

      w.location.replace(data.signedUrl);
    } catch (error: any) {
      console.error("[openPJ] Échec de création du lien signé :", { chemin, error });
      if (!w.closed) w.close();

      const message = error?.message || "Erreur inconnue";
      if (
        error?.statusCode === "403" ||
        error?.status === 403 ||
        /permission|denied|unauthorized|not authorized/i.test(message)
      ) {
        toast("Accès refusé : votre profil ne dispose pas des droits nécessaires pour consulter ce document.");
      } else if (error?.statusCode === "404" || error?.status === 404) {
        toast("Document introuvable dans le stockage Supabase.");
      } else {
        toast(`Impossible d'ouvrir le document : ${message}`);
      }
    }
  })();
}

/** Storage path inside the private "documents" bucket, from a stored link. */
function cheminDocument(url: string): string | null {
  const m = url.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/documents\/([^?#]+)/);
  if (m) return decodeURIComponent(m[1]);
  if (
    !url.startsWith("/")
    && !/^https?:\/\//i.test(url)
    && url.includes("/")
    && !url.split("/").some((segment) => segment === "." || segment === "..")
  ) return url;
  return null;
}

/** Attachment chip/link (original: pjLabel). */
export function PJ({ value, label }: { value: any; label?: string }) {
  const pj = parsePJ(value);
  if (!pj) return null;
  return pj.url ? (
    <a className="pj-link" href="#" onClick={(e) => { e.preventDefault(); openPJ(value); }} title={pj.name}>
      <Paperclip size={12} /> {label || pj.name}
    </a>
  ) : (
    <span className="pj-link muted" title={pj.name}><Paperclip size={12} /> {label || pj.name}</span>
  );
}

/** HTML string version of PJ, for printable documents. */
export function pjLabelHtml(raw: any): string {
  const pj = parsePJ(raw);
  if (!pj) return "";
  return pj.url && !pj.url.startsWith("data:")
    ? `<a href="${escapeHtml(pj.url)}" target="_blank" rel="noopener">${escapeHtml(pj.name)}</a>`
    : escapeHtml(pj.name);
}

/**
 * Opens a print window with a full HTML document (original: window.open + document.write + print()).
 * Pass a full "<html>…</html>" document, or a body fragment that will be wrapped.
 */
export function printHtml(html: string, title = "Document DC Energy") {
  const w = window.open("", "_blank");
  if (!w) { toast("⚠ Fenêtre d'impression bloquée — autorisez les pop-ups pour ce site."); return; }
  const full = /<html[\s>]/i.test(html)
    ? html
    : `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
       <style>body{font-family:Inter,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#1a2133;font-size:12px;margin:24px}
       table{width:100%;border-collapse:collapse}th,td{border:1px solid #dde1e8;padding:6px 8px;text-align:left}th{background:#0a1a2f;color:#fff}</style>
       </head><body onload="window.print()">${html}</body></html>`;
  w.document.open();
  w.document.write(full);
  w.document.close();
}

/** Generic export of a table to an .xlsx file. */
export function exportToExcel(filename: string, headers: string[], rows: any[][]) {
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Export");
  XLSX.writeFile(wb, `${filename}_${String(DATA.today).replace(/\//g, "-")}.xlsx`);
  toast(`Export "${filename}" téléchargé.`);
}
