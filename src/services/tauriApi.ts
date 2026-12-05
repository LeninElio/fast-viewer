import { invoke } from "@tauri-apps/api/core";
import { listen, UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";

export interface FsEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modifiedMs: number | null;
  extension: string | null;
  isHidden: boolean;
}

export interface OpenPathsResult {
  files: FsEntry[];
}

export type ViewPayload =
  | {
      kind: "pdf";
      token: string;
      url: string;
      fileName: string;
      fileSize: number;
      mime: string;
    }
  | {
      kind: "html";
      html: string;
      fileName: string;
      fileSize: number;
    }
  | {
      kind: "image";
      token: string;
      url: string;
      fileName: string;
      fileSize: number;
      mime: string;
      isSvg: boolean;
    }
  | {
      kind: "code";
      lines: string[];
      language: string;
      lineCount: number;
      fileName: string;
      fileSize: number;
      truncated: boolean;
      truncatedAtBytes: number | null;
      highlighted: boolean;
    }
  | {
      kind: "unsupported";
      fileName: string;
      filePath: string;
      fileSize: number;
      mime: string;
      modifiedMs: number | null;
      reason: string;
    };

export interface FsChangedEvent {
  paths: string[];
}

export async function pickFiles(): Promise<string[]> {
  const selected = await open({
    directory: false,
    multiple: true,
    title: "Abrir archivo(s)",
  });
  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

export async function openPaths(paths: string[]): Promise<OpenPathsResult> {
  return invoke<OpenPathsResult>("open_paths", { paths });
}

export async function closeFile(path: string): Promise<void> {
  return invoke<void>("close_file", { path });
}

export async function takeInitialPaths(): Promise<OpenPathsResult> {
  return invoke<OpenPathsResult>("take_initial_paths");
}

export async function loadDocument(path: string): Promise<ViewPayload> {
  return invoke<ViewPayload>("load_document", { path });
}

export async function getSyntaxCss(): Promise<string> {
  return invoke<string>("get_syntax_css");
}

export async function openExternally(path: string): Promise<void> {
  await openPath(path);
}

export async function onFsChanged(
  handler: (event: FsChangedEvent) => void,
): Promise<UnlistenFn> {
  return listen<FsChangedEvent>("fs-changed", (ev) => {
    handler(ev.payload);
  });
}

export async function onFileDrop(handlers: {
  onDragEnter: () => void;
  onDragLeave: () => void;
  onDrop: (paths: string[]) => void;
}): Promise<UnlistenFn> {
  return getCurrentWebview().onDragDropEvent((event) => {
    const payload = event.payload;
    if (payload.type === "enter" || payload.type === "over") {
      handlers.onDragEnter();
    } else if (payload.type === "leave") {
      handlers.onDragLeave();
    } else if (payload.type === "drop") {
      handlers.onDragLeave();
      if (payload.paths.length > 0) {
        handlers.onDrop(payload.paths);
      }
    }
  });
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / 1024 ** idx;
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}
