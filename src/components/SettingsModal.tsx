import React, { useEffect, useRef } from "react";
import { RotateCcw, X } from "lucide-react";

export type ThemePreference = "system" | "light" | "dark";
export type FontScale = "sm" | "md" | "lg";
export type MarkdownWidth = "compact" | "standard" | "wide";

export interface AppSettings {
  theme: ThemePreference;
  showMinimap: boolean;
  defaultPdfZoom: number;
  fontScale: FontScale;
  markdownWidth: MarkdownWidth;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "system",
  showMinimap: true,
  defaultPdfZoom: 1.15,
  fontScale: "md",
  markdownWidth: "standard",
};

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  onReset: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  onChange,
  onReset,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog"
      aria-labelledby="settings-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onClose();
        }
      }}
    >
      <div className="settings-panel">
        <header className="settings-header">
          <div>
            <h2 id="settings-title">Configuración</h2>
            <p className="settings-subtitle">Preferencias de lectura y apariencia</p>
          </div>
          <button
            type="button"
            className="titlebar-tool-btn"
            onClick={onClose}
            title="Cerrar (Esc)"
            aria-label="Cerrar configuración"
          >
            <X size={16} />
          </button>
        </header>

        <div className="settings-body">
          <section className="settings-section">
            <h3>Apariencia</h3>

            <div className="settings-row">
              <div className="settings-label">
                <strong>Tema de color</strong>
                <span>Usa el esquema del sistema, claro u oscuro One Dark</span>
              </div>
              <div className="segmented-control" role="radiogroup" aria-label="Tema de color">
                {(
                  [
                    { value: "system", label: "Sistema" },
                    { value: "light", label: "Claro" },
                    { value: "dark", label: "One Dark" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={settings.theme === opt.value}
                    className={`segmented-btn ${settings.theme === opt.value ? "active" : ""}`}
                    onClick={() => onChange({ theme: opt.value })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="settings-row">
              <div className="settings-label">
                <strong>Mostrar minimapa</strong>
                <span>Panel lateral de secciones, miniaturas PDF o mapa de código</span>
              </div>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={settings.showMinimap}
                  onChange={(e) => onChange({ showMinimap: e.target.checked })}
                />
                <span className="switch-track" aria-hidden="true" />
              </label>
            </div>
          </section>

          <section className="settings-section">
            <h3>Lectura y documentos</h3>

            <div className="settings-row">
              <div className="settings-label">
                <strong>Zoom inicial de PDF</strong>
                <span>Escala aplicada al abrir nuevos documentos PDF</span>
              </div>
              <select
                className="settings-select"
                value={settings.defaultPdfZoom}
                onChange={(e) => onChange({ defaultPdfZoom: Number(e.target.value) })}
                aria-label="Zoom inicial de PDF"
              >
                <option value={0.85}>85%</option>
                <option value={1}>100%</option>
                <option value={1.15}>115%</option>
                <option value={1.25}>125%</option>
                <option value={1.5}>150%</option>
              </select>
            </div>

            <div className="settings-row">
              <div className="settings-label">
                <strong>Tamaño de fuente</strong>
                <span>Aplica a documentos Markdown y visor de código</span>
              </div>
              <div className="segmented-control" role="radiogroup" aria-label="Tamaño de fuente">
                {(
                  [
                    { value: "sm", label: "Pequeño" },
                    { value: "md", label: "Normal" },
                    { value: "lg", label: "Grande" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={settings.fontScale === opt.value}
                    className={`segmented-btn ${settings.fontScale === opt.value ? "active" : ""}`}
                    onClick={() => onChange({ fontScale: opt.value })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="settings-row">
              <div className="settings-label">
                <strong>Ancho de lectura (Markdown)</strong>
                <span>Longitud máxima de línea en documentos renderizados</span>
              </div>
              <div
                className="segmented-control"
                role="radiogroup"
                aria-label="Ancho de lectura Markdown"
              >
                {(
                  [
                    { value: "compact", label: "Compacto" },
                    { value: "standard", label: "Estándar" },
                    { value: "wide", label: "Amplio" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={settings.markdownWidth === opt.value}
                    className={`segmented-btn ${settings.markdownWidth === opt.value ? "active" : ""}`}
                    onClick={() => onChange({ markdownWidth: opt.value })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className="settings-section">
            <h3>Atajos de teclado</h3>
            <div className="shortcuts-grid">
              <div className="shortcut-item">
                <span>Abrir archivo</span>
                <kbd>Ctrl + O</kbd>
              </div>
              <div className="shortcut-item">
                <span>Mostrar / ocultar minimapa</span>
                <kbd>Ctrl + M</kbd>
              </div>
              <div className="shortcut-item">
                <span>Cerrar pestaña actual</span>
                <kbd>Ctrl + W</kbd>
              </div>
              <div className="shortcut-item">
                <span>Cambiar de pestaña</span>
                <kbd>Ctrl + Tab</kbd>
              </div>
              <div className="shortcut-item">
                <span>Buscar en PDF</span>
                <kbd>Ctrl + F</kbd>
              </div>
              <div className="shortcut-item">
                <span>Abrir configuración</span>
                <kbd>Ctrl + ,</kbd>
              </div>
            </div>
          </section>
        </div>

        <footer className="settings-footer">
          <button type="button" className="btn" onClick={onReset}>
            <RotateCcw size={14} />
            Restablecer valores
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Listo
          </button>
        </footer>
      </div>
    </dialog>
  );
};
