import { useData } from "@/store/data";
import { currentRole } from "@/store/session";
import { openModal } from "@/lib/ui";
import { ModalCorrectionVisa } from "./ModalCorrectionVisa";
import {
  type TableAvecVisas,
  type VisaDefinition,
  VISAS_PAR_TABLE,
} from "@/services/visaCorrectionService";

interface SectionVisasVerrouillesProps {
  tableName: TableAvecVisas;
  record: Record<string, any>;
  onRefresh: () => void;
}

function camelCase(column: string): string {
  return column.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function valeurChamp(record: Record<string, any>, column: string): any {
  return record[column] ?? record[camelCase(column)] ?? null;
}

export function SectionVisasVerrouilles({
  tableName,
  record,
  onRefresh,
}: SectionVisasVerrouillesProps) {
  useData();
  const role = currentRole()?.key;
  const canUnlock = ["administrateur", "dg", "dga"].includes(role || "");
  if (!canUnlock || !record?.id) return null;

  const visasSignes = VISAS_PAR_TABLE[tableName].filter((visa) =>
    Boolean(valeurChamp(record, visa.signataireColumn))
  );
  if (visasSignes.length === 0) return null;

  const ouvrirModal = (visa: VisaDefinition) => {
    openModal(
      <ModalCorrectionVisa
        tableName={tableName}
        enregistrementId={record.id}
        dossierRef={record.ref || record.id}
        visa={visa}
        signataireActuel={String(valeurChamp(record, visa.signataireColumn) || "")}
        onSuccess={() => {
          for (const column of visa.columns) {
            record[column] = null;
            record[camelCase(column)] = null;
          }
          onRefresh();
        }}
      />
    );
  };

  return (
    <section style={{ marginTop: 14, border: "1px solid var(--border)", borderRadius: 8, padding: 12, background: "var(--surface-muted)" }}>
      <div className="rowsub" style={{ fontWeight: 700, textTransform: "uppercase" }}>
        Visas verrouillés — réouverture exceptionnelle
      </div>
      <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
        {visasSignes.map((visa) => (
          <button key={visa.key} type="button" className="btn ghost sm" onClick={() => ouvrirModal(visa)}>
            Réouvrir : {visa.label} ({valeurChamp(record, visa.signataireColumn)})
          </button>
        ))}
      </div>
    </section>
  );
}
