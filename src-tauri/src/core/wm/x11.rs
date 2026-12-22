//! X11 side of the window manager: remembers the window that was active
//! before the launcher opened and moves it through EWMH client messages, so
//! the window manager stays in charge (animations, constraints, tiling).

use std::sync::Mutex;

use x11rb::connection::Connection;
use x11rb::protocol::randr::ConnectionExt as _;
use x11rb::protocol::xproto::*;
use x11rb::rust_connection::RustConnection;

use super::geometry::{
    client_request, grow, pick_monitor, shrink, target, usable_area, Action, Extents, Rect,
};

/// The window that had focus right before the launcher was shown.
static PREVIOUS: Mutex<Option<u32>> = Mutex::new(None);

const SOURCE_PAGER: u32 = 2;
const NET_WM_STATE_REMOVE: u32 = 0;
const NET_WM_STATE_ADD: u32 = 1;

/// Wayland sessions don't let one client move another's windows.
pub fn unsupported_reason() -> Option<&'static str> {
    let wayland = std::env::var("XDG_SESSION_TYPE").is_ok_and(|t| t.eq_ignore_ascii_case("wayland"))
        || std::env::var_os("WAYLAND_DISPLAY").is_some();
    if wayland {
        Some("O gerenciamento de janelas só funciona em sessões X11; no Wayland o sistema não permite mover janelas de outros apps.")
    } else if std::env::var_os("DISPLAY").is_none() {
        Some("Nenhum servidor X11 encontrado.")
    } else {
        None
    }
}

struct Atoms {
    active: Atom,
    pid: Atom,
    workarea: Atom,
    current_desktop: Atom,
    frame_extents: Atom,
    gtk_frame_extents: Atom,
    moveresize: Atom,
    state: Atom,
    max_vert: Atom,
    max_horz: Atom,
    fullscreen: Atom,
    window_type: Atom,
    type_desktop: Atom,
    type_dock: Atom,
}

fn intern(conn: &RustConnection, name: &[u8]) -> Result<Atom, String> {
    Ok(conn
        .intern_atom(false, name)
        .map_err(err)?
        .reply()
        .map_err(err)?
        .atom)
}

fn err(e: impl std::fmt::Display) -> String {
    format!("Erro do X11: {e}")
}

impl Atoms {
    fn new(conn: &RustConnection) -> Result<Self, String> {
        Ok(Self {
            active: intern(conn, b"_NET_ACTIVE_WINDOW")?,
            pid: intern(conn, b"_NET_WM_PID")?,
            workarea: intern(conn, b"_NET_WORKAREA")?,
            current_desktop: intern(conn, b"_NET_CURRENT_DESKTOP")?,
            frame_extents: intern(conn, b"_NET_FRAME_EXTENTS")?,
            gtk_frame_extents: intern(conn, b"_GTK_FRAME_EXTENTS")?,
            moveresize: intern(conn, b"_NET_MOVERESIZE_WINDOW")?,
            state: intern(conn, b"_NET_WM_STATE")?,
            max_vert: intern(conn, b"_NET_WM_STATE_MAXIMIZED_VERT")?,
            max_horz: intern(conn, b"_NET_WM_STATE_MAXIMIZED_HORZ")?,
            fullscreen: intern(conn, b"_NET_WM_STATE_FULLSCREEN")?,
            window_type: intern(conn, b"_NET_WM_WINDOW_TYPE")?,
            type_desktop: intern(conn, b"_NET_WM_WINDOW_TYPE_DESKTOP")?,
            type_dock: intern(conn, b"_NET_WM_WINDOW_TYPE_DOCK")?,
        })
    }
}

