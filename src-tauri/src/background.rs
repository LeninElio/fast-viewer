use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::RwLock;

use serde::{Deserialize, Serialize};
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_autostart::ManagerExt as AutostartManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use crate::explorer;

pub const DEFAULT_GLOBAL_SHORTCUT: &str = "Ctrl+Alt+O";
const CONFIG_FILE_NAME: &str = "background-settings.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundConfig {
    pub keep_in_background: bool,
    pub global_shortcut_enabled: bool,
    pub global_shortcut: String,
}

impl Default for BackgroundConfig {
    fn default() -> Self {
        Self {
            keep_in_background: true,
            global_shortcut_enabled: true,
            global_shortcut: DEFAULT_GLOBAL_SHORTCUT.to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundSettingsDto {
    pub keep_in_background: bool,
    pub global_shortcut_enabled: bool,
    pub global_shortcut: String,
    pub autostart_enabled: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateBackgroundSettingsInput {
    pub keep_in_background: Option<bool>,
    pub global_shortcut_enabled: Option<bool>,
    pub global_shortcut: Option<String>,
    pub autostart_enabled: Option<bool>,
}

pub struct BackgroundState {
    config: RwLock<BackgroundConfig>,
    quitting: AtomicBool,
}

impl Default for BackgroundState {
    fn default() -> Self {
        Self {
            config: RwLock::new(BackgroundConfig::default()),
            quitting: AtomicBool::new(false),
        }
    }
}

impl BackgroundState {
    pub fn config(&self) -> BackgroundConfig {
        self.config
            .read()
            .map(|guard| guard.clone())
            .unwrap_or_default()
    }

    pub fn set_config(&self, cfg: BackgroundConfig) {
        if let Ok(mut guard) = self.config.write() {
            *guard = cfg;
        }
    }

    pub fn keep_in_background(&self) -> bool {
        self.config
            .read()
            .map(|guard| guard.keep_in_background)
            .unwrap_or(true)
    }

    pub fn is_quitting(&self) -> bool {
        self.quitting.load(Ordering::SeqCst)
    }

    pub fn mark_quitting(&self) {
        self.quitting.store(true, Ordering::SeqCst);
    }
}

fn config_file_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join(CONFIG_FILE_NAME))
}

pub fn load_persisted_config(app: &AppHandle) -> BackgroundConfig {
    let Some(path) = config_file_path(app) else {
        return BackgroundConfig::default();
    };
    let Ok(raw) = fs::read_to_string(&path) else {
        return BackgroundConfig::default();
    };
    serde_json::from_str::<BackgroundConfig>(&raw).unwrap_or_default()
}

pub fn save_persisted_config(app: &AppHandle, cfg: &BackgroundConfig) -> Result<(), String> {
    let Some(path) = config_file_path(app) else {
        return Ok(());
    };
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| e.to_string())
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        // Briefly toggle always-on-top so Windows reliably brings the window
        // to the foreground even when invoked from a global hotkey in background.
        let _ = window.set_always_on_top(true);
        let _ = window.set_focus();
        let _ = window.set_always_on_top(false);
    }
}

pub fn handle_global_shortcut_trigger(app: &AppHandle) {
    // Capture selected Explorer/Desktop files BEFORE focusing Fast Viewer,
    // otherwise GetForegroundWindow() would return Fast Viewer itself.
    let selected_files = explorer::get_selected_explorer_files();

    show_main_window(app);

    if !selected_files.is_empty() {
        let _ = app.emit("open-external-files", selected_files);
    } else {
        let _ = app.emit("trigger-open-dialog", ());
    }
}

pub fn apply_global_shortcut(app: &AppHandle, cfg: &BackgroundConfig) -> Result<(), String> {
    let manager = app.global_shortcut();
    let _ = manager.unregister_all();

    if !cfg.global_shortcut_enabled {
        return Ok(());
    }

    let trimmed = cfg.global_shortcut.trim();
    if trimmed.is_empty() {
        return Ok(());
    }

    manager
        .on_shortcut(trimmed, move |app_handle, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                handle_global_shortcut_trigger(app_handle);
            }
        })
        .map_err(|e| format!("No se pudo registrar el atajo '{}': {}", trimmed, e))
}

pub fn get_autostart_enabled(app: &AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

pub fn set_autostart_enabled(app: &AppHandle, enabled: bool) -> Result<(), String> {
    let autolaunch = app.autolaunch();
    if enabled {
        autolaunch.enable().map_err(|e| e.to_string())
    } else {
        autolaunch.disable().map_err(|e| e.to_string())
    }
}

pub fn quit_application(app: &AppHandle) {
    if let Some(state) = app.try_state::<BackgroundState>() {
        state.mark_quitting();
    }
    let _ = app.global_shortcut().unregister_all();
    app.exit(0);
}

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let open_window = MenuItemBuilder::with_id("open_window", "Abrir Fast Viewer").build(app)?;
    let open_file = MenuItemBuilder::with_id("open_file", "Abrir archivo...").build(app)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItemBuilder::with_id("quit", "Salir").build(app)?;

    let menu = MenuBuilder::new(app)
        .items(&[&open_window, &open_file, &separator, &quit])
        .build()?;

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .tooltip("Fast Viewer")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open_window" => {
                show_main_window(app);
            }
            "open_file" => {
                show_main_window(app);
                let _ = app.emit("trigger-open-dialog", ());
            }
            "quit" => {
                quit_application(app);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::str::FromStr;
    use tauri_plugin_global_shortcut::Shortcut;

    #[test]
    fn parses_default_and_preset_shortcuts() {
        for combo in [
            "Ctrl+Alt+O",
            "Ctrl+Shift+O",
            "Alt+Space",
            "Ctrl+Alt+Space",
            "Ctrl+F5",
        ] {
            assert!(
                Shortcut::from_str(combo).is_ok(),
                "Expected shortcut '{}' to parse cleanly",
                combo
            );
        }
    }
}
