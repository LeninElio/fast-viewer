use http::{header, Method, Request, Response, StatusCode};
use tauri::{Manager, UriSchemeContext, UriSchemeResponder};
use tokio::io::{AsyncReadExt, AsyncSeekExt};

use crate::security::AppState;

const MAX_OPEN_ENDED_CHUNK: u64 = 4 * 1024 * 1024;

fn build_error_response(status: StatusCode, msg: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(msg.as_bytes().to_vec())
        .unwrap()
}

fn parse_range_header(range_val: &str, file_size: u64) -> Option<(u64, u64)> {
    let range_val = range_val.trim();
    let bytes_spec = range_val.strip_prefix("bytes=")?;
    let first_range = bytes_spec.split(',').next()?.trim();
    let (start_str, end_str) = first_range.split_once('-')?;

    if file_size == 0 {
        return None;
    }

    if start_str.is_empty() {
        // Suffix range: bytes=-N
        let suffix: u64 = end_str.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = file_size.saturating_sub(suffix);
        Some((start, file_size - 1))
    } else {
        let start: u64 = start_str.parse().ok()?;
        if start >= file_size {
            return None;
        }
        let end = if end_str.is_empty() {
            (start.saturating_add(MAX_OPEN_ENDED_CHUNK - 1)).min(file_size - 1)
        } else {
            let parsed_end: u64 = end_str.parse().ok()?;
            parsed_end.min(file_size - 1)
        };
        if start > end {
            return None;
        }
        Some((start, end))
    }
}

pub fn handle_docfile_protocol<R: tauri::Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    if request.method() == Method::OPTIONS {
        let resp = Response::builder()
            .status(StatusCode::NO_CONTENT)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, HEAD, OPTIONS")
            .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "Range, Content-Type")
            .header(
                header::ACCESS_CONTROL_EXPOSE_HEADERS,
                "Accept-Ranges, Content-Range, Content-Length",
            )
            .body(Vec::new())
            .unwrap();
        responder.respond(resp);
        return;
    }

    let token = request
        .uri()
        .path()
        .trim_start_matches('/')
        .to_string();

    let range_header = request
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let is_head = request.method() == Method::HEAD;

    let app_handle = ctx.app_handle().clone();
    let resolved = {
        let state = app_handle.state::<AppState>();
        state.resolve_token(&token)
    };

    let entry = match resolved {
        Ok(entry) => entry,
        Err(err) => {
            responder.respond(build_error_response(StatusCode::FORBIDDEN, &err.to_string()));
            return;
        }
    };

    tauri::async_runtime::spawn(async move {
        let mut file = match tokio::fs::File::open(&entry.path).await {
            Ok(f) => f,
            Err(e) => {
                responder.respond(build_error_response(
                    StatusCode::NOT_FOUND,
                    &format!("Archivo no encontrado: {e}"),
                ));
                return;
            }
        };

        let file_size = match file.metadata().await {
            Ok(m) => m.len(),
            Err(e) => {
                responder.respond(build_error_response(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    &format!("Error leyendo metadatos: {e}"),
                ));
                return;
            }
        };

        if let Some(range_str) = range_header {
            match parse_range_header(&range_str, file_size) {
                Some((start, end)) => {
                    let length = (end - start + 1) as usize;
                    let mut buf = if is_head { Vec::new() } else { vec![0u8; length] };
                    if !is_head {
                        if let Err(e) = file.seek(std::io::SeekFrom::Start(start)).await {
                            responder.respond(build_error_response(
                                StatusCode::INTERNAL_SERVER_ERROR,
                                &format!("Error seek: {e}"),
                            ));
                            return;
                        }
                        if let Err(e) = file.read_exact(&mut buf).await {
                            responder.respond(build_error_response(
                                StatusCode::INTERNAL_SERVER_ERROR,
                                &format!("Error lectura parcial: {e}"),
                            ));
                            return;
                        }
                    }

                    let resp = Response::builder()
                        .status(StatusCode::PARTIAL_CONTENT)
                        .header(header::CONTENT_TYPE, &entry.mime)
                        .header(header::ACCEPT_RANGES, "bytes")
                        .header(
                            header::CONTENT_RANGE,
                            format!("bytes {start}-{end}/{file_size}"),
                        )
                        .header(header::CONTENT_LENGTH, length.to_string())
                        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                        .header(
                            header::ACCESS_CONTROL_EXPOSE_HEADERS,
                            "Accept-Ranges, Content-Range, Content-Length",
                        )
                        .body(buf)
                        .unwrap();
                    responder.respond(resp);
                }
                None => {
                    let resp = Response::builder()
                        .status(StatusCode::RANGE_NOT_SATISFIABLE)
                        .header(header::CONTENT_RANGE, format!("bytes */{file_size}"))
                        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                        .body(Vec::new())
                        .unwrap();
                    responder.respond(resp);
                }
            }
            return;
        }

        let mut buf = Vec::new();
        if !is_head {
            if let Err(e) = file.read_to_end(&mut buf).await {
                responder.respond(build_error_response(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    &format!("Error leyendo archivo: {e}"),
                ));
                return;
            }
        }

        let resp = Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, &entry.mime)
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_LENGTH, file_size.to_string())
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(
                header::ACCESS_CONTROL_EXPOSE_HEADERS,
                "Accept-Ranges, Content-Range, Content-Length",
            )
            .body(buf)
            .unwrap();
        responder.respond(resp);
    });
}
