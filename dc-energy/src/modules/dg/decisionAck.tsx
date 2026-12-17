import { visaTexte } from "./decision";

export function AckChecks({
  lu,
  autorise,
  onLu,
  onAutorise,
}: {
  lu: boolean;
  autorise: boolean;
  onLu: (v: boolean) => void;
  onAutorise: (v: boolean) => void;
}) {
  return (
    <div className="decision-ack">
      <label>
        <input type="checkbox" checked={lu} onChange={(e) => onLu(e.target.checked)} />
        J'ai lu et compris ce dossier
      </label>
      <label>
        <input type="checkbox" checked={autorise} onChange={(e) => onAutorise(e.target.checked)} />
        J'autorise ce dossier
      </label>
    </div>
  );
}

export function VisaLigne({ row }: { row: any }) {
  const texte = visaTexte(row);
  if (!texte) return null;
  return <div className="decision-visa">{texte}</div>;
}
