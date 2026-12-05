import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  File,
  FileCode2,
  FileImage,
  FileText,
  Folder,
  FolderOpen,
  RefreshCw,
} from "lucide-react";
import {
  FsEntry,
  RootInfo,
  formatBytes,
  listDirectory,
} from "../services/tauriApi";

interface SidebarProps {
  root: RootInfo | null;
  width: number;
  activePath: string | null;
  refreshSignal: number;
  onSelectFile: (entry: FsEntry) => void;
}

interface TreeNodeProps {
  entry: FsEntry;
  depth: number;
  activePath: string | null;
  filter: string;
  expandedPaths: Set<string>;
  childrenCache: Record<string, FsEntry[]>;
  loadingPaths: Set<string>;
  onToggleDir: (path: string) => void;
  onSelectFile: (entry: FsEntry) => void;
}

function fileIcon(ext: string | null) {
  if (!ext) return <File size={15} />;
  if (ext === "pdf") return <FileText size={15} />;
  if (["png", "jpg", "jpeg", "webp", "gif", "svg", "bmp"].includes(ext)) {
    return <FileImage size={15} />;
  }
  if (
    [
      "rs",
      "ts",
      "tsx",
      "js",
      "jsx",
      "py",
      "go",
      "json",
      "toml",
      "yaml",
      "yml",
      "html",
      "css",
      "md",
      "sh",
      "c",
      "cpp",
      "java",
    ].includes(ext)
  ) {
    return <FileCode2 size={15} />;
  }
  return <File size={15} />;
}

