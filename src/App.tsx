import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  AlertCircle,
  FilePlus2,
  Map as MapIcon,
  Moon,
  RefreshCw,
  Settings,
  Sun,
  Upload,
} from "lucide-react";
import appIcon from "./assets/app-icon.png";
import {
  AppSettings,
  DEFAULT_SETTINGS,
  SettingsModal,
  ThemePreference,
} from "./components/SettingsModal";
import {
  BackgroundSettings,
  DEFAULT_BACKGROUND_SETTINGS,
  UpdateBackgroundSettingsInput,
  ViewPayload,
  closeFile,
  getBackgroundSettings,
  getSyntaxCss,
  loadDocument,
  onFileDrop,
  onFsChanged,
  onOpenExternalFiles,
  onTriggerOpenDialog,
  openPaths,
  pickFiles,
  takeInitialPaths,
  updateBackgroundSettings,
} from "./services/tauriApi";
import { DocumentTab, TabBar } from "./components/TabBar";
import { PdfViewer } from "./components/viewers/PdfViewer";
import { HtmlViewer } from "./components/viewers/HtmlViewer";
import { ImageViewer } from "./components/viewers/ImageViewer";
import { CodeViewer } from "./components/viewers/CodeViewer";
import { UnsupportedView } from "./components/viewers/UnsupportedView";

interface TabViewState {
  page?: number;
  zoom?: number;
  scrollTop?: number;
}

const SETTINGS_STORAGE_KEY = "fv-settings";

function loadStoredSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    const storedScheme = localStorage.getItem("color-scheme");
    const themeFromScheme: ThemePreference =
      storedScheme === "dark" || storedScheme === "light" ? storedScheme : "system";
    if (!raw) {
      return { ...DEFAULT_SETTINGS, theme: themeFromScheme };
    }
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      theme: parsed.theme ?? themeFromScheme,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function applyThemePreference(theme: ThemePreference) {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  try {
    if (theme === "system") {
      localStorage.removeItem("color-scheme");
      if (meta) meta.content = "light dark";
    } else {
      localStorage.setItem("color-scheme", theme);
      if (meta) meta.content = theme;
    }
  } catch {
    if (meta) meta.content = theme === "system" ? "light dark" : theme;
  }
}

function getNextToggleTheme(current: ThemePreference): ThemePreference {
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const effective = current === "system" ? (systemDark ? "dark" : "light") : current;
  return effective === "dark" ? "light" : "dark";
}

