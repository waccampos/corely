#[cfg(target_os = "linux")]
use super::arrange;
use super::geometry::Action;

#[tauri::command]
pub async fn window_action(app: tauri::AppHandle, action: Action) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        use tauri::Manager;
        if let Some(reason) = arrange::unsupported_reason() {
            return Err(reason.into());
        }
        // Validate while the launcher is still visible to show the error.
        tauri::async_runtime::spawn_blocking(arrange::check_target)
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
            arrange::apply(action)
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
