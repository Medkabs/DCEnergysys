import { fmtGNF, fmtGNF2 } from "@/lib/format";
import { publicAssetUrl } from "@/lib/config";

export interface TransportInvoicePdfData {
  ref: string;
  numeroFacture: string;
  dateEmission: string;
  transporteur: string;
  client: string;
  blRef: string;
  destination: string | null;
  depotOrigine: string | null;
  quantite: number;
  modeTarif: string;
  prixLitre: number | null;
  montantForfait: number | null;
  montant: number;
  modalitePaiement: string;
  beneficiaireAdresse: string;
  motif: string;
  emisPar: string;
}

function pdfAmount(value: number): string {
  return fmtGNF(value).replace(/[\u00a0\u202f]/g, " ");
}

async function chargerPapierEntete(): Promise<Uint8Array> {
  const response = await fetch(publicAssetUrl("dc-energy-letterhead.jpg"));
  if (!response.ok) {
    throw new Error(`Papier à en-tête DC Energy introuvable (${response.status}).`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

export async function genererPdfFactureTransport(data: TransportInvoicePdfData): Promise<File> {
  const { jsPDF } = await import("jspdf");
  const letterhead = await chargerPapierEntete();
  const pdf = new jsPDF({ format: "a4", unit: "mm" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const left = 18;
  const right = pageWidth - left;
  const contentBottom = 244;
  let y = 0;

  const appliquerPapierEntete = () => {
    pdf.addImage(letterhead, "JPEG", 0, 0, pageWidth, pageHeight, "dc-energy-letterhead", "FAST");
  };

  const enteteContenu = (continuation = false) => {
    appliquerPapierEntete();
    pdf.setTextColor(27, 112, 170);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(14);
    pdf.text(
      continuation ? "FACTURE DE TRANSPORT — SUITE" : "FACTURE DE TRANSPORT",
      left,
      62
    );
    pdf.setDrawColor(239, 43, 52);
    pdf.setLineWidth(1);
    pdf.line(left, 67, right, 67);
    pdf.setLineWidth(0.2);
    pdf.setFontSize(9);
    pdf.setTextColor(82, 91, 103);
    pdf.text(`Référence DC Energy : ${data.ref}`, left, 76);
    pdf.text(`Émise le ${data.dateEmission}`, right, 76, { align: "right" });
    y = 87;
  };

  enteteContenu();

  const nouvellePageContenu = () => {
    pdf.addPage();
    enteteContenu(true);
  };

  const writeField = (label: string, value: string) => {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    const valueX = left + 52;
    const lines: string[] = pdf.splitTextToSize(value || "—", right - valueX);
    let offset = 0;
    let firstChunk = true;
    while (offset < lines.length) {
      if (y > contentBottom - 8) nouvellePageContenu();
      const linesAvailable = Math.max(1, Math.floor((contentBottom - y - 2) / 5.2));
      const chunk = lines.slice(offset, offset + linesAvailable);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(9);
      pdf.setTextColor(27, 112, 170);
      pdf.text(firstChunk ? label : `${label} (suite)`, left, y);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(10);
      pdf.setTextColor(39, 48, 60);
      pdf.text(chunk, valueX, y);
      y += Math.max(9, chunk.length * 5.2 + 4);
      offset += chunk.length;
      firstChunk = false;
      if (offset < lines.length) {
        pdf.setDrawColor(220, 229, 236);
        pdf.line(left, y - 3, right, y - 3);
        nouvellePageContenu();
      }
    }
    pdf.setDrawColor(220, 229, 236);
    pdf.line(left, y - 3, right, y - 3);
  };

  writeField("N° facture fournisseur", data.numeroFacture);
  writeField("Transporteur / bénéficiaire", data.transporteur);
  writeField("Client(s)", data.client);
  writeField("Bon(s) de livraison", data.blRef);
  writeField("Dépôt d'origine", data.depotOrigine || "—");
  writeField("Destination", data.destination || "—");
  writeField("Quantité transportée", `${data.quantite.toLocaleString("fr-FR")} L`);
  writeField(
    data.modeTarif === "litre" ? "Prix par litre" : "Forfait",
    data.modeTarif === "litre"
      ? (data.prixLitre != null ? fmtGNF2(data.prixLitre) : "—")
      : (data.montantForfait != null ? pdfAmount(data.montantForfait) : "—")
  );
  writeField("Modalité de paiement", data.modalitePaiement);
  writeField("Adresse du bénéficiaire", data.beneficiaireAdresse);
  writeField("Motif", data.motif);
  writeField("Émise par", data.emisPar);

  if (y + 30 > contentBottom) nouvellePageContenu();
  pdf.setFillColor(232, 246, 253);
  pdf.setDrawColor(27, 150, 211);
  pdf.roundedRect(left, y + 2, right - left, 27, 2, 2, "FD");
  pdf.setFillColor(239, 43, 52);
  pdf.roundedRect(left, y + 2, 4, 27, 1, 1, "F");
  pdf.setTextColor(27, 112, 170);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.text("MONTANT TOTAL À PAYER", left + 9, y + 18);
  pdf.setTextColor(35, 45, 58);
  pdf.setFontSize(14);
  pdf.text(pdfAmount(data.montant), right - 5, y + 18, { align: "right" });

  return new File([pdf.output("blob")], `facture_transport_${data.ref}.pdf`, {
    type: "application/pdf",
  });
}
