//! Pastes into the window behind Corely (X11, through XTEST).

#[cfg(target_os = "linux")]
use std::{thread, time::Duration};

#[cfg(target_os = "linux")]
const FOCUS_DELAY: Duration = Duration::from_millis(180);

/// Lets the previous window take focus back, then sends the paste keys.
#[cfg(target_os = "linux")]
pub fn into_focused_window() {
    if crate::platform::x11::is_wayland_session() {
        return;
    }
    tauri::async_runtime::spawn_blocking(|| {
        thread::sleep(FOCUS_DELAY);
        let _ = send_ctrl_v();
    });
}

/// Terminals paste with Ctrl+Shift+V (Ctrl+V is "insert next char
/// literally" there). Matched on the window's WM_CLASS.
fn is_terminal_class(class: &str) -> bool {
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

    use crate::platform::x11::{cardinals, connect, intern, sync};

    const XK_CONTROL_L: u32 = 0xffe3;
    const XK_SHIFT_L: u32 = 0xffe1;
    const XK_V: u32 = 0x0076;
    let (conn, screen) = connect().ok()?;
    let setup = conn.setup();
    let root = screen.root;

    // The window that got focus back is the one receiving the paste.
    let terminal = (|| {
        let active = intern(&conn, b"_NET_ACTIVE_WINDOW").ok()?;
        let win = *cardinals(&conn, root, active, AtomEnum::WINDOW, 1).first()?;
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
    sync(&conn).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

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
}
