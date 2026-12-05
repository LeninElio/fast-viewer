use std::fs::Metadata;
use std::path::Path;
use std::time::UNIX_EPOCH;

use crate::adapters::{DocumentAdapter, ViewPayload};
use crate::security::AppState;

pub struct FallbackAdapter;

impl DocumentAdapter for FallbackAdapter {
    fn load(
        &self,
        path: &Path,
        metadata: &Metadata,
        mime: &str,
        _state: &AppState,
    ) -> Result<ViewPayload, String> {
        let file_name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| path.display().to_string());
        let modified_ms = metadata
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64);

        Ok(ViewPayload::Unsupported {
            file_name,
            file_path: dunce::simplified(path).to_string_lossy().to_string(),
            file_size: metadata.len(),
            mime: mime.to_string(),
            modified_ms,
            reason: "Este formato no cuenta con previsualización interna en v1.".to_string(),
        })
    }
}
