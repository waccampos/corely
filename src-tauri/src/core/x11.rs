//! X11 plumbing shared by window management, focus, paste and color picking.

use x11rb::connection::Connection;
use x11rb::protocol::xproto::*;
use x11rb::rust_connection::RustConnection;

/// EWMH "source indication" of pagers: window managers honour it without
/// focus-stealing prevention.
pub const SOURCE_PAGER: u32 = 2;

/// Wayland sessions, where X11 tricks don't reach other apps' windows.
pub fn is_wayland_session() -> bool {
    std::env::var("XDG_SESSION_TYPE").is_ok_and(|t| t.eq_ignore_ascii_case("wayland"))
}

/// Connects to `$DISPLAY`; returns the default screen too.
pub fn connect() -> Result<(RustConnection, Screen), String> {
    let (conn, screen_num) = RustConnection::connect(None).map_err(err)?;
    let screen = conn.setup().roots[screen_num].clone();
    Ok((conn, screen))
}

pub fn err(e: impl std::fmt::Display) -> String {
    format!("Erro do X11: {e}")
}

pub fn intern(conn: &RustConnection, name: &[u8]) -> Result<Atom, String> {
    Ok(conn
        .intern_atom(false, name)
        .map_err(err)?
        .reply()
        .map_err(err)?
        .atom)
}

/// A 32-bit list property; empty when missing.
pub fn cardinals(conn: &RustConnection, win: Window, prop: Atom, ty: impl Into<Atom>, len: u32) -> Vec<u32> {
    conn.get_property(false, win, prop, ty, 0, len)
        .ok()
        .and_then(|c| c.reply().ok())
        .and_then(|r| r.value32().map(|v| v.collect()))
        .unwrap_or_default()
}

/// Asks the window manager to act on `win` (EWMH client message).
pub fn send(
    conn: &RustConnection,
    root: Window,
    win: Window,
    ty: Atom,
    data: [u32; 5],
) -> Result<(), String> {
    let event = ClientMessageEvent::new(32, win, ty, data);
    conn.send_event(
        false,
        root,
        EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY,
        event,
    )
    .map_err(err)?;
    Ok(())
}

/// Round-trip to the server: makes sure every request sent so far was
/// processed before the connection is dropped (otherwise X may discard
/// them, which made actions fail ~40% of the time).
pub fn sync(conn: &RustConnection) -> Result<(), String> {
    conn.flush().map_err(err)?;
    conn.get_input_focus().map_err(err)?.reply().map_err(err)?;
    Ok(())
}
