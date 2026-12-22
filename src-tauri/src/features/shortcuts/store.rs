//! Which shortcuts exist, and the combinations the user saved.

use serde::{Deserialize, Serialize};
use tauri_plugin_store::StoreExt;

use super::keys::keys_to_shortcut;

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
fn migrate(stored: Vec<ShortcutEntry>) -> Vec<ShortcutEntry> {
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

pub fn read_shortcuts<R: tauri::Runtime>(app: &impl tauri::Manager<R>) -> Vec<ShortcutEntry> {
    let stored: Option<Vec<ShortcutEntry>> = app
        .store(STORE_FILE)
        .ok()
        .and_then(|s| s.get(STORE_KEY))
        .and_then(|v| serde_json::from_value(v).ok());
    stored.map(migrate).unwrap_or_else(defaults)
}

pub fn write_shortcuts(app: &tauri::AppHandle, shortcuts: &[ShortcutEntry]) -> Result<(), String> {
    let store = app.store(STORE_FILE).map_err(|e| e.to_string())?;
    store.set(
        STORE_KEY,
        serde_json::to_value(shortcuts).map_err(|e| e.to_string())?,
    );
    store.save().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::super::keys::validate;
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
    fn defaults_are_valid_and_distinct() {
        let d = defaults();
        let a = validate(&d[0].keys).unwrap();
        let b = validate(&d[1].keys).unwrap();
        assert_ne!(a, b);
    }
}
