pub mod adapters;
pub mod commands;
pub mod protocol;
pub mod security;
pub mod watcher;

use security::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_paths: Vec<String> = std::env::args()
        .skip(1)
        .filter(|arg| !arg.starts_with('-'))
        .collect();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::with_initial_paths(initial_paths))
        .register_asynchronous_uri_scheme_protocol("docfile", protocol::handle_docfile_protocol)
        .invoke_handler(tauri::generate_handler![
            commands::fs_commands::open_paths,
            commands::fs_commands::close_file,
            commands::fs_commands::take_initial_paths,
            commands::document_commands::load_document,
            commands::document_commands::get_syntax_css,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
