//! Registers global shortcuts with the system and runs their actions.

use tauri::{AppHandle, Emitter};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use crate::platform::window;

use super::keys::{keys_to_shortcut, validate};
use super::store::{
    defaults, read_shortcuts, write_shortcuts, ShortcutEntry, CLIPBOARD_HISTORY, OPEN_CORELY,
};

/// Opening this way starts at the launcher; the clipboard shortcut and the
/// tray don't.
fn toggle_corely<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if window::toggle(app) {
        let _ = app.emit("corely://opened", ());
    }
}

/// What a global shortcut does when pressed.
fn on_press<R: tauri::Runtime>(action: &str, app: &tauri::AppHandle<R>) {
    match action {
        OPEN_CORELY => toggle_corely(app),
        CLIPBOARD_HISTORY => {
            window::show(app);
            let _ = app.emit("corely://navigate", "clipboard");
        }
        _ => {}
    }
}

/// (Re)registers every global shortcut. Returns the ones that failed.
fn register_all<R: tauri::Runtime>(app: &tauri::AppHandle<R>, shortcuts: &[ShortcutEntry]) -> Vec<String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let mut failed = Vec::new();
    for entry in shortcuts {
        let Some(sc) = keys_to_shortcut(&entry.keys) else {
            continue;
        };
        let action = entry.action.clone();
        let result = gs.on_shortcut(sc, move |app, _, event| {
            if event.state() == ShortcutState::Pressed {
                on_press(&action, app);
            }
        });
        if let Err(e) = result {
            eprintln!("[shortcut] failed to register '{}': {e}", entry.keys.join("+"));
            failed.push(entry.action.clone());
        }
    }
    failed
}

/// Registers the saved shortcuts when the app starts.
pub fn init(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let shortcuts = read_shortcuts(app);
    register_all(app.handle(), &shortcuts);
    Ok(())
}

/// Applies the saved shortcuts again.
pub fn resume(app: &AppHandle) {
    register_all(app, &read_shortcuts(app));
}

/// Turns every global shortcut off until `resume`.
pub fn suspend(app: &AppHandle) {
    let _ = app.global_shortcut().unregister_all();
}

/// Changes one combination, unless it is invalid or already taken.
pub fn change(app: &AppHandle, index: usize, keys: Vec<String>) -> Result<(), String> {
    let mut shortcuts = read_shortcuts(app);
    if index >= shortcuts.len() {
        return Err(format!("index {index} fora do intervalo"));
    }
    let new_sc = validate(&keys)?;
    if let Some(other) = shortcuts
        .iter()
        .enumerate()
        .find(|(i, s)| *i != index && keys_to_shortcut(&s.keys) == Some(new_sc))
    {
        return Err(format!("Essa combinação já é usada por \"{}\".", other.1.action));
    }
    let previous = shortcuts.clone();
    shortcuts[index].keys = keys;
    let failed = register_all(app, &shortcuts);
    if failed.contains(&shortcuts[index].action) {
        // Taken by another program: keep the old combination working.
        register_all(app, &previous);
        return Err("Essa combinação já está em uso por outro programa.".into());
    }
    write_shortcuts(app, &shortcuts)
}

pub fn reset(app: &AppHandle) -> Result<Vec<ShortcutEntry>, String> {
    let defs = defaults();
    register_all(app, &defs);
    write_shortcuts(app, &defs)?;
    Ok(defs)
}
