use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock};
use thiserror::Error;
use uuid::Uuid;

use crate::watcher::FileWatcher;

#[derive(Debug, Error)]
pub enum SecurityError {
    #[error("No hay una carpeta raíz activa seleccionada")]
    NoRootSelected,
    #[error("La ruta especificada no existe o no es accesible: {0}")]
    InvalidPath(String),
    #[error("Acceso denegado: la ruta está fuera de la carpeta raíz activa")]
    OutsideRoot,
    #[error("La ruta raíz debe ser un directorio válido")]
    NotADirectory,
    #[error("Token de recurso inválido o expirado")]
    InvalidToken,
}

#[derive(Debug, Clone)]
pub struct TokenEntry {
    pub path: PathBuf,
    pub mime: String,
}

pub struct AppState {
    root_path: RwLock<Option<PathBuf>>,
    allowed_files: RwLock<HashSet<PathBuf>>,
    tokens: RwLock<HashMap<String, TokenEntry>>,
    path_to_token: RwLock<HashMap<PathBuf, String>>,
    watcher: Mutex<Option<FileWatcher>>,
    initial_cli_paths: Mutex<Vec<String>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            root_path: RwLock::new(None),
            allowed_files: RwLock::new(HashSet::new()),
            tokens: RwLock::new(HashMap::new()),
            path_to_token: RwLock::new(HashMap::new()),
            watcher: Mutex::new(None),
            initial_cli_paths: Mutex::new(Vec::new()),
        }
    }
}

impl AppState {
    pub fn with_initial_paths(paths: Vec<String>) -> Self {
        let state = Self::default();
        if let Ok(mut guard) = state.initial_cli_paths.lock() {
            *guard = paths;
        }
        state
    }

    pub fn take_initial_paths(&self) -> Vec<String> {
        self.initial_cli_paths
            .lock()
            .map(|mut guard| std::mem::take(&mut *guard))
            .unwrap_or_default()
    }

    pub fn watch_file(&self, app: &tauri::AppHandle, path: PathBuf) {
        if let Ok(mut guard) = self.watcher.lock() {
            if guard.is_none() {
                if let Ok(w) = FileWatcher::new(app.clone()) {
                    *guard = Some(w);
                }
            }
            if let Some(w) = guard.as_mut() {
                w.watch_file(path);
            }
        }
    }

    pub fn unwatch_file(&self, raw_path: &str) {
        if let Ok(canonical) = dunce::canonicalize(raw_path) {
            if let Ok(mut guard) = self.watcher.lock() {
                if let Some(w) = guard.as_mut() {
                    w.unwatch_file(&canonical);
                }
            }
            if let Ok(mut allowed) = self.allowed_files.write() {
                allowed.remove(&canonical);
            }
        }
    }

    pub fn set_root(&self, raw_path: &str) -> Result<PathBuf, SecurityError> {
        let canonical = dunce::canonicalize(raw_path)
            .map_err(|_| SecurityError::InvalidPath(raw_path.to_string()))?;
        if !canonical.is_dir() {
            return Err(SecurityError::NotADirectory);
        }

        if let Ok(mut root) = self.root_path.write() {
            *root = Some(canonical.clone());
        }
        if let Ok(mut allowed) = self.allowed_files.write() {
            allowed.clear();
        }
        if let Ok(mut tokens) = self.tokens.write() {
            tokens.clear();
        }
        if let Ok(mut p2t) = self.path_to_token.write() {
            p2t.clear();
        }

        Ok(canonical)
    }

    pub fn get_root(&self) -> Result<PathBuf, SecurityError> {
        self.root_path
            .read()
            .ok()
            .and_then(|guard| guard.clone())
            .ok_or(SecurityError::NoRootSelected)
    }

    pub fn has_root(&self) -> bool {
        self.root_path
            .read()
            .ok()
            .and_then(|guard| guard.as_ref().map(|_| true))
            .unwrap_or(false)
    }

    /// Explicitly permits a file selected via drag-and-drop, file picker, or CLI args.
    pub fn allow_file(&self, raw_path: &str) -> Result<PathBuf, SecurityError> {
        let canonical = dunce::canonicalize(raw_path)
            .map_err(|_| SecurityError::InvalidPath(raw_path.to_string()))?;
        if !canonical.is_file() {
            return Err(SecurityError::InvalidPath(raw_path.to_string()));
        }
        if let Ok(mut allowed) = self.allowed_files.write() {
            allowed.insert(canonical.clone());
        }
        Ok(canonical)
    }

    fn is_path_permitted(&self, canonical: &Path) -> Result<bool, SecurityError> {
        if let Ok(allowed) = self.allowed_files.read() {
            if allowed.contains(canonical) {
                return Ok(true);
            }
        }
        match self.get_root() {
            Ok(root) => Ok(canonical.starts_with(&root)),
            Err(SecurityError::NoRootSelected) => Ok(false),
            Err(e) => Err(e),
        }
    }

