//! Moves the window through EWMH client messages, so the window manager
//! stays in charge (animations, constraints, tiling).

use x11rb::connection::Connection;
use x11rb::protocol::xproto::*;
use x11rb::rust_connection::RustConnection;

use crate::platform::active_window;
use crate::platform::geometry::{pick_monitor, Rect};
use crate::platform::x11::{
    cardinals, connect, err, extents, intern, is_available, monitors, on_wayland, outer_rect, send, sync,
    SOURCE_PAGER,
};

use super::geometry::{client_request, grow, shrink, target, usable_area, Action};

const NET_WM_STATE_REMOVE: u32 = 0;

const NET_WM_STATE_ADD: u32 = 1;

struct Atoms {
    active: Atom,
    workarea: Atom,
    current_desktop: Atom,
    frame_extents: Atom,
    gtk_frame_extents: Atom,
    moveresize: Atom,
    state: Atom,
    max_vert: Atom,
    max_horz: Atom,
    fullscreen: Atom,
}

impl Atoms {
    fn new(conn: &RustConnection) -> Result<Self, String> {
        Ok(Self {
            active: intern(conn, b"_NET_ACTIVE_WINDOW")?,
            workarea: intern(conn, b"_NET_WORKAREA")?,
            current_desktop: intern(conn, b"_NET_CURRENT_DESKTOP")?,
            frame_extents: intern(conn, b"_NET_FRAME_EXTENTS")?,
            gtk_frame_extents: intern(conn, b"_GTK_FRAME_EXTENTS")?,
            moveresize: intern(conn, b"_NET_MOVERESIZE_WINDOW")?,
            state: intern(conn, b"_NET_WM_STATE")?,
            max_vert: intern(conn, b"_NET_WM_STATE_MAXIMIZED_VERT")?,
            max_horz: intern(conn, b"_NET_WM_STATE_MAXIMIZED_HORZ")?,
            fullscreen: intern(conn, b"_NET_WM_STATE_FULLSCREEN")?,
        })
    }
}

/// Why windows can't be arranged in this session, if they can't.
pub fn unsupported_reason() -> Option<&'static str> {
    if on_wayland() {
        Some("O gerenciamento de janelas só funciona em sessões X11; no Wayland o sistema não permite mover janelas de outros apps.")
    } else if !is_available() {
        Some("Nenhum servidor X11 encontrado.")
    } else {
        None
    }
}

/// The window to arrange: the one in focus before the launcher.
fn target_window() -> Result<u32, String> {
    active_window::previous()
        .ok_or_else(|| "Nenhuma janela para organizar: abra o launcher com outro app em foco.".into())
}

/// Fails (before the launcher hides) when there's nothing to arrange.
pub fn check_target() -> Result<(), String> {
    let win = target_window()?;
    let (conn, _) = connect()?;
    let exists = conn.get_geometry(win).map_err(err)?.reply().is_ok();
    if exists {
        Ok(())
    } else {
        Err("A janela anterior não existe mais.".into())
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
        v.as_chunks::<4>()
            .0
            .iter()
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

pub fn apply(action: Action) -> Result<(), String> {
    let win = target_window()?;
    let (conn, screen) = connect()?;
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platform::geometry::Extents;
    use std::time::Duration;

    /// Moves a throwaway window of its own on the real X server, so it's
    /// ignored by default: `cargo test --lib window_manager -- --ignored`.
    #[test]
    #[ignore]
    fn snaps_a_real_window() {
        if unsupported_reason().is_some() {
            return;
        }
        let (conn, screen) = connect().unwrap();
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

        active_window::set_previous(win);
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
