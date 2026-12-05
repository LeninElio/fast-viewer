use std::fs::Metadata;
use std::io::Read;
use std::path::Path;

use syntect::html::{ClassStyle, ClassedHTMLGenerator};
use syntect::util::LinesWithEndings;

use crate::adapters::{syntax_set, DocumentAdapter, ViewPayload};
use crate::security::AppState;

/// Hard limit (2 MB) for full syntect highlighting and IPC transfer.
const MAX_HIGHLIGHT_BYTES: u64 = 2 * 1024 * 1024;

pub struct CodeAdapter;

fn escape_html(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

impl DocumentAdapter for CodeAdapter {
    fn load(
        &self,
        path: &Path,
        metadata: &Metadata,
        _mime: &str,
        _state: &AppState,
    ) -> Result<ViewPayload, String> {
        let file_size = metadata.len();
        let file_name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "file.txt".to_string());

        let truncated = file_size > MAX_HIGHLIGHT_BYTES;
        let read_len = file_size.min(MAX_HIGHLIGHT_BYTES) as usize;

        let mut file = std::fs::File::open(path)
            .map_err(|e| format!("No se pudo abrir el archivo de texto: {e}"))?;
        let mut raw = vec![0u8; read_len];
        let mut total_read = 0usize;
        while total_read < read_len {
            let n = file
                .read(&mut raw[total_read..])
                .map_err(|e| format!("Error leyendo archivo de texto: {e}"))?;
            if n == 0 {
                break;
            }
            total_read += n;
        }
        raw.truncate(total_read);

        let content = String::from_utf8_lossy(&raw);
        let ss = syntax_set();

        let syntax = path
            .extension()
            .and_then(|ext| ext.to_str())
            .and_then(|ext| ss.find_syntax_by_extension(ext))
            .or_else(|| {
                content
                    .lines()
                    .next()
                    .and_then(|first_line| ss.find_syntax_by_first_line(first_line))
            })
            .unwrap_or_else(|| ss.find_syntax_plain_text());

        let language = syntax.name.clone();

        if truncated {
            let lines: Vec<String> = content
                .lines()
                .map(escape_html)
                .collect();
            let line_count = lines.len();
            return Ok(ViewPayload::Code {
                lines,
                language,
                line_count,
                file_name,
                file_size,
                truncated: true,
                truncated_at_bytes: Some(total_read as u64),
                highlighted: false,
            });
        }

        let mut lines = Vec::new();
        let mut generator =
            ClassedHTMLGenerator::new_with_class_style(syntax, ss, ClassStyle::Spaced);

        for line in LinesWithEndings::from(&content) {
            if generator
                .parse_html_for_line_which_includes_newline(line)
                .is_err()
            {
                // Fallback to plain escaped text if syntax parser fails on unusual input
                let plain_lines: Vec<String> = content.lines().map(escape_html).collect();
                let line_count = plain_lines.len();
                return Ok(ViewPayload::Code {
                    lines: plain_lines,
                    language,
                    line_count,
                    file_name,
                    file_size,
                    truncated: false,
                    truncated_at_bytes: None,
                    highlighted: false,
                });
            }
        }

        let highlighted_html = generator.finalize();
        for line in highlighted_html.split('\n') {
            lines.push(line.to_string());
        }
        // Remove trailing empty line caused by final newline
        if lines.last().is_some_and(|l| l.is_empty()) && lines.len() > 1 {
            lines.pop();
        }
        let line_count = lines.len();

        Ok(ViewPayload::Code {
            lines,
            language,
            line_count,
            file_name,
            file_size,
            truncated: false,
            truncated_at_bytes: None,
            highlighted: true,
        })
    }
}
