use std::time::Duration;
use tauri::State;

use crate::adapters::{generate_syntax_css, load_with_adapter, ViewPayload};
use crate::security::AppState;

#[tauri::command]
pub async fn load_document(
    path: String,
    state: State<'_, AppState>,
) -> Result<ViewPayload, String> {
    let canonical = state.validate_path(&path).map_err(|e| e.to_string())?;

    // Brief retry with backoff to handle transient file locks on Windows during saves
    let mut last_err = String::new();
    for attempt in 0..3 {
        match load_with_adapter(&canonical, &state) {
            Ok(payload) => return Ok(payload),
            Err(err) => {
                last_err = err;
                if attempt < 2 {
                    tokio::time::sleep(Duration::from_millis(80 * (attempt + 1) as u64)).await;
                }
            }
        }
    }
    Err(last_err)
}

#[tauri::command]
pub fn get_syntax_css() -> String {
    generate_syntax_css()
}
