//! Window management: snap the window that was active before the launcher
//! opened to halves, quarters, maximized or centered. X11 only.

pub mod geometry;
#[cfg(target_os = "linux")]
mod x11;

use geometry::Action;

/// Records the active window; call right before showing the launcher.
pub fn remember_active_window() {
    #[cfg(target_os = "linux")]
    if x11::unsupported_reason().is_none() {
        x11::remember_active_window();
    }
}

/// Monitor rectangle (physical pixels) for placing the launcher.
pub fn launcher_monitor() -> Option<geometry::Rect> {
    #[cfg(target_os = "linux")]
    if x11::unsupported_reason().is_none() {
        return x11::launcher_monitor();
    }
    None
}

#[tauri::command]
pub async fn window_action(app: tauri::AppHandle, action: Action) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        use tauri::Manager;
        if let Some(reason) = x11::unsupported_reason() {
            return Err(reason.into());
        }
        // Validate while the launcher is still visible to show the error.
        tauri::async_runtime::spawn_blocking(x11::check_target)
            .await
            .map_err(|e| e.to_string())??;
        // Hide the launcher first (and wait for it), so the arranged window
        // gets focus back.
        let (tx, rx) = std::sync::mpsc::channel();
        let inner = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(w) = inner.get_webview_window("main") {
                let _ = w.hide();
            }
            let _ = tx.send(());
        });
        tauri::async_runtime::spawn_blocking(move || {
            let _ = rx.recv_timeout(std::time::Duration::from_millis(300));
            x11::apply(action)
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (app, action);
        Err("Gerenciamento de janelas disponível apenas no Linux (X11).".into())
    }
}
