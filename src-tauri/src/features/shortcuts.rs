use serde::{Deserialize, Serialize};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_store::StoreExt;

const STORE_FILE: &str = "shortcuts.json";
const STORE_KEY: &str = "shortcuts";

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ShortcutEntry {
    pub action: String,
    pub keys: Vec<String>,
}

pub const OPEN_CORELY: &str = "Abrir Corely";
pub const CLIPBOARD_HISTORY: &str = "Histórico do Clipboard";

/// Global (system-wide) shortcuts, all editable and all registered.
/// In-app keys (arrows, Enter, Esc) are fixed and only listed by the UI.
pub fn defaults() -> Vec<ShortcutEntry> {
    vec![
        ShortcutEntry {
            action: OPEN_CORELY.into(),
            keys: vec!["⌃".into(), "\\".into()],
        },
        // Ctrl+Alt+V: Ctrl+Shift+C/V belong to terminals (copy/paste).
        ShortcutEntry {
            action: CLIPBOARD_HISTORY.into(),
            keys: vec!["⌃".into(), "⌥".into(), "V".into()],
        },
    ]
}

/// Old defaults that were only shown, never registered, and now collide
/// with other apps (Ctrl+Shift+C is "copy" in terminals): replaced by the
/// current default instead of being registered system-wide.
fn is_retired_default(action: &str, keys: &[String]) -> bool {
    action == CLIPBOARD_HISTORY && keys == ["⌃", "⇧", "C"]
}

/// Keeps the user's keys for actions that still exist, dropping the old
/// in-app/fake entries an earlier version stored.
pub fn migrate(stored: Vec<ShortcutEntry>) -> Vec<ShortcutEntry> {
    defaults()
        .into_iter()
        .map(|d| match stored.iter().find(|s| s.action == d.action) {
            Some(s) if keys_to_shortcut(&s.keys).is_some() && !is_retired_default(&s.action, &s.keys) => {
                ShortcutEntry {
                    action: d.action,
                    keys: s.keys.clone(),
                }
            }
            _ => d,
        })
        .collect()
}

// Converts display-key tokens (⌃, ⇧, Espaço, ↵ …) into a Shortcut for the global plugin.
// Returns None if no non-modifier key is found — those shortcuts are in-app only.
pub fn keys_to_shortcut(keys: &[String]) -> Option<Shortcut> {
    let mut mods = Modifiers::empty();
    let mut code: Option<Code> = None;

    for key in keys {
        match key.as_str() {
            "⌃" => mods |= Modifiers::CONTROL,
            "⇧" => mods |= Modifiers::SHIFT,
            "⌥" => mods |= Modifiers::ALT,
            "⌘" => mods |= Modifiers::META,
            "Espaço" => code = Some(Code::Space),
            "Esc" => code = Some(Code::Escape),
            "↵" => code = Some(Code::Enter),
            "↑" => code = Some(Code::ArrowUp),
            "↓" => code = Some(Code::ArrowDown),
            "←" => code = Some(Code::ArrowLeft),
            "→" => code = Some(Code::ArrowRight),
            "⇥" => code = Some(Code::Tab),
            "⌫" => code = Some(Code::Backspace),
            "F1" => code = Some(Code::F1),
            "F2" => code = Some(Code::F2),
            "F3" => code = Some(Code::F3),
            "F4" => code = Some(Code::F4),
            "F5" => code = Some(Code::F5),
            "F6" => code = Some(Code::F6),
            "F7" => code = Some(Code::F7),
            "F8" => code = Some(Code::F8),
            "F9" => code = Some(Code::F9),
            "F10" => code = Some(Code::F10),
            "F11" => code = Some(Code::F11),
            "F12" => code = Some(Code::F12),
            k if k.chars().count() == 1 => {
                code = k.chars().next().and_then(char_to_code);
            }
            _ => {}
        }
    }

    code.map(|c| Shortcut::new(if mods.is_empty() { None } else { Some(mods) }, c))
}

