//! Tauri commands of the clipboard.

use tauri::AppHandle;

use crate::platform::window;

use super::history::ClipItem;
use super::{history, paste, secret, system};

#[tauri::command]
pub fn get_clipboard_history() -> Vec<ClipItem> {
    history::all()
}

#[tauri::command]
pub fn delete_clipboard_item(id: u32) {
    history::remove(id);
}

#[tauri::command]
pub fn clear_clipboard_history() {
    history::clear();
}

#[tauri::command]
pub fn restore_clipboard_item(item: ClipItem, index: usize) {
    history::restore(item, index);
}

#[tauri::command]
pub fn write_clipboard(text: String) -> Result<(), String> {
    system::write(text)
}

/// For snippet placeholders.
#[tauri::command]
pub fn read_clipboard() -> Result<String, String> {
    system::read()
}

#[tauri::command]
pub fn write_secret_clipboard(text: String) -> Result<(), String> {
    secret::copy(text)
}

/// Copies `text`, hides Corely and pastes into the window that gets focus
/// back. Errors after hiding are not reported: the text is in the clipboard
/// either way.
#[tauri::command]
pub async fn paste_text(app: AppHandle, text: String) -> Result<(), String> {
    system::write(text)?;
    window::hide(&app);
    #[cfg(target_os = "linux")]
    paste::into_focused_window();
    Ok(())
}
