pub mod adapters;
pub mod commands;
pub mod protocol;
pub mod security;
pub mod watcher;

use security::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .register_asynchronous_uri_scheme_protocol("docfile", protocol::handle_docfile_protocol)
        .invoke_handler(tauri::generate_handler![
            commands::fs_commands::set_root_directory,
            commands::fs_commands::list_directory,
            commands::document_commands::load_document,
            commands::document_commands::get_syntax_css,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
