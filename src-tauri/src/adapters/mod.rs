pub mod code;
pub mod fallback;
pub mod image;
pub mod markdown;
pub mod pdf;

use std::fs::Metadata;
use std::io::Read;
use std::path::Path;
use std::sync::OnceLock;

use serde::Serialize;
use syntect::highlighting::ThemeSet;
use syntect::html::{css_for_theme_with_class_style, ClassStyle};
use syntect::parsing::SyntaxSet;

use crate::security::AppState;

static SYNTAX_SET: OnceLock<SyntaxSet> = OnceLock::new();
static THEME_SET: OnceLock<ThemeSet> = OnceLock::new();

pub fn syntax_set() -> &'static SyntaxSet {
    SYNTAX_SET.get_or_init(SyntaxSet::load_defaults_newlines)
}

pub fn theme_set() -> &'static ThemeSet {
    THEME_SET.get_or_init(ThemeSet::load_defaults)
}

pub fn generate_syntax_css() -> String {
    let ts = theme_set();
    let light_theme = ts
        .themes
        .get("InspiredGitHub")
        .or_else(|| ts.themes.values().next())
        .expect("default syntect themes must exist");
    let dark_theme = ts
        .themes
        .get("base16-ocean.dark")
        .or_else(|| ts.themes.values().next())
        .expect("default syntect themes must exist");

    let light_css = css_for_theme_with_class_style(light_theme, ClassStyle::Spaced)
        .unwrap_or_default();
    let dark_css = css_for_theme_with_class_style(dark_theme, ClassStyle::Spaced)
        .unwrap_or_default();

    format!(
        "/* Syntect Light (default) */\n{light_css}\n\n\
         @media (prefers-color-scheme: dark) {{\n  :root:not(:has(> head > meta[name=\"color-scheme\"][content=\"light\"])) {{\n{dark_css}\n  }}\n}}\n\n\
         :root:has(> head > meta[name=\"color-scheme\"][content=\"dark\"]) {{\n{dark_css}\n}}\n"
    )
}

