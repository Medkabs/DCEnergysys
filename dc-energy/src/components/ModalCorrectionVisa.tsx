import { useState, type FormEvent } from "react";
import { Modal, closeModal, toast } from "@/lib/ui";
import { formatVisaLockError } from "@/lib/visaErrors";
import {
  reouvrirVisaEnregistrement,
  type TableAvecVisas,
  type VisaDefinition,
} from "@/services/visaCorrectionService";

interface ModalCorrectionVisaProps {
  tableName: TableAvecVisas;
  enregistrementId: string;
  dossierRef: string;
  visa: VisaDefinition;
  signataireActuel: string | null;
  onSuccess: () => void;
}

export function ModalCorrectionVisa({
  tableName,
  enregistrementId,
  dossierRef,
  visa,
  signataireActuel,
  onSuccess,
}: ModalCorrectionVisaProps) {
  const [motif, setMotif] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const motifValide = motif.trim().length >= 10;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!motifValide || loading) return;

    setLoading(true);
    setError(null);
    try {
      await reouvrirVisaEnregistrement({
        tableName,
        enregistrementId,
        colonnes: visa.columns,
        motif,
      });
      onSuccess();
      toast(`${visa.label} réouvert pour ${dossierRef}.`);
      setMotif("");
      closeModal();
    } catch (err) {
      setError(formatVisaLockError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      title="Réouverture exceptionnelle de visa"
      sub={`Dossier ${dossierRef} · ${visa.label}`}
      width={560}
      onClose={closeModal}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={closeModal} disabled={loading}>
            Annuler
          </button>
          <button type="submit" form="visa-correction-form" className="btn danger" disabled={!motifValide || loading}>
            {loading ? "Réouverture…" : "Réouvrir le visa"}
          </button>
        </>
      }
    >
      <form id="visa-correction-form" onSubmit={handleSubmit}>
        <div className="alert-item" style={{ border: "1px solid rgba(240, 161, 43, .3)", borderRadius: 8, padding: 10, marginBottom: 12, background: "var(--gold-light)", color: "var(--gold-dark)" }}>
          Le visa actuel ({signataireActuel || "Validé"}) sera réinitialisé pour permettre une nouvelle validation. Votre identité, la date et le motif seront consignés dans le journal d’audit.
        </div>
        <label className="field-label" htmlFor="visa-correction-motif">
          Motif détaillé <span style={{ color: "var(--red)" }}>*</span>
        </label>
        <textarea
          id="visa-correction-motif"
          className="field-input"
          rows={4}
          value={motif}
          onChange={(event) => setMotif(event.target.value)}
          placeholder="Indiquez la raison détaillée de la réouverture..."
          required
          minLength={10}
          disabled={loading}
        />
        <div className="rowsub" style={{ textAlign: "right" }}>
          {motif.trim().length} / 10 caractères minimum
        </div>
        {error ? (
          <div className="alert-item" style={{ border: "1px solid var(--red)", borderRadius: 8, padding: 10, marginTop: 10, background: "var(--red-bg)", color: "var(--red-dark)" }}>
            {error}
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
