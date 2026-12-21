import { fmtGNF, fmtGNF2 } from "@/lib/format";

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

export async function genererPdfFactureTransport(data: TransportInvoicePdfData): Promise<File> {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ format: "a4", unit: "mm" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const left = 18;
  const right = pageWidth - left;
  let y = 52;

  pdf.setFillColor(30, 42, 56);
  pdf.rect(0, 0, pageWidth, 38, "F");
  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(18);
  pdf.text("DC ENERGY", left, 17);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  pdf.text("FACTURE DE TRANSPORT", left, 28);
  pdf.setFontSize(8);
  pdf.text("Facture fournisseur - transport non facturé au client", left, 34);

  pdf.setTextColor(30, 42, 56);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(15);
  pdf.text(data.ref, right, 18, { align: "right" });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.text(`Émise le ${data.dateEmission}`, right, 27, { align: "right" });

  const nouvellePageContenu = () => {
    pdf.addPage();
    y = 20;
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.text(`FACTURE DE TRANSPORT - ${data.ref}`, left, y);
    pdf.setDrawColor(218, 222, 226);
    pdf.line(left, y + 4, right, y + 4);
    y += 14;
  };

  const writeField = (label: string, value: string) => {
    const lines: string[] = pdf.splitTextToSize(value || "—", pageWidth - left * 2 - 48);
    let offset = 0;
    let firstChunk = true;
    while (offset < lines.length) {
      if (y > 260) nouvellePageContenu();
      const linesAvailable = Math.max(1, Math.floor((270 - y - 2) / 5));
      const chunk = lines.slice(offset, offset + linesAvailable);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(10);
      pdf.text(firstChunk ? label : `${label} (suite)`, left, y);
      pdf.setFont("helvetica", "normal");
      pdf.text(chunk, left + 48, y);
      y += Math.max(7, chunk.length * 5 + 2);
      offset += chunk.length;
      firstChunk = false;
      if (offset < lines.length) nouvellePageContenu();
    }
  };

  pdf.setDrawColor(218, 222, 226);
  pdf.line(left, 43, right, 43);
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

  if (y > 245) {
    pdf.addPage();
    y = 22;
  }
  pdf.setFillColor(245, 242, 232);
  pdf.roundedRect(left, y + 2, right - left, 22, 2, 2, "F");
  pdf.setTextColor(30, 42, 56);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.text("MONTANT TOTAL", left + 5, y + 15);
  pdf.setFontSize(14);
  pdf.text(pdfAmount(data.montant), right - 5, y + 15, { align: "right" });

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.setTextColor(100, 108, 116);
  pdf.text(
    "Document généré par DC Energy pour le suivi de la facture transport fournisseur.",
    left,
    285
  );

  return new File([pdf.output("blob")], `facture_transport_${data.ref}.pdf`, {
    type: "application/pdf",
  });
}
