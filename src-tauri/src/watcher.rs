use std::path::{Component, Path, PathBuf};
use std::time::Duration;

use notify::RecursiveMode;
use notify_debouncer_mini::{new_debouncer, DebouncedEventKind, Debouncer};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

const IGNORED_DIRS: &[&str] = &[".git", "node_modules", "target", ".next", "dist", ".venv"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsChangedEvent {
    pub paths: Vec<String>,
}

pub struct FolderWatcher {
    _debouncer: Debouncer<notify::RecommendedWatcher>,
}

fn should_ignore(path: &Path) -> bool {
    path.components().any(|comp| match comp {
        Component::Normal(name) => {
            let s = name.to_string_lossy();
            IGNORED_DIRS.iter().any(|ignored| s.eq_ignore_ascii_case(ignored))
        }
        _ => false,
    })
}

impl FolderWatcher {
    pub fn start(root: PathBuf, app: AppHandle) -> Result<Self, String> {
        let mut debouncer = new_debouncer(
            Duration::from_millis(250),
            move |res: Result<Vec<notify_debouncer_mini::DebouncedEvent>, notify::Error>| {
                if let Ok(events) = res {
                    let mut changed_paths: Vec<String> = Vec::new();
                    for ev in events {
                        if ev.kind != DebouncedEventKind::Any {
                            continue;
                        }
                        if should_ignore(&ev.path) {
                            continue;
                        }
                        let normalized = dunce::simplified(&ev.path)
                            .to_string_lossy()
                            .to_string();
                        if !changed_paths.contains(&normalized) {
                            changed_paths.push(normalized);
                        }
                    }

                    if !changed_paths.is_empty() {
                        let _ = app.emit("fs-changed", FsChangedEvent { paths: changed_paths });
                    }
                }
            },
        )
        .map_err(|e| format!("No se pudo inicializar el observador de archivos: {e}"))?;

        debouncer
            .watcher()
            .watch(&root, RecursiveMode::Recursive)
            .map_err(|e| format!("No se pudo observar la carpeta {}: {e}", root.display()))?;

        Ok(Self {
            _debouncer: debouncer,
        })
    }
}
