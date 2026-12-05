import { invoke } from "@tauri-apps/api/core";
import { listen, UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";

export interface RootInfo {
  path: string;
  name: string;
}

export interface FsEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modifiedMs: number | null;
  extension: string | null;
  isHidden: boolean;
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

export async function pickFolder(): Promise<string | null> {
  const selected = await open({
    directory: true,
    multiple: false,
    title: "Seleccionar carpeta de documentos",
  });
  return typeof selected === "string" ? selected : null;
}

export async function setRootDirectory(path: string): Promise<RootInfo> {
  return invoke<RootInfo>("set_root_directory", { path });
}

export async function listDirectory(path: string): Promise<FsEntry[]> {
  return invoke<FsEntry[]>("list_directory", { path });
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