function fileNameFromPath(p: string): string {
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

export default function App() {
  const [tabs, setTabs] = useState<DocumentTab[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [payloads, setPayloads] = useState<Record<string, ViewPayload>>({});
  const [loadingPath, setLoadingPath] = useState<string | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(loadStoredSettings);
  const [backgroundSettings, setBackgroundSettings] = useState<BackgroundSettings>(
    DEFAULT_BACKGROUND_SETTINGS,
  );
  const [backgroundError, setBackgroundError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);

  const showMinimap = settings.showMinimap;

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleUpdateBackground = useCallback(
    async (patch: UpdateBackgroundSettingsInput) => {
      setBackgroundError(null);
      try {
        const next = await updateBackgroundSettings(patch);
        setBackgroundSettings(next);
      } catch (err) {
        setBackgroundError(String(err));
      }
    },
    [],
  );

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
    void handleUpdateBackground({
      keepInBackground: DEFAULT_BACKGROUND_SETTINGS.keepInBackground,
      globalShortcutEnabled: DEFAULT_BACKGROUND_SETTINGS.globalShortcutEnabled,
      globalShortcut: DEFAULT_BACKGROUND_SETTINGS.globalShortcut,
    });
  }, [handleUpdateBackground]);

  const handleToggleTheme = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      theme: getNextToggleTheme(prev.theme),
    }));
  }, []);

  // Persist and apply settings (theme + CSS variables)
  useEffect(() => {
    applyThemePreference(settings.theme);
    const root = document.documentElement;
    const docFont =
      settings.fontScale === "sm" ? "13px" : settings.fontScale === "lg" ? "16px" : "14.5px";
    const codeFont =
      settings.fontScale === "sm" ? "12px" : settings.fontScale === "lg" ? "14.5px" : "13px";
    const mdWidth =
      settings.markdownWidth === "compact"
        ? "720px"
        : settings.markdownWidth === "wide"
          ? "1080px"
          : "860px";

    root.style.setProperty("--doc-font-size", docFont);
    root.style.setProperty("--code-font-size", codeFont);
    root.style.setProperty("--markdown-max-width", mdWidth);

    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  // Store per-tab scroll/page/zoom in a ref so scrolling never triggers App re-renders
  const viewStateRef = useRef<Record<string, TabViewState>>({});

  // Inject syntect light/dark CSS once
  useEffect(() => {
    let styleEl: HTMLStyleElement | null = null;
    getSyntaxCss()
      .then((css) => {
        styleEl = document.createElement("style");
        styleEl.setAttribute("data-syntect", "true");
        styleEl.textContent = css;
        document.head.appendChild(styleEl);
      })
      .catch(() => {});
    return () => {
      styleEl?.remove();
    };
  }, []);

  const loadFilePayload = useCallback(async (filePath: string) => {
    setLoadingPath(filePath);
    setDocError(null);
    try {
      const payload = await loadDocument(filePath);
      setPayloads((prev) => ({ ...prev, [filePath]: payload }));
      setTabs((prev) =>
        prev.map((t) => (t.path === filePath ? { ...t, deleted: false } : t)),
      );
    } catch (err) {
      setDocError(String(err));
    } finally {
      setLoadingPath((curr) => (curr === filePath ? null : curr));
    }
  }, []);

  const openFileTab = useCallback(
    (filePath: string, name?: string) => {
      const fileName = name ?? fileNameFromPath(filePath);
      setTabs((prev) => {
        if (prev.some((t) => t.path === filePath)) {
          return prev;
        }
        return [...prev, { path: filePath, name: fileName }];
      });
      setActivePath(filePath);
      void loadFilePayload(filePath);
    },
    [loadFilePayload],
  );

  const handleOpenPaths = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) return;
      setDocError(null);
      try {
        const res = await openPaths(paths);
        for (const file of res.files) {
          openFileTab(file.path, file.name);
        }
      } catch (err) {
        setDocError(String(err));
      }
    },
    [openFileTab],
  );

  const isPickingRef = useRef(false);

  const handlePickFiles = useCallback(async () => {
    if (isPickingRef.current) return;
    isPickingRef.current = true;
    try {
      const picked = await pickFiles();
      await handleOpenPaths(picked);
    } catch (err) {
      setDocError(String(err));
    } finally {
      isPickingRef.current = false;
    }
  }, [handleOpenPaths]);

  const closeTabs = useCallback(
    (pathsToClose: string[], preferredActivePath?: string | null) => {
      if (pathsToClose.length === 0) return;
      const closeSet = new Set(pathsToClose);
      const nextTabs = tabs.filter((t) => !closeSet.has(t.path));

      let nextActive = activePath;
      if (activePath && closeSet.has(activePath)) {
        if (
          preferredActivePath &&
          nextTabs.some((t) => t.path === preferredActivePath)
        ) {
          nextActive = preferredActivePath;
        } else {
          const firstClosedIdx = tabs.findIndex((t) => closeSet.has(t.path));
          const fallback =
            nextTabs[Math.min(Math.max(firstClosedIdx, 0), nextTabs.length - 1)] ??
            null;
          nextActive = fallback ? fallback.path : null;
        }
      }

      setTabs(nextTabs);
      if (nextActive !== activePath) {
        setActivePath(nextActive);
        if (nextActive && !payloads[nextActive]) {
          void loadFilePayload(nextActive);
        }
      }

      setPayloads((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const p of pathsToClose) {
          if (p in next) {
            delete next[p];
            changed = true;
          }
        }
        return changed ? next : prev;
      });

      for (const p of pathsToClose) {
        delete viewStateRef.current[p];
        void closeFile(p).catch(() => {});
      }
    },
    [tabs, activePath, payloads, loadFilePayload],
  );

  const handleCloseTab = useCallback(
    (pathToClose: string) => {
      closeTabs([pathToClose]);
    },
    [closeTabs],
  );

  const handleCloseLeft = useCallback(
    (targetPath: string) => {
      const idx = tabs.findIndex((t) => t.path === targetPath);
      if (idx <= 0) return;
      closeTabs(
        tabs.slice(0, idx).map((t) => t.path),
        targetPath,
      );
    },
    [tabs, closeTabs],
  );

  const handleCloseRight = useCallback(
    (targetPath: string) => {
      const idx = tabs.findIndex((t) => t.path === targetPath);
      if (idx === -1 || idx >= tabs.length - 1) return;
      closeTabs(
        tabs.slice(idx + 1).map((t) => t.path),
        targetPath,
      );
    },
    [tabs, closeTabs],
  );

  const handleCloseAll = useCallback(() => {
    closeTabs(
      tabs.map((t) => t.path),
      null,
    );
  }, [tabs, closeTabs]);

  // Load background & global shortcut settings from Rust backend
  useEffect(() => {
    getBackgroundSettings()
      .then(setBackgroundSettings)
      .catch(() => {});
  }, []);

  // Open files passed via CLI args ("Abrir con..." / shortcut) on startup
  useEffect(() => {
    takeInitialPaths()
      .then((res) => {
        for (const file of res.files) {
          openFileTab(file.path, file.name);
        }
      })
      .catch(() => {});
  }, [openFileTab]);

  // Listen to files opened via global shortcut (Explorer selection) or second instance
  useEffect(() => {
    let unlistenFiles: (() => void) | null = null;
    let unlistenDialog: (() => void) | null = null;

    onOpenExternalFiles((paths) => {
      void handleOpenPaths(paths);
    })
      .then((fn) => {
        unlistenFiles = fn;
      })
      .catch(() => {});

    onTriggerOpenDialog(() => {
      void handlePickFiles();
    })
      .then((fn) => {
        unlistenDialog = fn;
      })
      .catch(() => {});

    return () => {
      unlistenFiles?.();
      unlistenDialog?.();
    };
  }, [handleOpenPaths, handlePickFiles]);

  // Native Tauri v2 Drag & Drop (opens ONLY dropped files)
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    onFileDrop({
      onDragEnter: () => setIsDragOver(true),
      onDragLeave: () => setIsDragOver(false),
      onDrop: (paths) => {
        void handleOpenPaths(paths);
      },
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      unlisten?.();
    };
  }, [handleOpenPaths]);

  // Listen to per-file notify events
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    onFsChanged((event) => {
      const changedSet = new Set(event.paths.map((p) => p.toLowerCase()));
      setTabs((currentTabs) => {
        for (const tab of currentTabs) {
          if (changedSet.has(tab.path.toLowerCase())) {
            loadDocument(tab.path)
              .then((payload) => {
                setPayloads((prev) => ({ ...prev, [tab.path]: payload }));
                setTabs((prev) =>
                  prev.map((t) =>
                    t.path === tab.path ? { ...t, deleted: false } : t,
                  ),
                );
              })
              .catch(() => {
                setTabs((prev) =>
                  prev.map((t) =>
                    t.path === tab.path ? { ...t, deleted: true } : t,
                  ),
                );
              });
          }
        }
        return currentTabs;
      });
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      unlisten?.();
    };
  }, []);

  // Keyboard shortcuts: Ctrl+O (archivo), Ctrl+M (minimapa), Ctrl+W, Ctrl+Tab
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        void handlePickFiles();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "m") {
        e.preventDefault();
        setSettings((prev) => ({ ...prev, showMinimap: !prev.showMinimap }));
      } else if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        setSettingsOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "w") {
        if (activePath) {
          e.preventDefault();
          handleCloseTab(activePath);
        }
      } else if (e.ctrlKey && e.key === "Tab" && tabs.length > 1) {
        e.preventDefault();
        const idx = tabs.findIndex((t) => t.path === activePath);
        const dir = e.shiftKey ? -1 : 1;
        const nextIdx = (idx + dir + tabs.length) % tabs.length;
        const nextTab = tabs[nextIdx];
        if (nextTab) {
          setActivePath(nextTab.path);
          if (!payloads[nextTab.path]) {
            void loadFilePayload(nextTab.path);
          }
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activePath, tabs, payloads, handlePickFiles, handleCloseTab, loadFilePayload]);

  // Track native window maximized state for custom titlebar controls
  useEffect(() => {
    const appWindow = getCurrentWindow();
    let unlisten: (() => void) | null = null;
    appWindow
      .isMaximized()
      .then(setIsMaximized)
      .catch(() => {});
    appWindow
      .onResized(() => {
        appWindow
          .isMaximized()
          .then(setIsMaximized)
          .catch(() => {});
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, []);

  // Sync color-scheme across storage events
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === "color-scheme") {
        const meta = document.querySelector<HTMLMetaElement>(
          'meta[name="color-scheme"]',
        );
        if (meta) {
          meta.content = e.newValue ?? "light dark";
        }
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const updateViewState = useCallback(
    (path: string, patch: Partial<TabViewState>) => {
      viewStateRef.current[path] = {
        ...viewStateRef.current[path],
        ...patch,
      };
    },
    [],
  );

  const handleWindowMinimize = useCallback(() => {
    void getCurrentWindow().minimize().catch(() => {});
  }, []);

  const handleWindowToggleMaximize = useCallback(() => {
    void getCurrentWindow().toggleMaximize().catch(() => {});
  }, []);

  const handleWindowClose = useCallback(() => {
    void getCurrentWindow().close().catch(() => {});
  }, []);

  const activeTab = tabs.find((t) => t.path === activePath) ?? null;
  const activePayload = activePath ? payloads[activePath] ?? null : null;
  const savedViewState = activePath ? viewStateRef.current[activePath] : undefined;

  return (
    <div className="app-shell">
      <header className="titlebar">
        <div
          className="titlebar-brand"
          data-tauri-drag-region
          title="Fast Viewer"
        >
          <img
            src={appIcon}
            alt="Fast Viewer"
            className="titlebar-icon"
            draggable={false}
            data-tauri-drag-region
          />
        </div>

        <div className="titlebar-left-tools">
          <button
            type="button"
            className={`titlebar-tool-btn ${showMinimap ? "btn-active" : ""}`}
            onClick={() => updateSettings({ showMinimap: !showMinimap })}
            title="Mostrar/Ocultar minimapa (Ctrl+M)"
            aria-label="Mostrar u ocultar minimapa"
            aria-pressed={showMinimap}
          >
            <MapIcon size={15} />
          </button>
        </div>

        <TabBar
          tabs={tabs}
          activePath={activePath}
          onSelect={(path) => {
            setActivePath(path);
            if (!payloads[path]) {
              void loadFilePayload(path);
            }
          }}
          onClose={handleCloseTab}
          onCloseLeft={handleCloseLeft}
          onCloseRight={handleCloseRight}
          onCloseAll={handleCloseAll}
          onAdd={() => void handlePickFiles()}
        />

        <div className="titlebar-actions">
          {activePath && (
            <button
              type="button"
              className="titlebar-tool-btn"
              onClick={() => void loadFilePayload(activePath)}
              title="Recargar documento actual"
              aria-label="Recargar documento actual"
            >
              <RefreshCw size={14} />
            </button>
          )}
          <button
            type="button"
            className="titlebar-tool-btn"
            onClick={handleToggleTheme}
            title="Cambiar tema claro/oscuro"
          >
            <span className="theme-icon-light">
              <Sun size={14} />
              <span className="sr-only">Cambiar a tema claro</span>
            </span>
            <span className="theme-icon-dark">
              <Moon size={14} />
              <span className="sr-only">Cambiar a tema oscuro</span>
            </span>
          </button>
          <button
            type="button"
            className={`titlebar-tool-btn ${settingsOpen ? "btn-active" : ""}`}
            onClick={() => setSettingsOpen(true)}
            title="Configuración (Ctrl+,)"
            aria-label="Abrir configuración"
          >
            <Settings size={14} />
          </button>
        </div>

        <div className="window-controls" aria-label="Controles de ventana">
          <button
            type="button"
            className="window-btn"
            onClick={handleWindowMinimize}
            title="Minimizar"
            aria-label="Minimizar ventana"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <path d="M1 5h8" stroke="currentColor" strokeWidth="1.1" />
            </svg>
          </button>
          <button
            type="button"
            className="window-btn"
            onClick={handleWindowToggleMaximize}
            title={isMaximized ? "Restaurar" : "Maximizar"}
            aria-label={isMaximized ? "Restaurar ventana" : "Maximizar ventana"}
          >
            {isMaximized ? (
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                <path
                  d="M2.5 3.5h5v5h-5zM3.5 3.5v-1.5h5v5h-1.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.1"
                />
              </svg>
            ) : (
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                <rect
                  x="1.5"
                  y="1.5"
                  width="7"
                  height="7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.1"
                />
              </svg>
            )}
          </button>
          <button
            type="button"
            className="window-btn window-btn-close"
            onClick={handleWindowClose}
            title={
              backgroundSettings.keepInBackground
                ? "Ocultar en segundo plano (bandeja del sistema)"
                : "Cerrar"
            }
            aria-label={
              backgroundSettings.keepInBackground
                ? "Ocultar ventana en segundo plano"
                : "Cerrar ventana"
            }
          >
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <path
                d="M1.5 1.5l7 7M8.5 1.5l-7 7"
                stroke="currentColor"
                strokeWidth="1.15"
              />
            </svg>
          </button>
        </div>
      </header>

      <main className="main-panel">

        {activeTab?.deleted && (
          <div className="viewer-warning" role="alert">
            <AlertCircle size={15} />
            <span>
              El archivo fue eliminado o movido en disco. Se conserva la última
              vista en caché.
            </span>
          </div>
        )}

        {docError && <div className="viewer-error">{docError}</div>}

        {!activePath ? (
          <div className="empty-state">
            <h2>Fast Viewer</h2>
            <p>
              Arrastra y suelta el archivo que deseas visualizar o ábrelo
              directamente (PDF, Markdown, código fuente e imágenes).
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handlePickFiles()}
            >
              <FilePlus2 size={15} />
              Abrir archivo (Ctrl+O)
            </button>
          </div>
        ) : loadingPath === activePath && !activePayload ? (
          <div className="viewer-status">Cargando documento...</div>
        ) : activePayload ? (
          <>
            {activePayload.kind === "pdf" && (
              <PdfViewer
                key={activePath}
                url={activePayload.url}
                fileName={activePayload.fileName}
                showMinimap={showMinimap}
                initialPage={savedViewState?.page ?? 1}
                initialZoom={savedViewState?.zoom ?? settings.defaultPdfZoom}
                onStateChange={(st) => updateViewState(activePath, st)}
              />
            )}
            {activePayload.kind === "html" && (
              <HtmlViewer
                key={activePath}
                html={activePayload.html}
                fileName={activePayload.fileName}
                showMinimap={showMinimap}
                initialScrollTop={savedViewState?.scrollTop ?? 0}
                onScrollChange={(scrollTop) =>
                  updateViewState(activePath, { scrollTop })
                }
                onOpenInternalFile={(internalPath) =>
                  void handleOpenPaths([internalPath])
                }
              />
            )}
            {activePayload.kind === "image" && (
              <ImageViewer
                key={activePath}
                url={activePayload.url}
                fileName={activePayload.fileName}
                mime={activePayload.mime}
                isSvg={activePayload.isSvg}
              />
            )}
            {activePayload.kind === "code" && (
              <CodeViewer
                key={activePath}
                lines={activePayload.lines}
                language={activePayload.language}
                lineCount={activePayload.lineCount}
                fileName={activePayload.fileName}
                fileSize={activePayload.fileSize}
                truncated={activePayload.truncated}
                truncatedAtBytes={activePayload.truncatedAtBytes}
                highlighted={activePayload.highlighted}
                showMinimap={showMinimap}
                initialScrollTop={savedViewState?.scrollTop ?? 0}
                onScrollChange={(scrollTop) =>
                  updateViewState(activePath, { scrollTop })
                }
              />
            )}
            {activePayload.kind === "unsupported" && (
              <UnsupportedView
                key={activePath}
                fileName={activePayload.fileName}
                filePath={activePayload.filePath}
                fileSize={activePayload.fileSize}
                mime={activePayload.mime}
                modifiedMs={activePayload.modifiedMs}
                reason={activePayload.reason}
              />
            )}
          </>
        ) : null}
      </main>

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        backgroundSettings={backgroundSettings}
        backgroundError={backgroundError}
        onChange={updateSettings}
        onUpdateBackground={(patch) => void handleUpdateBackground(patch)}
        onReset={resetSettings}
        onClose={() => {
          setBackgroundError(null);
          setSettingsOpen(false);
        }}
      />

      {isDragOver && (
        <div className="drop-overlay" aria-live="polite">
          <div className="drop-overlay-card">
            <Upload size={36} />
            <strong>Suelta el archivo para visualizar</strong>
            <span>PDF, Markdown, código fuente o imágenes</span>
          </div>
        </div>
      )}
    </div>
  );
}
