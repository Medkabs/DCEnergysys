import { DATA } from "@/store/data";
import { openPJ, parsePJ, printHtml } from "@/lib/documents";
import { escapeHtml, fmtGNF, fmtGNF2 } from "@/lib/format";

function fichierPdfFactureTransport(ref: string): any | null {
  const paiement = (DATA.paiements || []).find((x: any) => x.dossierRef === ref);
  const piece = (paiement?.piecesJointes || []).find(
    (x: any) => x?.nom === "Facture transport (système)"
  );
  return parsePJ(piece?.fichier)?.url ? piece.fichier : null;
}

export function factureTransportPdfDisponible(ref: string): boolean {
  return fichierPdfFactureTransport(ref) != null;
}

export function imprimerFactureTransport(ref: string) {
  const fichierPdf = fichierPdfFactureTransport(ref);
  if (fichierPdf) {
    openPJ(fichierPdf);
    return;
  }

  const f = (DATA.facturesTransport || []).find((x: any) => x.ref === ref);
  if (!f) return;
  const e = escapeHtml;
  printHtml(`
    <html><head><meta charset="utf-8"><title>${e(f.ref)}</title>
    <style>
      body{font-family:Arial,sans-serif;padding:50px;color:#111;}
      .entete{text-align:center;margin-bottom:30px;}
      h1{font-size:18px;text-transform:uppercase;}
      table{width:100%;border-collapse:collapse;margin-top:30px;}
      td,th{padding:8px;border:1px solid #ccc;font-size:13px;text-align:left;}
      .total{font-weight:bold;background:#f5f5f5;}
    </style></head>
    <body>
      <div class="entete"><h1>Facture Transport fournisseur — ${e(f.ref)}</h1><div>DC Energy</div><div>Facture fournisseur. Le transport n'est pas facturé au client.</div></div>
      <table>
        <tr><td><b>BL correspondant</b></td><td>${e(f.blRef)}</td></tr>
        <tr><td><b>Client</b></td><td>${e(f.client)}</td></tr>
        <tr><td><b>Transporteur</b></td><td>${e(f.transporteur)}</td></tr>
        <tr><td><b>Destination</b></td><td>${e(f.destination || "—")}</td></tr>
        <tr><td><b>Quantité</b></td><td>${f.quantite ? Number(f.quantite).toLocaleString("fr-FR") + " L" : "—"}</td></tr>
        <tr><td><b>Prix / litre</b></td><td>${f.prixLitre ? fmtGNF2(f.prixLitre) : "—"}</td></tr>
        <tr class="total"><td><b>Montant total</b></td><td>${fmtGNF(f.montant)}</td></tr>
      </table>
    </body></html>`);
}
