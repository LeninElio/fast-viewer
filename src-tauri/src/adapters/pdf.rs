use std::fs::Metadata;
use std::path::Path;

use crate::adapters::{format_docfile_url, DocumentAdapter, ViewPayload};
use crate::security::AppState;

pub struct PdfAdapter;

impl DocumentAdapter for PdfAdapter {
    fn load(
        &self,
        path: &Path,
        metadata: &Metadata,
        mime: &str,
        state: &AppState,
    ) -> Result<ViewPayload, String> {
        let token = state.issue_token(path.to_path_buf(), mime.to_string());
        let url = format_docfile_url(&token);
        let file_name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "document.pdf".to_string());

        Ok(ViewPayload::Pdf {
            token,
            url,
            file_name,
            file_size: metadata.len(),
            mime: mime.to_string(),
        })
    }
}
