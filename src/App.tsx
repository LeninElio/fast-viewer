import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, FolderOpen, Moon, PanelLeft, RefreshCw, Sun } from "lucide-react";
import {
  FsEntry,
  RootInfo,
  ViewPayload,
  getSyntaxCss,
  loadDocument,
  onFsChanged,
  pickFolder,
  setRootDirectory,
} from "./services/tauriApi";
import { Sidebar } from "./components/Sidebar";
import { DocumentTab, TabBar } from "./components/TabBar";
import { PdfViewer } from "./components/viewers/PdfViewer";
import { HtmlViewer } from "./components/viewers/HtmlViewer";
import { ImageViewer } from "./components/viewers/ImageViewer";
import { CodeViewer } from "./components/viewers/CodeViewer";
import { UnsupportedView } from "./components/viewers/UnsupportedView";

function toggleColorScheme() {
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]',
  );
  if (!meta) return;
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const stored = localStorage.getItem("color-scheme");
  const currentRendered =
    stored === "dark" || stored === "light"
      ? stored
      : systemDark
        ? "dark"
        : "light";
  const target = currentRendered === "dark" ? "light" : "dark";
  const systemScheme = systemDark ? "dark" : "light";

  try {
    if (target === systemScheme) {
      localStorage.removeItem("color-scheme");
      meta.content = "light dark";
    } else {
      localStorage.setItem("color-scheme", target);
      meta.content = target;
    }
  } catch {
    meta.content = target;
  }
}

function fileNameFromPath(p: string): string {
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

export default function App() {
  const [root, setRoot] = useState<RootInfo | null>(null);
  const [tabs, setTabs] = useState<DocumentTab[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [payloads, setPayloads] = useState<Record<string, ViewPayload>>({});
  const [loadingPath, setLoadingPath] = useState<string | null>(null);
  const [docError, setDocError] = useState<string | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(280);
  const [isDragging, setIsDragging] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const dragStartRef = useRef<{ x: number; width: number } | null>(null);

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
      .catch(() => {
        // Fallback if invoked outside Tauri webview
      });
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

  const openFilePath = useCallback(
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

  const handleSelectFile = useCallback(
    (entry: FsEntry) => {
      openFilePath(entry.path, entry.name);
    },
    [openFilePath],
  );

  const handleCloseTab = useCallback(
    (pathToClose: string) => {
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.path === pathToClose);
        if (idx === -1) return prev;
        const next = prev.filter((t) => t.path !== pathToClose);
        if (activePath === pathToClose) {
          const fallback = next[Math.min(idx, next.length - 1)] ?? null;
          setActivePath(fallback ? fallback.path : null);
        }
        return next;
      });
      setPayloads((prev) => {
        if (!(pathToClose in prev)) return prev;
        const next = { ...prev };
        delete next[pathToClose];
        return next;
      });
    },
    [activePath],
  );

  const handleOpenFolder = useCallback(async () => {
    setDocError(null);
    try {
      const picked = await pickFolder();
      if (!picked) return;
      const info = await setRootDirectory(picked);
      setRoot(info);
      setTabs([]);
      setActivePath(null);
      setPayloads({});
    } catch (err) {
      setDocError(String(err));
    }
  }, []);

  // Listen to backend notify-debouncer-mini fs-changed events
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    onFsChanged((event) => {
      setRefreshSignal((s) => s + 1);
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

  // Keyboard shortcuts: Ctrl+O, Ctrl+W, Ctrl+Tab, Ctrl+Shift+Tab
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        void handleOpenFolder();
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
  }, [activePath, tabs, payloads, handleOpenFolder, handleCloseTab, loadFilePayload]);

  // Sidebar drag resize
  useEffect(() => {
    if (!isDragging) return;
    const onMove = (e: MouseEvent) => {
      if (!dragStartRef.current) return;
      const delta = e.clientX - dragStartRef.current.x;
      const next = Math.min(560, Math.max(180, dragStartRef.current.width + delta));
      setSidebarWidth(next);
    };
    const onUp = () => {
      setIsDragging(false);
      dragStartRef.current = null;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [isDragging]);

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

  const updateTabState = useCallback(
    (path: string, patch: Partial<DocumentTab>) => {
      setTabs((prev) =>
        prev.map((t) => (t.path === path ? { ...t, ...patch } : t)),
      );
    },
    [],
  );

  const activeTab = tabs.find((t) => t.path === activePath) ?? null;
  const activePayload = activePath ? payloads[activePath] ?? null : null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="btn btn-icon"
            onClick={() => setSidebarOpen((v) => !v)}
            title="Alternar panel lateral"
            aria-label="Alternar panel lateral"
          >
            <PanelLeft size={16} />
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleOpenFolder()}
            title="Abrir carpeta (Ctrl+O)"
          >
            <FolderOpen size={15} />
            Abrir carpeta
          </button>
          {root && (
            <span className="root-badge" title={root.path}>
              {root.name} — {root.path}
            </span>
          )}
        </div>
        <div className="topbar-right">
          {activePath && (
            <button
              type="button"
              className="btn btn-icon"
              onClick={() => void loadFilePayload(activePath)}
              title="Recargar documento actual"
              aria-label="Recargar documento actual"
            >
              <RefreshCw size={14} />
            </button>
          )}
          <button
            type="button"
            className="btn btn-icon"
            onClick={toggleColorScheme}
            title="Cambiar tema claro/oscuro"
          >
            <span className="theme-icon-light">
              <Sun size={15} />
              <span className="sr-only">Cambiar a tema claro</span>
            </span>
            <span className="theme-icon-dark">
              <Moon size={15} />
              <span className="sr-only">Cambiar a tema oscuro</span>
            </span>
          </button>
        </div>
      </header>

      <div className="workspace">
        {sidebarOpen && (
          <>
            <Sidebar
              root={root}
              width={sidebarWidth}
              activePath={activePath}
              refreshSignal={refreshSignal}
              onSelectFile={handleSelectFile}
            />
            <div
              className={`resizer ${isDragging ? "dragging" : ""}`}
              onMouseDown={(e) => {
                dragStartRef.current = { x: e.clientX, width: sidebarWidth };
                setIsDragging(true);
              }}
              role="separator"
              aria-orientation="vertical"
              aria-label="Redimensionar panel lateral"
            />
          </>
        )}

        <main className="main-panel">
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
          />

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
                Selecciona una carpeta local para explorar y previsualizar PDF,
                Markdown, código fuente e imágenes sin salir de una sola ventana.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleOpenFolder()}
              >
                <FolderOpen size={15} />
                Seleccionar carpeta (Ctrl+O)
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
                  initialPage={activeTab?.page ?? 1}
                  initialZoom={activeTab?.zoom ?? 1.15}
                  onStateChange={(st) => updateTabState(activePath, st)}
                />
              )}
              {activePayload.kind === "html" && (
                <HtmlViewer
                  key={activePath}
                  html={activePayload.html}
                  fileName={activePayload.fileName}
                  initialScrollTop={activeTab?.scrollTop ?? 0}
                  onScrollChange={(scrollTop) =>
                    updateTabState(activePath, { scrollTop })
                  }
                  onOpenInternalFile={(internalPath) =>
                    openFilePath(internalPath)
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
                  initialScrollTop={activeTab?.scrollTop ?? 0}
                  onScrollChange={(scrollTop) =>
                    updateTabState(activePath, { scrollTop })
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
      </div>
    </div>
  );
}
