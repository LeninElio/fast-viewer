use std::path::PathBuf;
use std::time::Duration;

use notify::RecursiveMode;
use notify_debouncer_mini::{new_debouncer, DebouncedEventKind, Debouncer};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsChangedEvent {
    pub paths: Vec<String>,
}

pub struct FileWatcher {
    debouncer: Debouncer<notify::RecommendedWatcher>,
    watched: Vec<PathBuf>,
}

impl FileWatcher {
    pub fn new(app: AppHandle) -> Result<Self, String> {
        let debouncer = new_debouncer(
            Duration::from_millis(250),
            move |res: Result<Vec<notify_debouncer_mini::DebouncedEvent>, notify::Error>| {
                if let Ok(events) = res {
                    let mut changed_paths: Vec<String> = Vec::new();
                    for ev in events {
                        if ev.kind != DebouncedEventKind::Any {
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

        Ok(Self {
            debouncer,
            watched: Vec::new(),
        })
    }

    pub fn watch_file(&mut self, path: PathBuf) {
        if self.watched.contains(&path) {
            return;
        }
        if self
            .debouncer
            .watcher()
            .watch(&path, RecursiveMode::NonRecursive)
            .is_ok()
        {
            self.watched.push(path);
        }
    }

    pub fn unwatch_file(&mut self, path: &PathBuf) {
        if let Some(pos) = self.watched.iter().position(|p| p == path) {
            let _ = self.debouncer.watcher().unwatch(path);
            self.watched.remove(pos);
        }
    }
}
