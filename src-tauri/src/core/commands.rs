
#[tauri::command]
pub fn hide_window(app: tauri::AppHandle) {
    crate::core::window::hide(&app);
}