    pub fn validate_path(&self, raw_path: &str) -> Result<PathBuf, SecurityError> {
        let canonical = dunce::canonicalize(raw_path)
            .map_err(|_| SecurityError::InvalidPath(raw_path.to_string()))?;

        if self.is_path_permitted(&canonical)? {
            return Ok(canonical);
        }

        if !self.has_root() {
            return Err(SecurityError::NoRootSelected);
        }
        Err(SecurityError::OutsideRoot)
    }

    pub fn validate_relative_to(
        &self,
        base_dir: &Path,
        relative: &str,
    ) -> Result<PathBuf, SecurityError> {
        let joined = base_dir.join(relative);
        let canonical = dunce::canonicalize(&joined)
            .map_err(|_| SecurityError::InvalidPath(relative.to_string()))?;

        if self.is_path_permitted(&canonical)? {
            return Ok(canonical);
        }

        // Allow sibling/descendant assets of an explicitly dropped file within its own base_dir
        if let Ok(canonical_base) = dunce::canonicalize(base_dir) {
            if canonical.starts_with(&canonical_base) {
                if let Ok(allowed) = self.allowed_files.read() {
                    if allowed.iter().any(|p| p.parent() == Some(canonical_base.as_path())) {
                        return Ok(canonical);
                    }
                }
            }
        }

        Err(SecurityError::OutsideRoot)
    }

    pub fn issue_token(&self, canonical_path: PathBuf, mime: String) -> String {
        if let Ok(p2t) = self.path_to_token.read() {
            if let Some(existing) = p2t.get(&canonical_path) {
                if let Ok(mut tokens) = self.tokens.write() {
                    if let Some(entry) = tokens.get_mut(existing) {
                        entry.mime = mime;
                        return existing.clone();
                    }
                }
            }
        }

        let token = Uuid::new_v4().to_string();
        if let Ok(mut tokens) = self.tokens.write() {
            tokens.insert(
                token.clone(),
                TokenEntry {
                    path: canonical_path.clone(),
                    mime,
                },
            );
        }
        if let Ok(mut p2t) = self.path_to_token.write() {
            p2t.insert(canonical_path, token.clone());
        }
        token
    }

    pub fn resolve_token(&self, token: &str) -> Result<TokenEntry, SecurityError> {
        let entry = self
            .tokens
            .read()
            .ok()
            .and_then(|guard| guard.get(token).cloned())
            .ok_or(SecurityError::InvalidToken)?;

        let canonical = dunce::canonicalize(&entry.path)
            .map_err(|_| SecurityError::InvalidPath(entry.path.display().to_string()))?;

        if !self.is_path_permitted(&canonical)? {
            // Also check if parent matches an allowed file's directory (e.g. relative MD image)
            let parent_allowed = self
                .allowed_files
                .read()
                .ok()
                .map(|allowed| {
                    allowed.iter().any(|p| {
                        p.parent()
                            .is_some_and(|dir| canonical.starts_with(dir))
                    })
                })
                .unwrap_or(false);
            if !parent_allowed {
                return Err(SecurityError::OutsideRoot);
            }
        }

        Ok(TokenEntry {
            path: canonical,
            mime: entry.mime,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn blocks_path_traversal_outside_root() {
        let temp_dir = std::env::temp_dir().join(format!("fv-sec-test-{}", Uuid::new_v4()));
        let sub_dir = temp_dir.join("sub");
        fs::create_dir_all(&sub_dir).unwrap();
        let inside_file = sub_dir.join("hello.txt");
        fs::write(&inside_file, "ok").unwrap();

        let state = AppState::default();
        state.set_root(sub_dir.to_str().unwrap()).unwrap();

        assert!(state.validate_path(inside_file.to_str().unwrap()).is_ok());

        let outside = temp_dir.to_str().unwrap();
        assert!(matches!(
            state.validate_path(outside),
            Err(SecurityError::OutsideRoot)
        ));

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn permits_explicitly_dropped_file_without_exposing_siblings() {
        let temp_dir = std::env::temp_dir().join(format!("fv-drop-test-{}", Uuid::new_v4()));
        let root_dir = temp_dir.join("root");
        let other_dir = temp_dir.join("other");
        fs::create_dir_all(&root_dir).unwrap();
        fs::create_dir_all(&other_dir).unwrap();

        let dropped = other_dir.join("dropped.md");
        let secret = other_dir.join("secret.txt");
        fs::write(&dropped, "# Hi").unwrap();
        fs::write(&secret, "secret").unwrap();

        let state = AppState::default();
        state.set_root(root_dir.to_str().unwrap()).unwrap();
        state.allow_file(dropped.to_str().unwrap()).unwrap();

        assert!(state.validate_path(dropped.to_str().unwrap()).is_ok());
        assert!(matches!(
            state.validate_path(secret.to_str().unwrap()),
            Err(SecurityError::OutsideRoot)
        ));

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
