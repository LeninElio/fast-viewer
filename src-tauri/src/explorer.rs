//! Reads the currently selected file(s) from the active Windows File Explorer
//! window (supporting Windows 11 tabs) or Desktop via Shell COM interfaces.

#[cfg(windows)]
pub fn get_selected_explorer_files() -> Vec<String> {
    // Run on a dedicated STA thread so COM apartment state never collides
    // with Tauri's main UI thread or Tokio worker threads.
    std::thread::spawn(get_selected_explorer_files_impl)
        .join()
        .unwrap_or_default()
}

#[cfg(not(windows))]
pub fn get_selected_explorer_files() -> Vec<String> {
    Vec::new()
}

#[cfg(windows)]
fn get_selected_explorer_files_impl() -> Vec<String> {
    use std::path::Path;
    use windows::core::{Interface, w};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IServiceProvider,
        CLSCTX_ALL, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::System::Variant::VARIANT;
    use windows::Win32::UI::Shell::{
        IFolderView, IShellBrowser, IShellItemArray, IShellWindows, IWebBrowserApp,
        SID_STopLevelBrowser, ShellWindows, CSIDL_DESKTOP, SIGDN_FILESYSPATH, SVGIO_SELECTION,
        SWC_DESKTOP, SWFO_NEEDDISPATCH,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        FindWindowExW, GetClassNameW, GetForegroundWindow,
    };

    struct ComGuard;
    impl Drop for ComGuard {
        fn drop(&mut self) {
            unsafe {
                CoUninitialize();
            }
        }
    }

    unsafe {
        let fg_hwnd = GetForegroundWindow();
        if fg_hwnd.0.is_null() {
            return Vec::new();
        }

        let mut class_buf = [0u16; 128];
        let class_len = GetClassNameW(fg_hwnd, &mut class_buf);
        if class_len == 0 {
            return Vec::new();
        }
        let class_name = String::from_utf16_lossy(&class_buf[..class_len as usize]);

        let is_explorer = matches!(class_name.as_str(), "CabinetWClass" | "ExploreWClass");
        let is_desktop = matches!(class_name.as_str(), "Progman" | "WorkerW");
        if !is_explorer && !is_desktop {
            return Vec::new();
        }

        if CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_err() {
            return Vec::new();
        }
        let _com = ComGuard;

        let Ok(shell_windows) =
            CoCreateInstance::<_, IShellWindows>(&ShellWindows, None, CLSCTX_ALL)
        else {
            return Vec::new();
        };

        let extract_from_browser = |browser: &IShellBrowser| -> Vec<String> {
            let Ok(shell_view) = browser.QueryActiveShellView() else {
                return Vec::new();
            };
            let Ok(folder_view) = shell_view.cast::<IFolderView>() else {
                return Vec::new();
            };
            let Ok(items) = folder_view.Items::<IShellItemArray>(SVGIO_SELECTION) else {
                return Vec::new();
            };
            let Ok(count) = items.GetCount() else {
                return Vec::new();
            };

            let mut paths = Vec::new();
            for i in 0..count {
                if let Ok(item) = items.GetItemAt(i) {
                    if let Ok(pwstr) = item.GetDisplayName(SIGDN_FILESYSPATH) {
                        if let Ok(path_str) = pwstr.to_string() {
                            if Path::new(&path_str).is_file() {
                                paths.push(path_str);
                            }
                        }
                        CoTaskMemFree(Some(pwstr.0 as *const _));
                    }
                }
            }
            paths
        };

        if is_desktop {
            let mut desktop_hwnd = 0i32;
            let loc = VARIANT::from(CSIDL_DESKTOP as i32);
            let empty = VARIANT::default();
            if let Ok(disp) = shell_windows.FindWindowSW(
                &loc,
                &empty,
                SWC_DESKTOP,
                &mut desktop_hwnd,
                SWFO_NEEDDISPATCH,
            ) {
                if let Ok(sp) = disp.cast::<IServiceProvider>() {
                    if let Ok(browser) = sp.QueryService::<IShellBrowser>(&SID_STopLevelBrowser) {
                        return extract_from_browser(&browser);
                    }
                }
            }
            return Vec::new();
        }

        // Windows 11 tabbed Explorer: the active tab is the first ShellTabWindowClass child
        let active_tab_hwnd = FindWindowExW(
            Some(fg_hwnd),
            None,
            w!("ShellTabWindowClass"),
            None,
        )
        .unwrap_or(HWND::default());

        let Ok(count) = shell_windows.Count() else {
            return Vec::new();
        };

        let fg_val = fg_hwnd.0 as isize;
        let mut fallback_browser: Option<IShellBrowser> = None;

        for i in 0..count {
            let idx = VARIANT::from(i);
            let Ok(disp) = shell_windows.Item(&idx) else {
                continue;
            };
            let Ok(web_browser) = disp.cast::<IWebBrowserApp>() else {
                continue;
            };
            let Ok(hwnd) = web_browser.HWND() else {
                continue;
            };
            if hwnd.0 as isize != fg_val {
                continue;
            }
            let Ok(sp) = web_browser.cast::<IServiceProvider>() else {
                continue;
            };
            let Ok(browser) = sp.QueryService::<IShellBrowser>(&SID_STopLevelBrowser) else {
                continue;
            };

            if !active_tab_hwnd.0.is_null() {
                if let Ok(tab_hwnd) = browser.GetWindow() {
                    if tab_hwnd == active_tab_hwnd {
                        return extract_from_browser(&browser);
                    }
                }
                if fallback_browser.is_none() {
                    fallback_browser = Some(browser);
                }
            } else {
                return extract_from_browser(&browser);
            }
        }

        if let Some(browser) = fallback_browser {
            return extract_from_browser(&browser);
        }

        Vec::new()
    }
}
