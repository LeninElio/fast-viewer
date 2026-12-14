import React, { useEffect, useRef, useState } from "react";
import { Keyboard, RotateCcw, X } from "lucide-react";
import {
  BackgroundSettings,
  UpdateBackgroundSettingsInput,
} from "../services/tauriApi";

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

const SHORTCUT_PRESETS = ["Ctrl+Alt+O", "Ctrl+Shift+O", "Alt+Space", "Ctrl+Alt+Space"];

function formatKeyEventToShortcut(e: KeyboardEvent): string | null {
  const modifiers: string[] = [];
  if (e.ctrlKey) modifiers.push("Ctrl");
  if (e.altKey) modifiers.push("Alt");
  if (e.shiftKey) modifiers.push("Shift");
  if (e.metaKey) modifiers.push("Super");

  // Require at least one modifier so a single letter doesn't hijack global typing
  if (modifiers.length === 0) return null;

  const code = e.code;
  if (
    code === "ControlLeft" ||
    code === "ControlRight" ||
    code === "AltLeft" ||
    code === "AltRight" ||
    code === "ShiftLeft" ||
    code === "ShiftRight" ||
    code === "MetaLeft" ||
    code === "MetaRight"
  ) {
    return null;
  }

  let keyName: string | null = null;
  if (code === "Space") {
    keyName = "Space";
  } else if (code.startsWith("Key") && code.length === 4) {
    keyName = code.slice(3);
  } else if (code.startsWith("Digit") && code.length === 6) {
    keyName = code.slice(5);
  } else if (/^F([1-9]|1[0-2])$/.test(code)) {
    keyName = code;
  } else if (
    code === "Tab" ||
    code === "Enter" ||
    code === "Backspace" ||
    code === "Insert" ||
    code === "Home" ||
    code === "End" ||
    code === "PageUp" ||
    code === "PageDown"
  ) {
    keyName = code;
  }

  if (!keyName) return null;
  return [...modifiers, keyName].join("+");
}

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  backgroundSettings: BackgroundSettings;
  backgroundError: string | null;
  onChange: (patch: Partial<AppSettings>) => void;
  onUpdateBackground: (patch: UpdateBackgroundSettingsInput) => void;
  onReset: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  backgroundSettings,
  backgroundError,
  onChange,
  onUpdateBackground,
  onReset,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [recordingShortcut, setRecordingShortcut] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      setRecordingShortcut(false);
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!recordingShortcut) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecordingShortcut(false);
        return;
      }
      const formatted = formatKeyEventToShortcut(e);
      if (formatted) {
        setRecordingShortcut(false);
        onUpdateBackground({ globalShortcut: formatted });
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recordingShortcut, onUpdateBackground]);

  const isPreset = SHORTCUT_PRESETS.includes(backgroundSettings.globalShortcut);

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog"
      aria-labelledby="settings-title"
      onCancel={(e) => {
        e.preventDefault();
        if (recordingShortcut) {
          setRecordingShortcut(false);
          return;
        }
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
            <p className="settings-subtitle">
              Preferencias de lectura, apariencia y ejecución en segundo plano
            </p>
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
            <h3>Segundo plano y acceso rápido</h3>

            <div className="settings-row">
              <div className="settings-label">
                <strong>Mantener en segundo plano al cerrar</strong>
                <span>
                  Oculta la ventana en la bandeja del sistema en lugar de cerrar la app
                </span>
              </div>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={backgroundSettings.keepInBackground}
                  onChange={(e) =>
                    onUpdateBackground({ keepInBackground: e.target.checked })
                  }
                />
                <span className="switch-track" aria-hidden="true" />
              </label>
            </div>

            <div className="settings-row">
              <div className="settings-label">
                <strong>Iniciar con Windows</strong>
                <span>Arranca automáticamente en segundo plano al iniciar sesión</span>
              </div>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={backgroundSettings.autostartEnabled}
                  onChange={(e) =>
                    onUpdateBackground({ autostartEnabled: e.target.checked })
                  }
                />
                <span className="switch-track" aria-hidden="true" />
              </label>
            </div>

            <div className="settings-row">
              <div className="settings-label">
                <strong>Atajo de teclado global</strong>
                <span>
                  Abre el archivo seleccionado en el Explorador (o el selector de archivos)
                </span>
              </div>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={backgroundSettings.globalShortcutEnabled}
                  onChange={(e) =>
                    onUpdateBackground({ globalShortcutEnabled: e.target.checked })
                  }
                />
                <span className="switch-track" aria-hidden="true" />
              </label>
            </div>

            {backgroundSettings.globalShortcutEnabled && (
              <div className="settings-row">
                <div className="settings-label">
                  <strong>Combinación del atajo global</strong>
                  <span>
                    {recordingShortcut
                      ? "Pulsa una combinación (ej. Ctrl+Alt+O) o Esc para cancelar"
                      : "Funciona incluso cuando Fast Viewer está en segundo plano"}
                  </span>
                </div>
                <div className="shortcut-controls">
                  <select
                    className="settings-select"
                    value={isPreset ? backgroundSettings.globalShortcut : "__custom__"}
                    onChange={(e) => {
                      if (e.target.value !== "__custom__") {
                        setRecordingShortcut(false);
                        onUpdateBackground({ globalShortcut: e.target.value });
                      }
                    }}
                    aria-label="Seleccionar atajo global predefinido"
                  >
                    {SHORTCUT_PRESETS.map((preset) => (
                      <option key={preset} value={preset}>
                        {preset}
                      </option>
                    ))}
                    {!isPreset && (
                      <option value="__custom__">
                        {backgroundSettings.globalShortcut}
                      </option>
                    )}
                  </select>
                  <button
                    type="button"
                    className={`shortcut-recorder-btn ${recordingShortcut ? "recording" : ""}`}
                    onClick={() => setRecordingShortcut((v) => !v)}
                    title="Grabar combinación de teclas personalizada"
                  >
                    <Keyboard size={13} />
                    <span>{recordingShortcut ? "Pulsando..." : "Grabar"}</span>
                  </button>
                </div>
              </div>
            )}

            {backgroundError && (
              <div className="settings-error-banner" role="alert">
                {backgroundError}
              </div>
            )}
          </section>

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
                <span>Abrir rápido (global)</span>
                <kbd>
                  {backgroundSettings.globalShortcutEnabled
                    ? backgroundSettings.globalShortcut
                    : "Desactivado"}
                </kbd>
              </div>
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
