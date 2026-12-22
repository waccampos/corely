use std::time::Duration;
use tauri::{App, AppHandle, Manager, Result, Runtime, WebviewUrl, WebviewWindowBuilder};

pub fn init(app: &App) -> Result<()> {
    WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
        .title("Transparent Titlebar Window")
        .transparent(true)
        .decorations(false)
        .always_on_top(true)
        .resizable(false)
        .closable(false)
        .skip_taskbar(true)
        .visible(false)
        .build()
        .expect("failed to build window");

    Ok(())
}

/// Shortcut behaviour: hide when the launcher is open and focused,
/// otherwise show it.
pub fn toggle<R: Runtime>(handle: &AppHandle<R>) {
    let open = handle
        .get_webview_window("main")
        .is_some_and(|w| w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false));
    if open {
        if let Some(w) = handle.get_webview_window("main") {
            let _ = w.hide();
        }
    } else {
        show(handle);
    }
}

/// Top-left that centers a `size` window on `monitor`.
pub fn centered_position(monitor: &crate::core::wm::geometry::Rect, w: u32, h: u32) -> (i32, i32) {
    (
        monitor.x + (monitor.w.saturating_sub(w) / 2) as i32,
        monitor.y + (monitor.h.saturating_sub(h) / 2) as i32,
    )
}

pub fn show<R: Runtime>(handle: &AppHandle<R>) {
    // Before we take focus: the window-manager actions act on this one.
    crate::core::wm::remember_active_window();
    // Center on the monitor of the window the user was working in.
    let monitor = crate::core::wm::launcher_monitor();
    let inner = handle.clone();
    let result = handle.run_on_main_thread(move || {
        let Some(win) = inner.get_webview_window("main") else {
            eprintln!("[window] get_webview_window('main') returned None");
            return;
        };
        if let (Some(mon), Ok(size)) = (monitor, win.outer_size()) {
            let (x, y) = centered_position(&mon, size.width, size.height);
            let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
        }
        if let Err(e) = win.show() {
            eprintln!("[window] show() failed: {e}");
        }
        if let Err(e) = win.set_focus() {
            eprintln!("[window] set_focus() failed: {e}");
        }
    });

    if let Err(e) = result {
        eprintln!("[window] run_on_main_thread() failed: {e}");
    }

    // On X11, WMs apply focus-stealing prevention to _NET_ACTIVE_WINDOW with
    // source=1 (application). We retry after 80 ms — giving the WM time to map
    // the window — using source=2 (pager), which most WMs honour unconditionally.
    // On Wayland, connect() returns Err and the function is a no-op.
    // The request can still be lost (quick reopen, busy WM), so retry while
    // the launcher is visible but not focused.
    #[cfg(target_os = "linux")]
    {
        let handle2 = handle.clone();
        std::thread::spawn(move || {
            for delay in [80u64, 150, 250, 400] {
                std::thread::sleep(Duration::from_millis(delay));
                let (visible, focused) = handle2
                    .get_webview_window("main")
                    .map(|w| (w.is_visible().unwrap_or(false), w.is_focused().unwrap_or(false)))
                    .unwrap_or((false, false));
                if !visible || focused {
                    break;
                }
                force_focus_x11();
                if let Some(w) = handle2.get_webview_window("main") {
                    let _ = w.set_focus();
                }
            }
        });
    }
}

#[cfg(target_os = "linux")]
fn force_focus_x11() {
    let _ = focus_x11_inner();
}

#[cfg(target_os = "linux")]
fn focus_x11_inner() -> Option<()> {
    use x11rb::connection::Connection;
    use x11rb::protocol::xproto::*;
    use x11rb::rust_connection::RustConnection;

    let our_pid = std::process::id() as u32;
    let (conn, screen_num) = RustConnection::connect(None).ok()?;
    let root = conn.setup().roots[screen_num].root;

    let net_wm_pid = conn
        .intern_atom(false, b"_NET_WM_PID")
        .ok()?
        .reply()
        .ok()?
        .atom;
    let net_active_window = conn
        .intern_atom(false, b"_NET_ACTIVE_WINDOW")
        .ok()?
        .reply()
        .ok()?
        .atom;
    let net_client_list = conn
        .intern_atom(false, b"_NET_CLIENT_LIST")
        .ok()?
        .reply()
        .ok()?
        .atom;

    let clients = conn
        .get_property(false, root, net_client_list, AtomEnum::WINDOW, 0, 4096)
        .ok()?
        .reply()
        .ok()?;

    for xid in clients.value32()? {
        let Ok(cookie) = conn.get_property(false, xid, net_wm_pid, AtomEnum::CARDINAL, 0, 1) else {
            continue;
        };
        let Ok(prop) = cookie.reply() else { continue };
        let Some(pid) = prop.value32().and_then(|mut it| it.next()) else {
            continue;
        };

        if pid != our_pid {
            continue;
        }

        let event = ClientMessageEvent {
            response_type: CLIENT_MESSAGE_EVENT,
            format: 32,
            sequence: 0,
            window: xid,
            type_: net_active_window,
            data: ClientMessageData::from([2u32, 0, 0, 0, 0]),
        };
        let _ = conn.send_event(
            false,
            root,
            EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY,
            event,
        );
        let _ = conn.flush();
        // Wait for the server to process it before dropping the connection.
        let _ = conn.get_input_focus().ok()?.reply();
        return Some(());
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::wm::geometry::Rect;

    #[test]
    fn centers_on_the_given_monitor() {
        let right = Rect::new(1920, 0, 1920, 1080);
        assert_eq!(centered_position(&right, 920, 580), (1920 + 500, 250));
        // Window bigger than the monitor: pinned to its corner.
        assert_eq!(centered_position(&Rect::new(0, 0, 800, 600), 920, 580), (0, 10));
    }
}