fn char_to_code(c: char) -> Option<Code> {
    match c.to_ascii_uppercase() {
        'A' => Some(Code::KeyA),
        'B' => Some(Code::KeyB),
        'C' => Some(Code::KeyC),
        'D' => Some(Code::KeyD),
        'E' => Some(Code::KeyE),
        'F' => Some(Code::KeyF),
        'G' => Some(Code::KeyG),
        'H' => Some(Code::KeyH),
        'I' => Some(Code::KeyI),
        'J' => Some(Code::KeyJ),
        'K' => Some(Code::KeyK),
        'L' => Some(Code::KeyL),
        'M' => Some(Code::KeyM),
        'N' => Some(Code::KeyN),
        'O' => Some(Code::KeyO),
        'P' => Some(Code::KeyP),
        'Q' => Some(Code::KeyQ),
        'R' => Some(Code::KeyR),
        'S' => Some(Code::KeyS),
        'T' => Some(Code::KeyT),
        'U' => Some(Code::KeyU),
        'V' => Some(Code::KeyV),
        'W' => Some(Code::KeyW),
        'X' => Some(Code::KeyX),
        'Y' => Some(Code::KeyY),
        'Z' => Some(Code::KeyZ),
        '0' => Some(Code::Digit0),
        '1' => Some(Code::Digit1),
        '2' => Some(Code::Digit2),
        '3' => Some(Code::Digit3),
        '4' => Some(Code::Digit4),
        '5' => Some(Code::Digit5),
        '6' => Some(Code::Digit6),
        '7' => Some(Code::Digit7),
        '8' => Some(Code::Digit8),
        '9' => Some(Code::Digit9),
        '\\' => Some(Code::Backslash),
        '/' => Some(Code::Slash),
        '.' => Some(Code::Period),
        ',' => Some(Code::Comma),
        ';' => Some(Code::Semicolon),
        '\'' => Some(Code::Quote),
        '[' => Some(Code::BracketLeft),
        ']' => Some(Code::BracketRight),
        '-' => Some(Code::Minus),
        '=' => Some(Code::Equal),
        '`' => Some(Code::Backquote),
        _ => None,
    }
}

fn read_shortcuts<R: tauri::Runtime>(app: &impl tauri::Manager<R>) -> Vec<ShortcutEntry> {
    let stored: Option<Vec<ShortcutEntry>> = app
        .store(STORE_FILE)
        .ok()
        .and_then(|s| s.get(STORE_KEY))
        .and_then(|v| serde_json::from_value(v).ok());
    stored.map(migrate).unwrap_or_else(defaults)
}

fn write_shortcuts(app: &tauri::AppHandle, shortcuts: &[ShortcutEntry]) -> Result<(), String> {
    let store = app.store(STORE_FILE).map_err(|e| e.to_string())?;
    store.set(
        STORE_KEY,
        serde_json::to_value(shortcuts).map_err(|e| e.to_string())?,
    );
    store.save().map_err(|e| e.to_string())
}

/// What a global shortcut does when pressed.
fn on_press<R: tauri::Runtime>(action: &str, app: &tauri::AppHandle<R>) {
    match action {
        OPEN_CORELY => crate::platform::window::toggle(app),
        CLIPBOARD_HISTORY => {
            use tauri::Emitter;
            crate::platform::window::show(app);
            let _ = app.emit("corely://navigate", "clipboard");
        }
        _ => {}
    }
}

