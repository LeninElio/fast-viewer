use tauri::{AppHandle, State};

use crate::background::{
    apply_global_shortcut, get_autostart_enabled, quit_application, save_persisted_config,
    set_autostart_enabled, BackgroundSettingsDto, BackgroundState, UpdateBackgroundSettingsInput,
};

#[tauri::command]
pub fn get_background_settings(
    app: AppHandle,
    state: State<'_, BackgroundState>,
) -> BackgroundSettingsDto {
    let cfg = state.config();
    BackgroundSettingsDto {
        keep_in_background: cfg.keep_in_background,
        global_shortcut_enabled: cfg.global_shortcut_enabled,
        global_shortcut: cfg.global_shortcut,
        autostart_enabled: get_autostart_enabled(&app),
    }
}

#[tauri::command]
pub fn update_background_settings(
    input: UpdateBackgroundSettingsInput,
    app: AppHandle,
    state: State<'_, BackgroundState>,
) -> Result<BackgroundSettingsDto, String> {
    let prev_cfg = state.config();
    let mut next_cfg = prev_cfg.clone();

    if let Some(keep) = input.keep_in_background {
        next_cfg.keep_in_background = keep;
    }
    if let Some(enabled) = input.global_shortcut_enabled {
        next_cfg.global_shortcut_enabled = enabled;
    }
    if let Some(shortcut) = input.global_shortcut {
        next_cfg.global_shortcut = shortcut.trim().to_string();
    }

    let shortcut_changed = prev_cfg.global_shortcut_enabled != next_cfg.global_shortcut_enabled
        || prev_cfg.global_shortcut != next_cfg.global_shortcut;

    if shortcut_changed {
        if let Err(err) = apply_global_shortcut(&app, &next_cfg) {
            // Roll back to previous shortcut registration so the user isn't left without one
            let _ = apply_global_shortcut(&app, &prev_cfg);
            return Err(err);
        }
    }

    if let Some(autostart) = input.autostart_enabled {
        set_autostart_enabled(&app, autostart)?;
    }

    state.set_config(next_cfg.clone());
    save_persisted_config(&app, &next_cfg)?;

    Ok(BackgroundSettingsDto {
        keep_in_background: next_cfg.keep_in_background,
        global_shortcut_enabled: next_cfg.global_shortcut_enabled,
        global_shortcut: next_cfg.global_shortcut,
        autostart_enabled: get_autostart_enabled(&app),
    })
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    quit_application(&app);
}
