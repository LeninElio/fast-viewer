use std::path::Path;
use std::time::UNIX_EPOCH;
use serde::Serialize;
use tauri::{AppHandle, State};

use crate::security::AppState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified_ms: Option<u64>,
    pub extension: Option<String>,
    pub is_hidden: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenPathsResult {
    pub files: Vec<FsEntry>,
}

fn build_fs_entry(path: &Path, metadata: &std::fs::Metadata) -> FsEntry {
    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.display().to_string());
    let is_hidden = file_name.starts_with('.');
    let is_dir = metadata.is_dir();
    let size = if is_dir { 0 } else { metadata.len() };
    let modified_ms = metadata
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64);
    let extension = if is_dir {
        None
    } else {
        path.extension()
            .map(|ext| ext.to_string_lossy().to_lowercase())
    };
    let normalized_path = dunce::simplified(path).to_string_lossy().to_string();

    FsEntry {
        name: file_name,
        path: normalized_path,
        is_dir,
        size,
        modified_ms,
        extension,
        is_hidden,
    }
}

/// Opens ONLY the explicitly selected/dropped files without loading their parent directories.
#[tauri::command]
pub async fn open_paths(
    paths: Vec<String>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<OpenPathsResult, String> {
    let mut files: Vec<FsEntry> = Vec::new();

    for raw in paths {
        let canonical = match dunce::canonicalize(&raw) {
            Ok(p) => p,
            Err(_) => continue,
        };
        let metadata = match std::fs::metadata(&canonical) {
            Ok(m) => m,
            Err(_) => continue,
        };

        if metadata.is_file() {
            if let Ok(allowed) = state.allow_file(&canonical.to_string_lossy()) {
                state.watch_file(&app, allowed.clone());
                files.push(build_fs_entry(&allowed, &metadata));
            }
        }
    }

    Ok(OpenPathsResult { files })
}

#[tauri::command]
pub async fn close_file(path: String, state: State<'_, AppState>) -> Result<(), String> {
    state.unwatch_file(&path);
    Ok(())
}

#[tauri::command]
pub async fn take_initial_paths(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<OpenPathsResult, String> {
    let initial = state.take_initial_paths();
    if initial.is_empty() {
        return Ok(OpenPathsResult { files: Vec::new() });
    }
    open_paths(initial, app, state).await
}
