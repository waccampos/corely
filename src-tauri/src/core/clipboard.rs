use arboard::Clipboard;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct ClipItem {
    pub id: u32,
    #[serde(rename = "type")]
    pub item_type: String, // "code" | "url" | "text"
    pub content: String,
    pub timestamp: u64,
}

static HISTORY: OnceLock<Mutex<Vec<ClipItem>>> = OnceLock::new();
static NEXT_ID: AtomicU32 = AtomicU32::new(1);
// Paused while Corely window is focused — avoids capturing WebKitGTK text selections
static PAUSED: AtomicBool = AtomicBool::new(false);
/// Text copied as a secret (generated password): never recorded in history.
static SECRET: Mutex<Option<String>> = Mutex::new(None);
/// How long a copied secret stays in the clipboard.
const SECRET_TTL: Duration = Duration::from_secs(45);

fn is_secret(text: &str) -> bool {
    SECRET.lock().unwrap().as_deref() == Some(text)
}

pub fn set_paused(paused: bool) {
    PAUSED.store(paused, Ordering::Relaxed);
}

fn history() -> &'static Mutex<Vec<ClipItem>> {
    HISTORY.get_or_init(|| Mutex::new(Vec::new()))
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn classify(s: &str) -> &'static str {
    let s = s.trim();
    if s.starts_with("http://") || s.starts_with("https://") || s.starts_with("ftp://") {
        return "url";
    }
    let code_hints = [
        "fn ",
        "let ",
        "const ",
        "var ",
        "function ",
        "class ",
        "import ",
        "from ",
        "def ",
        "sudo ",
        "apt ",
        "git ",
        "npm ",
        "cargo ",
        "docker ",
        "#!/",
        "=>",
        "->",
        "::",
        "//",
        "/*",
        ") {",
        "() {",
    ];
    if code_hints.iter().any(|h| s.contains(h)) {
        return "code";
    }
    "text"
}

fn make_id() -> u32 {
    NEXT_ID.fetch_add(1, Ordering::Relaxed)
}

pub fn start_monitor(app: AppHandle) {
    thread::spawn(move || {
        let mut cb = match Clipboard::new() {
            Ok(c) => c,
            Err(_) => return,
        };
        let mut last = String::new();

        loop {
            thread::sleep(Duration::from_millis(500));

            if PAUSED.load(Ordering::Relaxed) {
                continue;
            }

            let text = match cb.get_text() {
                Ok(t) => t.trim().to_string(),
                Err(_) => continue,
            };

            if text.is_empty() || text == last {
                continue;
            }
            last = text.clone();
            if is_secret(&text) {
                continue;
            }

            let ts = now_secs();
            let item = ClipItem {
                id: make_id(),
                item_type: classify(&text).to_string(),
                content: text.clone(),
                timestamp: ts,
            };

            {
                let mut hist = history().lock().unwrap();
                // If already at top (e.g. from write_clipboard), skip
                if hist.first().map(|i| &i.content) == Some(&text) {
                    continue;
                }
                // Move to top if duplicate, otherwise prepend
                hist.retain(|i| i.content != text);
                hist.insert(0, item);
                if hist.len() > 50 {
                    hist.truncate(50);
                }
            }

            let _ = app.emit("clipboard-updated", ());
        }
    });
}

#[tauri::command]
pub fn get_clipboard_history() -> Vec<ClipItem> {
    history().lock().unwrap().clone()
}

#[tauri::command]
pub fn delete_clipboard_item(id: u32) {
    history().lock().unwrap().retain(|i| i.id != id);
}

#[tauri::command]
pub fn clear_clipboard_history() {
    history().lock().unwrap().clear();
}

#[tauri::command]
pub fn write_clipboard(text: String) -> Result<(), String> {
    Clipboard::new()
        .map_err(|e| e.to_string())?
        .set_text(text)
        .map_err(|e| e.to_string())
}

/// Copies a secret (e.g. a generated password): kept out of the history and
/// cleared from the clipboard after 45 s if it's still there.
#[tauri::command]
pub fn write_secret_clipboard(text: String) -> Result<(), String> {
    *SECRET.lock().unwrap() = Some(text.clone());
    write_clipboard(text.clone())?;
    thread::spawn(move || {
        thread::sleep(SECRET_TTL);
        if let Ok(mut cb) = Clipboard::new() {
            if cb.get_text().is_ok_and(|t| t.trim() == text.trim()) {
                let _ = cb.set_text(String::new());
            }
        }
        let mut secret = SECRET.lock().unwrap();
        if secret.as_deref() == Some(text.as_str()) {
            *secret = None;
        }
    });
    Ok(())
}

/// Puts back an item removed by mistake ("Desfazer"), at its old position.
#[tauri::command]
pub fn restore_clipboard_item(item: ClipItem, index: usize) {
    let mut hist = history().lock().unwrap();
    if hist.iter().any(|i| i.id == item.id || i.content == item.content) {
        return;
    }
    let at = index.min(hist.len());
    hist.insert(at, item);
}

/// Copies `text`, hides Corely and sends Ctrl+V to the window that gets
/// focus back (X11, through XTEST). Errors after hiding are not reported:
/// the text is in the clipboard either way.
#[tauri::command]
pub async fn paste_text(app: AppHandle, text: String) -> Result<(), String> {
    write_clipboard(text)?;
    crate::core::window::hide(&app);
    #[cfg(target_os = "linux")]
    {
        let wayland = std::env::var("XDG_SESSION_TYPE").is_ok_and(|t| t.eq_ignore_ascii_case("wayland"));
        if !wayland {
            tauri::async_runtime::spawn_blocking(|| {
                // Let the previous window take focus back first.
                thread::sleep(Duration::from_millis(180));
                let _ = send_ctrl_v();
            });
        }
    }
    Ok(())
}

