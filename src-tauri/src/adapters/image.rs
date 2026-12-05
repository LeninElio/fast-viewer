use std::fs::Metadata;
use std::path::Path;

use crate::adapters::{format_docfile_url, DocumentAdapter, ViewPayload};
use crate::security::AppState;

pub struct ImageAdapter {
    pub is_svg: bool,
}

impl DocumentAdapter for ImageAdapter {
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
            .unwrap_or_else(|| "image".to_string());

        Ok(ViewPayload::Image {
            token,
            url,
            file_name,
            file_size: metadata.len(),
            mime: mime.to_string(),
            is_svg: self.is_svg,
        })
    }
}
