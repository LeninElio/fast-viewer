use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock};
use thiserror::Error;
use uuid::Uuid;

use crate::watcher::FolderWatcher;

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
    tokens: RwLock<HashMap<String, TokenEntry>>,
    path_to_token: RwLock<HashMap<PathBuf, String>>,
    watcher: Mutex<Option<FolderWatcher>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            root_path: RwLock::new(None),
            tokens: RwLock::new(HashMap::new()),
            path_to_token: RwLock::new(HashMap::new()),
            watcher: Mutex::new(None),
        }
    }
}

impl AppState {
    pub fn set_watcher(&self, next: Option<FolderWatcher>) {
        if let Ok(mut guard) = self.watcher.lock() {
            *guard = next;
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

    pub fn validate_path(&self, raw_path: &str) -> Result<PathBuf, SecurityError> {
        let root = self.get_root()?;
        let canonical = dunce::canonicalize(raw_path)
            .map_err(|_| SecurityError::InvalidPath(raw_path.to_string()))?;

        if !canonical.starts_with(&root) {
            return Err(SecurityError::OutsideRoot);
        }
        Ok(canonical)
    }

    pub fn validate_relative_to(&self, base_dir: &Path, relative: &str) -> Result<PathBuf, SecurityError> {
        let joined = base_dir.join(relative);
        let joined_str = joined
            .to_str()
            .ok_or_else(|| SecurityError::InvalidPath(relative.to_string()))?;
        self.validate_path(joined_str)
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
        let root = self.get_root()?;
        let entry = self
            .tokens
            .read()
            .ok()
            .and_then(|guard| guard.get(token).cloned())
            .ok_or(SecurityError::InvalidToken)?;

        let canonical = dunce::canonicalize(&entry.path)
            .map_err(|_| SecurityError::InvalidPath(entry.path.display().to_string()))?;
        if !canonical.starts_with(&root) {
            return Err(SecurityError::OutsideRoot);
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
}
