import React from "react";
import { ExternalLink, FileQuestion } from "lucide-react";
import { formatBytes, openExternally } from "../../services/tauriApi";

interface UnsupportedViewProps {
  fileName: string;
  filePath: string;
  fileSize: number;
  mime: string;
  modifiedMs: number | null;
  reason: string;
}

export const UnsupportedView: React.FC<UnsupportedViewProps> = ({
  fileName,
  filePath,
  fileSize,
  mime,
  modifiedMs,
  reason,
}) => {
  const modifiedLabel = modifiedMs
    ? new Date(modifiedMs).toLocaleString()
    : "Desconocida";

  return (
    <div className="unsupported-viewport">
      <div className="unsupported-card">
        <FileQuestion size={44} className="unsupported-icon" />
        <h2>{fileName}</h2>
        <p className="unsupported-reason">{reason}</p>

        <dl className="metadata-grid">
          <dt>Tipo MIME</dt>
          <dd>{mime}</dd>
          <dt>Tamaño</dt>
          <dd>{formatBytes(fileSize)}</dd>
          <dt>Modificado</dt>
          <dd>{modifiedLabel}</dd>
          <dt>Ruta</dt>
          <dd className="metadata-path">{filePath}</dd>
        </dl>

        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void openExternally(filePath)}
        >
          <ExternalLink size={15} />
          Abrir con aplicación predeterminada
        </button>
      </div>
    </div>
  );
};
