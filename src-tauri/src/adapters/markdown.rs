use std::collections::{HashMap, HashSet};
use std::fs::Metadata;
use std::path::Path;

use pulldown_cmark::{html, CodeBlockKind, CowStr, Event, Options, Parser, Tag, TagEnd};
use syntect::html::{ClassStyle, ClassedHTMLGenerator};
use syntect::util::LinesWithEndings;

use crate::adapters::{detect_format, format_docfile_url, syntax_set, DocumentAdapter, ViewPayload};
use crate::security::AppState;

pub struct MarkdownAdapter;

fn is_external_url(url: &str) -> bool {
    let lower = url.to_lowercase();
    lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("mailto:")
        || lower.starts_with("data:")
        || lower.starts_with('#')
}

fn highlight_code_block(code: &str, lang: &str) -> String {
    let ss = syntax_set();
    let syntax = if lang.is_empty() {
        ss.find_syntax_plain_text()
    } else {
        ss.find_syntax_by_token(lang)
            .unwrap_or_else(|| ss.find_syntax_plain_text())
    };

    let mut generator = ClassedHTMLGenerator::new_with_class_style(syntax, ss, ClassStyle::Spaced);
    for line in LinesWithEndings::from(code) {
        if generator
            .parse_html_for_line_which_includes_newline(line)
            .is_err()
        {
            return format!("<pre class=\"fv-code-block\"><code>{}</code></pre>", code);
        }
    }
    let rendered = generator.finalize();
    format!("<pre class=\"fv-code-block\"><code>{rendered}</code></pre>")
}

fn sanitize_markdown_html(raw_html: &str) -> String {
    let mut builder = ammonia::Builder::default();

    let mut allowed_schemes = HashSet::new();
    allowed_schemes.insert("http");
    allowed_schemes.insert("https");
    allowed_schemes.insert("mailto");
    allowed_schemes.insert("docfile");
    builder.url_schemes(allowed_schemes);

    let mut tag_attrs: HashMap<&str, HashSet<&str>> = HashMap::new();
    tag_attrs.insert("span", HashSet::from(["class"]));
    tag_attrs.insert("pre", HashSet::from(["class"]));
    tag_attrs.insert("code", HashSet::from(["class"]));
    tag_attrs.insert("a", HashSet::from(["href", "title", "data-internal-path"]));
    tag_attrs.insert("img", HashSet::from(["src", "alt", "title"]));
    tag_attrs.insert("input", HashSet::from(["type", "checked", "disabled"]));
    builder.add_tag_attributes("span", &["class"]);
    builder.add_tag_attributes("pre", &["class"]);
    builder.add_tag_attributes("code", &["class"]);
    builder.add_tag_attributes("a", &["href", "title", "data-internal-path"]);
    builder.add_tag_attributes("img", &["src", "alt", "title"]);
    builder.add_tags(&["input"]);
    builder.add_tag_attributes("input", &["type", "checked", "disabled"]);

    let _ = tag_attrs;
    builder.clean(raw_html).to_string()
}

impl DocumentAdapter for MarkdownAdapter {
    fn load(
        &self,
        path: &Path,
        metadata: &Metadata,
        _mime: &str,
        state: &AppState,
    ) -> Result<ViewPayload, String> {
        let file_name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "document.md".to_string());
        let base_dir = path.parent().unwrap_or_else(|| Path::new("."));

        let content = std::fs::read_to_string(path)
            .map_err(|e| format!("No se pudo leer el archivo Markdown: {e}"))?;

        let options = Options::ENABLE_TABLES
            | Options::ENABLE_TASKLISTS
            | Options::ENABLE_STRIKETHROUGH
            | Options::ENABLE_HEADING_ATTRIBUTES;

        let parser = Parser::new_ext(&content, options);
        let mut events: Vec<Event<'_>> = Vec::new();
        let mut in_code_block = false;
        let mut code_lang = String::new();
        let mut code_buf = String::new();

        for event in parser {
            match event {
                Event::Start(Tag::CodeBlock(kind)) => {
                    in_code_block = true;
                    code_buf.clear();
                    code_lang = match kind {
                        CodeBlockKind::Fenced(lang) => lang
                            .split_whitespace()
                            .next()
                            .unwrap_or("")
                            .to_string(),
                        CodeBlockKind::Indented => String::new(),
                    };
                }
                Event::Text(text) if in_code_block => {
                    code_buf.push_str(&text);
                }
                Event::End(TagEnd::CodeBlock) if in_code_block => {
                    in_code_block = false;
                    let html_block = highlight_code_block(&code_buf, &code_lang);
                    events.push(Event::Html(CowStr::Boxed(html_block.into_boxed_str())));
                }
                Event::Start(Tag::Image {
                    link_type,
                    dest_url,
                    title,
                    id,
                }) => {
                    let resolved_url = if !is_external_url(&dest_url) {
                        if let Ok(canonical) = state.validate_relative_to(base_dir, &dest_url) {
                            let mime = detect_format(&canonical)
                                .map(|(_, m)| m)
                                .unwrap_or_else(|_| "application/octet-stream".to_string());
                            let token = state.issue_token(canonical, mime);
                            CowStr::Boxed(format_docfile_url(&token).into_boxed_str())
                        } else {
                            dest_url
                        }
                    } else {
                        dest_url
                    };
                    events.push(Event::Start(Tag::Image {
                        link_type,
                        dest_url: resolved_url,
                        title,
                        id,
                    }));
                }
                Event::Start(Tag::Link {
                    link_type,
                    dest_url,
                    title,
                    id,
                }) => {
                    if !is_external_url(&dest_url) {
                        if let Ok(canonical) = state.validate_relative_to(base_dir, &dest_url) {
                            let internal = dunce::simplified(&canonical)
                                .to_string_lossy()
                                .to_string();
                            let escaped = internal
                                .replace('&', "&amp;")
                                .replace('"', "&quot;");
                            let open_tag = format!(
                                "<a href=\"#\" data-internal-path=\"{escaped}\">"
                            );
                            events.push(Event::Html(CowStr::Boxed(open_tag.into_boxed_str())));
                            continue;
                        }
                    }
                    events.push(Event::Start(Tag::Link {
                        link_type,
                        dest_url,
                        title,
                        id,
                    }));
                }
                other => events.push(other),
            }
        }

        let mut raw_html = String::new();
        html::push_html(&mut raw_html, events.into_iter());
        let safe_html = sanitize_markdown_html(&raw_html);

        Ok(ViewPayload::Html {
            html: safe_html,
            file_name,
            file_size: metadata.len(),
        })
    }
}
