//! Which window the user was working in before the launcher opened.

use std::sync::Mutex;

use x11rb::protocol::xproto::{AtomEnum, ConnectionExt as _};

use super::geometry::{pick_monitor, Rect};
use super::x11::{cardinals, connect, extents, intern, is_available, monitors, outer_rect};

/// The window that had focus right before the launcher was shown.
static PREVIOUS: Mutex<Option<u32>> = Mutex::new(None);

/// The remembered window, if there is one to act on.
pub fn previous() -> Option<u32> {
    *PREVIOUS.lock().unwrap()
}

#[cfg(test)]
pub fn set_previous(win: u32) {
    *PREVIOUS.lock().unwrap() = Some(win);
}

enum Active {
    /// Another app's window: the target from now on.
    Other(u32),
    /// Corely itself (launcher summoned again): keep the previous target.
    Corely,
    /// Desktop, dock or nothing focused: no target.
    Nothing,
}

/// Called right before the launcher is shown.
pub fn remember() {
    if !is_available() {
        return;
    }
    let active = (|| -> Option<Active> {
        let (conn, screen) = connect().ok()?;
        let root = screen.root;
        let active = intern(&conn, b"_NET_ACTIVE_WINDOW").ok()?;
        let pid_atom = intern(&conn, b"_NET_WM_PID").ok()?;
        let window_type = intern(&conn, b"_NET_WM_WINDOW_TYPE").ok()?;
        let desktop = intern(&conn, b"_NET_WM_WINDOW_TYPE_DESKTOP").ok()?;
        let dock = intern(&conn, b"_NET_WM_WINDOW_TYPE_DOCK").ok()?;
        let win = cardinals(&conn, root, active, AtomEnum::WINDOW, 1)
            .first()
            .copied()
            .unwrap_or(0);
        if win == 0 || win == root {
            return Some(Active::Nothing);
        }
        let pid = cardinals(&conn, win, pid_atom, AtomEnum::CARDINAL, 1)
            .first()
            .copied();
        if pid == Some(std::process::id()) {
            return Some(Active::Corely);
        }
        let types = cardinals(&conn, win, window_type, AtomEnum::ATOM, 8);
        if types.iter().any(|&t| t == desktop || t == dock) {
            return Some(Active::Nothing);
        }
        Some(Active::Other(win))
    })();
    let mut prev = PREVIOUS.lock().unwrap();
    match active {
        Some(Active::Other(win)) => *prev = Some(win),
        Some(Active::Corely) => {}
        // Never fall back to an old window (it may be minimized or on
        // another workspace by now).
        Some(Active::Nothing) | None => *prev = None,
    }
}

/// Monitor where the launcher should appear: the one holding the window
/// that was focused before it, else the one under the mouse pointer.
pub fn launcher_monitor() -> Option<Rect> {
    if !is_available() {
        return None;
    }
    let (conn, screen) = connect().ok()?;
    let root = screen.root;
    let mons = monitors(&conn, root, &screen);
    let prev = previous();
    if let Some(win) = prev {
        if let Ok(frame_extents) = intern(&conn, b"_NET_FRAME_EXTENTS") {
            let ext = extents(&conn, win, frame_extents);
            if let Ok(rect) = outer_rect(&conn, root, win, &ext) {
                return pick_monitor(&mons, &rect);
            }
        }
    }
    let ptr = conn.query_pointer(root).ok()?.reply().ok()?;
    let at = Rect::new(ptr.root_x as i32, ptr.root_y as i32, 1, 1);
    pick_monitor(&mons, &at)
}
