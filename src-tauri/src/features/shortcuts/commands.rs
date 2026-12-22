//! Tauri commands of the shortcut settings.

use tauri::AppHandle;

use super::registry;
use super::store::{read_shortcuts, ShortcutEntry};

#[tauri::command]
pub fn get_shortcuts(app: AppHandle) -> Vec<ShortcutEntry> {
    read_shortcuts(&app)
}

#[tauri::command]
pub fn save_shortcut(app: AppHandle, index: usize, keys: Vec<String>) -> Result<(), String> {
    registry::change(&app, index, keys)
}

#[tauri::command]
pub fn reset_shortcuts(app: AppHandle) -> Result<Vec<ShortcutEntry>, String> {
    registry::reset(&app)
}

/// While a shortcut is being edited in Settings, global shortcuts are off:
/// otherwise pressing an existing combination runs it (and closes the
/// screen) instead of reaching the editor.
#[tauri::command]
pub fn suspend_shortcuts(app: AppHandle) {
    registry::suspend(&app);
}

#[tauri::command]
pub fn resume_shortcuts(app: AppHandle) {
    registry::resume(&app);
}
