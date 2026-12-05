use std::time::UNIX_EPOCH;
use serde::Serialize;
use tauri::{AppHandle, State};

use crate::security::AppState;
use crate::watcher::FolderWatcher;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RootInfo {
    pub path: String,
    pub name: String,
}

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

#[tauri::command]
pub async fn set_root_directory(
    path: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<RootInfo, String> {
    // Drop previous watcher before switching root
    state.set_watcher(None);

    let canonical = state.set_root(&path).map_err(|e| e.to_string())?;
    let name = canonical
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| canonical.display().to_string());

    if let Ok(watcher) = FolderWatcher::start(canonical.clone(), app) {
        state.set_watcher(Some(watcher));
    }

    Ok(RootInfo {
        path: canonical.to_string_lossy().to_string(),
        name,
    })
}

#[tauri::command]
pub async fn list_directory(
    path: String,
    state: State<'_, AppState>,
) -> Result<Vec<FsEntry>, String> {
    let canonical_dir = state.validate_path(&path).map_err(|e| e.to_string())?;
    if !canonical_dir.is_dir() {
        return Err("La ruta solicitada no es un directorio".to_string());
    }

    let mut read_dir = tokio::fs::read_dir(&canonical_dir)
        .await
        .map_err(|e| format!("No se pudo leer el directorio: {e}"))?;

    let mut entries = Vec::new();
    while let Some(entry) = read_dir
        .next_entry()
        .await
        .map_err(|e| format!("Error iterando directorio: {e}"))?
    {
        let entry_path = entry.path();
        let file_name = entry.file_name().to_string_lossy().to_string();
        let is_hidden = file_name.starts_with('.');

        let metadata = match tokio::fs::metadata(&entry_path).await {
            Ok(m) => m,
            Err(_) => continue,
        };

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
            entry_path
                .extension()
                .map(|ext| ext.to_string_lossy().to_lowercase())
        };

        let normalized_path = dunce::simplified(&entry_path)
            .to_string_lossy()
            .to_string();

        entries.push(FsEntry {
            name: file_name,
            path: normalized_path,
            is_dir,
            size,
            modified_ms,
            extension,
            is_hidden,
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(entries)
}