pub fn format_docfile_url(token: &str) -> String {
    #[cfg(target_os = "windows")]
    {
        format!("http://docfile.localhost/{token}")
    }
    #[cfg(not(target_os = "windows"))]
    {
        format!("docfile://localhost/{token}")
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ViewPayload {
    Pdf {
        token: String,
        url: String,
        #[serde(rename = "fileName")]
        file_name: String,
        #[serde(rename = "fileSize")]
        file_size: u64,
        mime: String,
    },
    Html {
        html: String,
        #[serde(rename = "fileName")]
        file_name: String,
        #[serde(rename = "fileSize")]
        file_size: u64,
    },
    Image {
        token: String,
        url: String,
        #[serde(rename = "fileName")]
        file_name: String,
        #[serde(rename = "fileSize")]
        file_size: u64,
        mime: String,
        #[serde(rename = "isSvg")]
        is_svg: bool,
    },
    Code {
        lines: Vec<String>,
        language: String,
        #[serde(rename = "lineCount")]
        line_count: usize,
        #[serde(rename = "fileName")]
        file_name: String,
        #[serde(rename = "fileSize")]
        file_size: u64,
        truncated: bool,
        #[serde(rename = "truncatedAtBytes")]
        truncated_at_bytes: Option<u64>,
        highlighted: bool,
    },
    Unsupported {
        #[serde(rename = "fileName")]
        file_name: String,
        #[serde(rename = "filePath")]
        file_path: String,
        #[serde(rename = "fileSize")]
        file_size: u64,
        mime: String,
        #[serde(rename = "modifiedMs")]
        modified_ms: Option<u64>,
        reason: String,
    },
}

pub trait DocumentAdapter: Send + Sync {
    fn load(
        &self,
        path: &Path,
        metadata: &Metadata,
        mime: &str,
        state: &AppState,
    ) -> Result<ViewPayload, String>;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DetectedKind {
    Pdf,
    Markdown,
    Image,
    Svg,
    Code,
    Unsupported,
}

pub fn detect_format(path: &Path) -> Result<(DetectedKind, String), String> {
    let mut file = std::fs::File::open(path)
        .map_err(|e| format!("No se pudo abrir el archivo para inspección: {e}"))?;
    let mut buf = vec![0u8; 8192];
    let n = file
        .read(&mut buf)
        .map_err(|e| format!("Error leyendo cabecera del archivo: {e}"))?;
    buf.truncate(n);

    // Step 1: Deterministic binary detection via magic bytes
    if let Some(kind) = infer::get(&buf) {
        let mime = kind.mime_type().to_string();
        if mime == "application/pdf" {
            return Ok((DetectedKind::Pdf, mime));
        }
        if matches!(
            mime.as_str(),
            "image/png" | "image/jpeg" | "image/webp" | "image/gif" | "image/bmp" | "image/x-icon"
        ) {
            return Ok((DetectedKind::Image, mime));
        }
        return Ok((DetectedKind::Unsupported, mime));
    }

    // Empty file is valid plain text
    if buf.is_empty() {
        let ext = path
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if matches!(ext.as_str(), "md" | "markdown" | "mdx") {
            return Ok((DetectedKind::Markdown, "text/markdown".to_string()));
        }
        return Ok((DetectedKind::Code, "text/plain".to_string()));
    }

    // Step 2: Text vs binary classification
    let inspection = content_inspector::inspect(&buf);
    if inspection == content_inspector::ContentType::BINARY {
        return Ok((
            DetectedKind::Unsupported,
            "application/octet-stream".to_string(),
        ));
    }

    // Step 3: Text disambiguation by extension and header
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();

    let header_str = String::from_utf8_lossy(&buf);
    let trimmed = header_str.trim_start();

    if ext == "svg" || trimmed.starts_with("<svg") || (trimmed.starts_with("<?xml") && trimmed.contains("<svg")) {
        return Ok((DetectedKind::Svg, "image/svg+xml".to_string()));
    }

    if matches!(ext.as_str(), "md" | "markdown" | "mdx") {
        return Ok((DetectedKind::Markdown, "text/markdown".to_string()));
    }

    Ok((DetectedKind::Code, "text/plain".to_string()))
}

pub fn load_with_adapter(path: &Path, state: &AppState) -> Result<ViewPayload, String> {
    let metadata = std::fs::metadata(path)
        .map_err(|e| format!("No se pudieron leer los metadatos del archivo: {e}"))?;
    if !metadata.is_file() {
        return Err("La ruta seleccionada no es un archivo regular".to_string());
    }

    let (kind, mime) = detect_format(path)?;
    let adapter: Box<dyn DocumentAdapter> = match kind {
        DetectedKind::Pdf => Box::new(pdf::PdfAdapter),
        DetectedKind::Markdown => Box::new(markdown::MarkdownAdapter),
        DetectedKind::Image => Box::new(image::ImageAdapter { is_svg: false }),
        DetectedKind::Svg => Box::new(image::ImageAdapter { is_svg: true }),
        DetectedKind::Code => Box::new(code::CodeAdapter),
        DetectedKind::Unsupported => Box::new(fallback::FallbackAdapter),
    };

    adapter.load(path, &metadata, &mime, state)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use uuid::Uuid;

    #[test]
    fn detects_pdf_svg_markdown_code_and_binary() {
        let dir = std::env::temp_dir().join(format!("fv-detect-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();

        let pdf_path = dir.join("doc.bin");
        fs::write(&pdf_path, b"%PDF-1.7\n1 0 obj\n").unwrap();
        assert_eq!(detect_format(&pdf_path).unwrap().0, DetectedKind::Pdf);

        let svg_path = dir.join("icon.svg");
        fs::write(&svg_path, b"<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>").unwrap();
        assert_eq!(detect_format(&svg_path).unwrap().0, DetectedKind::Svg);

        let md_path = dir.join("readme.md");
        fs::write(&md_path, b"# Hello\nWorld").unwrap();
        assert_eq!(detect_format(&md_path).unwrap().0, DetectedKind::Markdown);

        let rs_path = dir.join("main.rs");
        fs::write(&rs_path, b"fn main() { println!(\"hi\"); }\n").unwrap();
        assert_eq!(detect_format(&rs_path).unwrap().0, DetectedKind::Code);

        let bin_path = dir.join("data.dat");
        fs::write(&bin_path, &[0u8, 1, 2, 0, 255, 128, 0, 42]).unwrap();
        assert_eq!(
            detect_format(&bin_path).unwrap().0,
            DetectedKind::Unsupported
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