/// A global shortcut needs a modifier (or a function key): a plain letter
/// would be swallowed system-wide.
pub fn validate(keys: &[String]) -> Result<Shortcut, String> {
    let shortcut = keys_to_shortcut(keys).ok_or("Tecla não suportada para atalho global.")?;
    let has_mod = keys.iter().any(|k| ["⌃", "⌥", "⇧", "⌘"].contains(&k.as_str()));
    let fkey = keys
        .iter()
        .any(|k| k.len() >= 2 && k.starts_with('F') && k[1..].parse::<u8>().is_ok());
    if !has_mod && !fkey {
        return Err("Use Ctrl, Alt, Shift ou Super junto com a tecla (ou uma tecla F1–F12).".into());
    }
    Ok(shortcut)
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

// Called from lib.rs setup — reads the store and registers the saved global shortcuts.
pub fn init(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let shortcuts = read_shortcuts(app);
    register_all(app.handle(), &shortcuts);
    Ok(())
}

#[tauri::command]
pub fn get_shortcuts(app: tauri::AppHandle) -> Vec<ShortcutEntry> {
    read_shortcuts(&app)
}

#[tauri::command]
pub fn save_shortcut(app: tauri::AppHandle, index: usize, keys: Vec<String>) -> Result<(), String> {
    let mut shortcuts = read_shortcuts(&app);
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
    let failed = register_all(&app, &shortcuts);
    if failed.contains(&shortcuts[index].action) {
        // Taken by another program: keep the old combination working.
        register_all(&app, &previous);
        return Err("Essa combinação já está em uso por outro programa.".into());
    }
    write_shortcuts(&app, &shortcuts)
}

/// While a shortcut is being edited in Settings, global shortcuts are off:
/// otherwise pressing an existing combination runs it (and closes the
/// screen) instead of reaching the editor.
#[tauri::command]
pub fn suspend_shortcuts(app: tauri::AppHandle) {
    let _ = app.global_shortcut().unregister_all();
}

#[tauri::command]
pub fn resume_shortcuts(app: tauri::AppHandle) {
    let shortcuts = read_shortcuts(&app);
    register_all(&app, &shortcuts);
}

#[tauri::command]
pub fn reset_shortcuts(app: tauri::AppHandle) -> Result<Vec<ShortcutEntry>, String> {
    let defs = defaults();
    register_all(&app, &defs);
    write_shortcuts(&app, &defs)?;
    Ok(defs)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(k: &[&str]) -> Vec<String> {
        k.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn migrates_old_stored_lists() {
        let old = vec![
            ShortcutEntry {
                action: OPEN_CORELY.into(),
                keys: keys(&["⌃", "⇧", "F"]),
            },
            ShortcutEntry {
                action: "Busca de arquivos".into(),
                keys: keys(&["⌃", "⇧", "F"]),
            },
            ShortcutEntry {
                action: "Ver ações do item".into(),
                keys: keys(&["⌃", "K"]),
            },
        ];
        let m = migrate(old);
        assert_eq!(m.len(), 2);
        assert_eq!(m[0].keys, keys(&["⌃", "⇧", "F"]), "user's choice kept");
        assert_eq!(m[1].action, CLIPBOARD_HISTORY);
    }

    #[test]
    fn old_clipboard_default_does_not_steal_terminal_copy() {
        let old = vec![ShortcutEntry {
            action: CLIPBOARD_HISTORY.into(),
            keys: keys(&["⌃", "⇧", "C"]),
        }];
        assert_eq!(migrate(old)[1].keys, keys(&["⌃", "⌥", "V"]));
        let custom = vec![ShortcutEntry {
            action: CLIPBOARD_HISTORY.into(),
            keys: keys(&["⌃", "⇧", "H"]),
        }];
        assert_eq!(migrate(custom)[1].keys, keys(&["⌃", "⇧", "H"]));
    }

    #[test]
    fn validates_global_combinations() {
        assert!(validate(&keys(&["A"])).is_err());
        assert!(validate(&keys(&["⌃", "⇧", "F"])).is_ok());
        assert!(validate(&keys(&["F9"])).is_ok());
        assert!(validate(&keys(&["⌃", "Espaço"])).is_ok());
        assert!(validate(&keys(&["⌃", "Ç"])).is_err());
    }

    #[test]
    fn defaults_are_valid_and_distinct() {
        let d = defaults();
        let a = validate(&d[0].keys).unwrap();
        let b = validate(&d[1].keys).unwrap();
        assert_ne!(a, b);
    }
}