fn cardinals(conn: &RustConnection, win: Window, prop: Atom, ty: impl Into<Atom>, len: u32) -> Vec<u32> {
    conn.get_property(false, win, prop, ty, 0, len)
        .ok()
        .and_then(|c| c.reply().ok())
        .and_then(|r| r.value32().map(|v| v.collect()))
        .unwrap_or_default()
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
pub fn remember_active_window() {
    let active = (|| -> Option<Active> {
        let (conn, screen) = RustConnection::connect(None).ok()?;
        let root = conn.setup().roots[screen].root;
        let atoms = Atoms::new(&conn).ok()?;
        let win = cardinals(&conn, root, atoms.active, AtomEnum::WINDOW, 1)
            .first()
            .copied()
            .unwrap_or(0);
        if win == 0 || win == root {
            return Some(Active::Nothing);
        }
        let pid = cardinals(&conn, win, atoms.pid, AtomEnum::CARDINAL, 1)
            .first()
            .copied();
        if pid == Some(std::process::id()) {
            return Some(Active::Corely);
        }
        let types = cardinals(&conn, win, atoms.window_type, AtomEnum::ATOM, 8);
        if types
            .iter()
            .any(|&t| t == atoms.type_desktop || t == atoms.type_dock)
        {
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

/// Fails (before the launcher hides) when there's nothing to arrange.
pub fn check_target() -> Result<(), String> {
    let win = PREVIOUS
        .lock()
        .unwrap()
        .ok_or("Nenhuma janela para organizar: abra o launcher com outro app em foco.")?;
    let (conn, _) = RustConnection::connect(None).map_err(err)?;
    let exists = conn.get_geometry(win).map_err(err)?.reply().is_ok();
    if exists {
        Ok(())
    } else {
        Err("A janela anterior não existe mais.".into())
    }
}

fn extents(conn: &RustConnection, win: Window, prop: Atom) -> Extents {
    match cardinals(conn, win, prop, AtomEnum::CARDINAL, 4)[..] {
        [left, right, top, bottom] => Extents {
            left,
            right,
            top,
            bottom,
        },
        _ => Extents::default(),
    }
}

/// Per-monitor work areas published by Mutter (`_GTK_WORKAREAS_D<n>`),
/// else the desktop-wide `_NET_WORKAREA`.
fn workareas(conn: &RustConnection, root: Window, atoms: &Atoms) -> Vec<Rect> {
    let desktop = cardinals(conn, root, atoms.current_desktop, AtomEnum::CARDINAL, 1)
        .first()
        .copied()
        .unwrap_or(0);
    let rects = |v: Vec<u32>| {
        v.chunks_exact(4)
            .map(|c| Rect::new(c[0] as i32, c[1] as i32, c[2], c[3]))
            .collect::<Vec<_>>()
    };
    if let Ok(gtk) = intern(conn, format!("_GTK_WORKAREAS_D{desktop}").as_bytes()) {
        let per_monitor = rects(cardinals(conn, root, gtk, AtomEnum::CARDINAL, 4 * 16));
        if !per_monitor.is_empty() {
            return per_monitor;
        }
    }
    // _NET_WORKAREA holds 4 cardinals per desktop.
    rects(cardinals(conn, root, atoms.workarea, AtomEnum::CARDINAL, 4 * 64))
        .into_iter()
        .nth(desktop as usize)
        .into_iter()
        .collect()
}

fn send(conn: &RustConnection, root: Window, win: Window, ty: Atom, data: [u32; 5]) -> Result<(), String> {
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

/// Outer rectangle (frame included) in root coordinates.
fn outer_rect(conn: &RustConnection, root: Window, win: Window, ext: &Extents) -> Result<Rect, String> {
    let geo = conn.get_geometry(win).map_err(err)?.reply().map_err(err)?;
    let pos = conn
        .translate_coordinates(win, root, 0, 0)
        .map_err(err)?
        .reply()
        .map_err(err)?;
    Ok(Rect::new(
        pos.dst_x as i32 - ext.left as i32,
        pos.dst_y as i32 - ext.top as i32,
        geo.width as u32 + ext.left + ext.right,
        geo.height as u32 + ext.top + ext.bottom,
    ))
}

fn monitors(conn: &RustConnection, root: Window, screen: &Screen) -> Vec<Rect> {
    let list = conn
        .randr_get_monitors(root, true)
        .ok()
        .and_then(|c| c.reply().ok())
        .map(|r| {
            r.monitors
                .iter()
                .map(|m| Rect::new(m.x as i32, m.y as i32, m.width as u32, m.height as u32))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    if list.is_empty() {
        vec![Rect::new(
            0,
            0,
            screen.width_in_pixels as u32,
            screen.height_in_pixels as u32,
        )]
    } else {
        list
    }
}

pub fn apply(action: Action) -> Result<(), String> {
    let win = PREVIOUS
        .lock()
        .unwrap()
        .ok_or("Nenhuma janela para organizar: abra o launcher com outro app em foco.")?;
    let (conn, screen_num) = RustConnection::connect(None).map_err(err)?;
    let screen = conn.setup().roots[screen_num].clone();
    let root = screen.root;
    let atoms = Atoms::new(&conn)?;

    // The window may have been closed since the launcher opened.
    conn.get_geometry(win)
        .map_err(err)?
        .reply()
        .map_err(|_| "A janela anterior não existe mais.".to_string())?;

    let ext = extents(&conn, win, atoms.frame_extents);
    // GTK client-side decorations: invisible shadow inside the X window.
    let shadow = extents(&conn, win, atoms.gtk_frame_extents);

    let states = cardinals(&conn, win, atoms.state, AtomEnum::ATOM, 32);
    let was_maximized = states.iter().any(|&s| s == atoms.max_vert || s == atoms.max_horz);
    let before = outer_rect(&conn, root, win, &ext)?;

    // Leave maximized/fullscreen first, or the WM ignores the new geometry.
    for (a, b) in [(atoms.max_vert, atoms.max_horz), (atoms.fullscreen, 0)] {
        send(
            &conn,
            root,
            win,
            atoms.state,
            [NET_WM_STATE_REMOVE, a, b, SOURCE_PAGER, 0],
        )?;
    }

    if action == Action::Maximize {
        send(
            &conn,
            root,
            win,
            atoms.state,
            [NET_WM_STATE_ADD, atoms.max_vert, atoms.max_horz, SOURCE_PAGER, 0],
        )?;
    } else {
        conn.flush().map_err(err)?;
        // Center keeps the size, so it needs the restored (unmaximized) one.
        let mut current = before;
        if was_maximized && action == Action::Center {
            for _ in 0..20 {
                std::thread::sleep(std::time::Duration::from_millis(15));
                current = outer_rect(&conn, root, win, &ext)?;
                if current != before {
                    break;
                }
            }
        }
        let visible = shrink(&current, &shadow);
        let monitor =
            pick_monitor(&monitors(&conn, root, &screen), &visible).ok_or("Nenhum monitor encontrado.")?;
        let area = usable_area(&monitor, &workareas(&conn, root, &atoms));
        let outer = grow(&target(action, &area, &visible), &shadow);
        let req = client_request(&outer, &ext);
        // gravity NorthWest (1) | x,y,w,h present (bits 8-11) | source pager (bits 12-13)
        let flags = 1 | (0b1111 << 8) | (SOURCE_PAGER << 12);
        send(
            &conn,
            root,
            win,
            atoms.moveresize,
            [flags, req.x as u32, req.y as u32, req.w, req.h],
        )?;
    }
    // Give focus back to the window that was arranged.
    send(&conn, root, win, atoms.active, [SOURCE_PAGER, 0, 0, 0, 0])?;
    sync(&conn)
}

/// Round-trip to the server: makes sure every request sent so far was
/// processed before the connection is dropped (otherwise X may discard
/// them, which made actions fail ~40% of the time).
fn sync(conn: &RustConnection) -> Result<(), String> {
    conn.flush().map_err(err)?;
    conn.get_input_focus().map_err(err)?.reply().map_err(err)?;
    Ok(())
}

/// Monitor where the launcher should appear: the one holding the window
/// that was focused before it, else the one under the mouse pointer.
pub fn launcher_monitor() -> Option<Rect> {
    let (conn, screen_num) = RustConnection::connect(None).ok()?;
    let screen = conn.setup().roots[screen_num].clone();
    let root = screen.root;
    let mons = monitors(&conn, root, &screen);
    let prev = *PREVIOUS.lock().unwrap();
    if let Some(win) = prev {
        if let Ok(atoms) = Atoms::new(&conn) {
            let ext = extents(&conn, win, atoms.frame_extents);
            if let Ok(rect) = outer_rect(&conn, root, win, &ext) {
                return pick_monitor(&mons, &rect);
            }
        }
    }
    let ptr = conn.query_pointer(root).ok()?.reply().ok()?;
    let at = Rect::new(ptr.root_x as i32, ptr.root_y as i32, 1, 1);
    pick_monitor(&mons, &at)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    /// Moves a throwaway window of its own on the real X server, so it's
    /// ignored by default: `cargo test --lib wm -- --ignored`.
    #[test]
    #[ignore]
    fn snaps_a_real_window() {
        if unsupported_reason().is_some() {
            return;
        }
        let (conn, screen_num) = RustConnection::connect(None).unwrap();
        let screen = conn.setup().roots[screen_num].clone();
        let win = conn.generate_id().unwrap();
        conn.create_window(
            x11rb::COPY_DEPTH_FROM_PARENT,
            win,
            screen.root,
            50,
            50,
            300,
            200,
            0,
            WindowClass::INPUT_OUTPUT,
            0,
            &CreateWindowAux::new().background_pixel(screen.white_pixel),
        )
        .unwrap();
        conn.map_window(win).unwrap();
        conn.flush().unwrap();
        std::thread::sleep(Duration::from_millis(500)); // let the WM frame it

        *PREVIOUS.lock().unwrap() = Some(win);
        let atoms = Atoms::new(&conn).unwrap();
        let ext = match cardinals(&conn, win, atoms.frame_extents, AtomEnum::CARDINAL, 4)[..] {
            [left, right, top, bottom] => Extents {
                left,
                right,
                top,
                bottom,
            },
            _ => Extents::default(),
        };
        let before = outer_rect(&conn, screen.root, win, &ext).unwrap();
        let monitor = pick_monitor(&monitors(&conn, screen.root, &screen), &before).unwrap();

        // Alternate halves: every single request must land (the connection
        // used to drop pending requests).
        let area = usable_area(&monitor, &workareas(&conn, screen.root, &atoms));
        for i in 0..10 {
            let (action, x) = if i % 2 == 0 {
                (Action::RightHalf, area.x + (area.w / 2) as i32)
            } else {
                (Action::LeftHalf, area.x)
            };
            apply(action).unwrap();
            let mut landed = false;
            for _ in 0..40 {
                std::thread::sleep(Duration::from_millis(25));
                if outer_rect(&conn, screen.root, win, &ext).is_ok_and(|r| r.x == x) {
                    landed = true;
                    break;
                }
            }
            assert!(landed, "attempt {i}: {action:?} didn't land");
        }
        apply(Action::LeftHalf).unwrap();
        std::thread::sleep(Duration::from_millis(500));
        let after = outer_rect(&conn, screen.root, win, &ext).unwrap();
        conn.destroy_window(win).unwrap();
        conn.flush().unwrap();
        let _ = &ext;

        eprintln!("monitor {monitor:?} before {before:?} after {after:?} ext {ext:?}");
        assert_eq!(
            (after.x, after.y),
            (area.x, area.y),
            "snapped to the usable area's corner"
        );
        assert_eq!(after.h, area.h);
        let half = monitor.w / 2;
        assert!(
            after.w.abs_diff(half) <= 40,
            "about half the monitor wide: {after:?}"
        );
    }
}
