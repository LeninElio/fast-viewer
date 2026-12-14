pub mod adapters;
pub mod background;
pub mod commands;
pub mod explorer;
pub mod protocol;
pub mod security;
pub mod watcher;

use background::BackgroundState;
use security::AppState;
use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let raw_args: Vec<String> = std::env::args().skip(1).collect();
    let start_in_background = raw_args.iter().any(|arg| arg == "--background");
    let initial_paths: Vec<String> = raw_args
        .into_iter()
        .filter(|arg| !arg.starts_with('-'))
        .collect();

    let builder = tauri::Builder::default();

    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
        let extra_paths: Vec<String> = args
            .iter()
            .skip(1)
            .filter(|arg| !arg.starts_with('-'))
            .cloned()
            .collect();
        let wants_background = args.iter().any(|arg| arg == "--background");

        if !extra_paths.is_empty() {
            background::show_main_window(app);
            let _ = app.emit("open-external-files", extra_paths);
        } else if !wants_background {
            background::show_main_window(app);
        }
    }));

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--background"]),
        ));

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::with_initial_paths(initial_paths))
        .manage(BackgroundState::default())
        .register_asynchronous_uri_scheme_protocol("docfile", protocol::handle_docfile_protocol)
        .setup(move |app| {
            let handle = app.handle();
            let cfg = background::load_persisted_config(handle);
            app.state::<BackgroundState>().set_config(cfg.clone());

            #[cfg(desktop)]
            {
                background::setup_tray(handle)?;
                if let Err(err) = background::apply_global_shortcut(handle, &cfg) {
                    eprintln!("Fast Viewer: {}", err);
                }
            }

            if !start_in_background {
                background::show_main_window(handle);
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<BackgroundState>();
                if !state.is_quitting() && state.keep_in_background() {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::fs_commands::open_paths,
            commands::fs_commands::close_file,
            commands::fs_commands::take_initial_paths,
            commands::document_commands::load_document,
            commands::document_commands::get_syntax_css,
            commands::background_commands::get_background_settings,
            commands::background_commands::update_background_settings,
            commands::background_commands::quit_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