/// Terminals paste with Ctrl+Shift+V (Ctrl+V is "insert next char
/// literally" there). Matched on the window's WM_CLASS.
pub fn is_terminal_class(class: &str) -> bool {
    let c = class.to_lowercase();
    c.contains("term")
        || [
            "kgx",
            "console",
            "konsole",
            "kitty",
            "alacritty",
            "tilix",
            "ptyxis",
            "ghostty",
            "guake",
            "tilda",
            "foot",
            "warp",
            "urxvt",
            "rxvt",
            "st-256color",
            "blackbox",
        ]
        .iter()
        .any(|t| c == *t || c.ends_with(&format!(".{t}")))
}

#[cfg(target_os = "linux")]
fn send_ctrl_v() -> Option<()> {
    use x11rb::connection::Connection;
    use x11rb::protocol::xproto::{AtomEnum, ConnectionExt as _, KEY_PRESS_EVENT, KEY_RELEASE_EVENT};
    use x11rb::protocol::xtest::ConnectionExt as _;
    use x11rb::rust_connection::RustConnection;

    const XK_CONTROL_L: u32 = 0xffe3;
    const XK_SHIFT_L: u32 = 0xffe1;
    const XK_V: u32 = 0x0076;
    let (conn, screen) = RustConnection::connect(None).ok()?;
    let setup = conn.setup();
    let root = setup.roots[screen].root;

    // The window that got focus back is the one receiving the paste.
    let terminal = (|| {
        let active = conn
            .intern_atom(false, b"_NET_ACTIVE_WINDOW")
            .ok()?
            .reply()
            .ok()?
            .atom;
        let win = conn
            .get_property(false, root, active, AtomEnum::WINDOW, 0, 1)
            .ok()?
            .reply()
            .ok()?
            .value32()?
            .next()?;
        let class = conn
            .get_property(false, win, AtomEnum::WM_CLASS, AtomEnum::STRING, 0, 256)
            .ok()?
            .reply()
            .ok()?;
        // WM_CLASS is "instance\0class\0".
        Some(
            class
                .value
                .split(|b| *b == 0)
                .any(|part| is_terminal_class(&String::from_utf8_lossy(part))),
        )
    })()
    .unwrap_or(false);

    let (min, max) = (setup.min_keycode, setup.max_keycode);
    let map = conn.get_keyboard_mapping(min, max - min + 1).ok()?.reply().ok()?;
    let per = map.keysyms_per_keycode as usize;
    let keycode = |sym: u32| -> Option<u8> {
        map.keysyms
            .chunks(per)
            .position(|syms| syms.contains(&sym))
            .map(|i| min + i as u8)
    };
    let (ctrl, shift, v) = (keycode(XK_CONTROL_L)?, keycode(XK_SHIFT_L)?, keycode(XK_V)?);
    let mut keys = vec![ctrl];
    if terminal {
        keys.push(shift);
    }
    keys.push(v);
    for &key in &keys {
        conn.xtest_fake_input(KEY_PRESS_EVENT, key, x11rb::CURRENT_TIME, root, 0, 0, 0)
            .ok()?;
    }
    for &key in keys.iter().rev() {
        conn.xtest_fake_input(KEY_RELEASE_EVENT, key, x11rb::CURRENT_TIME, root, 0, 0, 0)
            .ok()?;
    }
    conn.flush().ok()?;
    conn.get_input_focus().ok()?.reply().ok()?;
    Some(())
}

/// Current clipboard text (empty when it holds no text), for snippet placeholders.
#[tauri::command]
pub fn read_clipboard() -> Result<String, String> {
    Clipboard::new()
        .map_err(|e| e.to_string())?
        .get_text()
        .or_else(|e| match e {
            arboard::Error::ContentNotAvailable => Ok(String::new()),
            e => Err(e.to_string()),
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restore_puts_the_item_back_in_place_once() {
        let mut hist = history().lock().unwrap();
        hist.clear();
        for (id, c) in [(901, "a"), (902, "b")] {
            hist.push(ClipItem {
                id,
                item_type: "text".into(),
                content: c.into(),
                timestamp: 0,
            });
        }
        drop(hist);
        let removed = ClipItem {
            id: 903,
            item_type: "text".into(),
            content: "x".into(),
            timestamp: 0,
        };
        restore_clipboard_item(removed.clone(), 1);
        restore_clipboard_item(removed, 1);
        let contents: Vec<String> = history()
            .lock()
            .unwrap()
            .iter()
            .map(|i| i.content.clone())
            .collect();
        assert_eq!(contents, vec!["a", "x", "b"]);
        history().lock().unwrap().clear();
    }

    #[test]
    fn recognizes_terminals() {
        for t in [
            "gnome-terminal-server",
            "Gnome-terminal",
            "kgx",
            "org.gnome.Console",
            "konsole",
            "kitty",
            "Alacritty",
            "xfce4-terminal",
            "Tilix",
            "com.mitchellh.ghostty",
            "org.gnome.Ptyxis",
            "XTerm",
        ] {
            assert!(is_terminal_class(t), "{t}");
        }
        for app in [
            "gedit",
            "org.gnome.TextEditor",
            "firefox",
            "Code",
            "Navigator",
            "google-chrome",
        ] {
            assert!(!is_terminal_class(app), "{app}");
        }
    }

    #[test]
    fn secrets_are_recognized() {
        *SECRET.lock().unwrap() = Some("s3nh@".into());
        assert!(is_secret("s3nh@"));
        assert!(!is_secret("outra"));
        *SECRET.lock().unwrap() = None;
    }
}