const TreeNode: React.FC<TreeNodeProps> = ({
  entry,
  depth,
  activePath,
  filter,
  expandedPaths,
  childrenCache,
  loadingPaths,
  onToggleDir,
  onSelectFile,
}) => {
  const isExpanded = expandedPaths.has(entry.path);
  const children = childrenCache[entry.path] ?? [];
  const isLoading = loadingPaths.has(entry.path);
  const isActive = activePath === entry.path;

  const normalizedFilter = filter.trim().toLowerCase();
  const matchesSelf =
    !normalizedFilter || entry.name.toLowerCase().includes(normalizedFilter);

  const visibleChildren = useMemo(() => {
    if (!normalizedFilter) return children;
    return children.filter(
      (child) =>
        child.isDir || child.name.toLowerCase().includes(normalizedFilter),
    );
  }, [children, normalizedFilter]);

  if (!entry.isDir && !matchesSelf) {
    return null;
  }

  return (
    <div>
      <button
        type="button"
        className={`tree-row ${isActive ? "active" : ""}`}
        style={{ paddingLeft: `${8 + depth * 14}px` }}
        onClick={() => {
          if (entry.isDir) {
            onToggleDir(entry.path);
          } else {
            onSelectFile(entry);
          }
        }}
        title={entry.path}
      >
        {entry.isDir ? (
          <>
            {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            {isExpanded ? <FolderOpen size={15} /> : <Folder size={15} />}
          </>
        ) : (
          <>
            <span style={{ width: 14, display: "inline-block" }} />
            {fileIcon(entry.extension)}
          </>
        )}
        <span className="tree-name">{entry.name}</span>
        {!entry.isDir && (
          <span className="tree-meta">{formatBytes(entry.size)}</span>
        )}
      </button>

      {entry.isDir && isExpanded && (
        <div>
          {isLoading && (
            <div
              className="tree-meta"
              style={{ padding: `4px 8px 4px ${28 + depth * 14}px` }}
            >
              Cargando...
            </div>
          )}
          {!isLoading &&
            visibleChildren.map((child) => (
              <TreeNode
                key={child.path}
                entry={child}
                depth={depth + 1}
                activePath={activePath}
                filter={filter}
                expandedPaths={expandedPaths}
                childrenCache={childrenCache}
                loadingPaths={loadingPaths}
                onToggleDir={onToggleDir}
                onSelectFile={onSelectFile}
              />
            ))}
        </div>
      )}
    </div>
  );
};

export const Sidebar: React.FC<SidebarProps> = ({
  root,
  width,
  activePath,
  refreshSignal,
  onSelectFile,
}) => {
  const [filter, setFilter] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [rootEntries, setRootEntries] = useState<FsEntry[]>([]);
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set());
  const [childrenCache, setChildrenCache] = useState<Record<string, FsEntry[]>>(
    {},
  );
  const [loadingPaths, setLoadingPaths] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const loadDir = useCallback(async (dirPath: string) => {
    setLoadingPaths((prev) => new Set(prev).add(dirPath));
    try {
      const entries = await listDirectory(dirPath);
      return entries;
    } finally {
      setLoadingPaths((prev) => {
        const next = new Set(prev);
        next.delete(dirPath);
        return next;
      });
    }
  }, []);

  const refreshTree = useCallback(async () => {
    if (!root) {
      setRootEntries([]);
      setChildrenCache({});
      setExpandedPaths(new Set());
      return;
    }
    setError(null);
    try {
      const entries = await loadDir(root.path);
      setRootEntries(entries);

      // Refresh already-expanded folders lazily
      const expanded = Array.from(expandedPaths);
      if (expanded.length > 0) {
        const updates: Record<string, FsEntry[]> = {};
        await Promise.all(
          expanded.map(async (dirPath) => {
            try {
              updates[dirPath] = await loadDir(dirPath);
            } catch {
              // Folder might have been removed
            }
          }),
        );
        setChildrenCache((prev) => ({ ...prev, ...updates }));
      }
    } catch (err) {
      setError(String(err));
    }
  }, [root, loadDir, expandedPaths]);

  useEffect(() => {
    setExpandedPaths(new Set());
    setChildrenCache({});
    if (root) {
      loadDir(root.path)
        .then((entries) => {
          setRootEntries(entries);
          setError(null);
        })
        .catch((err) => setError(String(err)));
    } else {
      setRootEntries([]);
    }
  }, [root, loadDir]);

  useEffect(() => {
    if (refreshSignal > 0) {
      void refreshTree();
    }
  }, [refreshSignal, refreshTree]);

  const handleToggleDir = useCallback(
    async (dirPath: string) => {
      const isExpanded = expandedPaths.has(dirPath);
      if (isExpanded) {
        setExpandedPaths((prev) => {
          const next = new Set(prev);
          next.delete(dirPath);
          return next;
        });
        return;
      }

      setExpandedPaths((prev) => new Set(prev).add(dirPath));
      if (!childrenCache[dirPath]) {
        try {
          const entries = await loadDir(dirPath);
          setChildrenCache((prev) => ({ ...prev, [dirPath]: entries }));
        } catch (err) {
          setError(String(err));
        }
      }
    },
    [expandedPaths, childrenCache, loadDir],
  );

  const visibleRootEntries = useMemo(
    () => rootEntries.filter((e) => showHidden || !e.isHidden),
    [rootEntries, showHidden],
  );

  const filteredCache = useMemo(() => {
    if (showHidden) return childrenCache;
    const next: Record<string, FsEntry[]> = {};
    for (const [key, list] of Object.entries(childrenCache)) {
      next[key] = list.filter((e) => !e.isHidden);
    }
    return next;
  }, [childrenCache, showHidden]);

  return (
    <aside className="sidebar" style={{ width }} aria-label="Explorador de archivos">
      <div className="sidebar-header">
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input
            type="search"
            className="sidebar-search"
            placeholder="Filtrar archivos..."
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            disabled={!root}
            aria-label="Filtrar archivos en el árbol"
          />
          <button
            type="button"
            className="btn btn-icon"
            onClick={() => void refreshTree()}
            disabled={!root}
            title="Actualizar árbol"
            aria-label="Actualizar árbol"
          >
            <RefreshCw size={14} />
          </button>
        </div>
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontSize: 12,
            color: "var(--text-secondary)",
            cursor: "pointer",
            userSelect: "none",
          }}
        >
          <input
            type="checkbox"
            checked={showHidden}
            onChange={(e) => setShowHidden(e.target.checked)}
          />
          Mostrar archivos ocultos
        </label>
      </div>

      <div className="sidebar-tree" role="tree">
        {!root && (
          <div className="tree-meta" style={{ padding: 12 }}>
            Abre una carpeta para explorar documentos.
          </div>
        )}
        {error && (
          <div
            style={{
              padding: 10,
              color: "var(--danger)",
              fontSize: 12,
            }}
          >
            {error}
          </div>
        )}
        {visibleRootEntries.map((entry) => (
          <TreeNode
            key={entry.path}
            entry={entry}
            depth={0}
            activePath={activePath}
            filter={filter}
            expandedPaths={expandedPaths}
            childrenCache={filteredCache}
            loadingPaths={loadingPaths}
            onToggleDir={handleToggleDir}
            onSelectFile={onSelectFile}
          />
        ))}
      </div>
    </aside>
  );
};
