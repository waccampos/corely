use super::geometry::Rect;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{App, AppHandle, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};

pub fn init(app: &App) -> tauri::Result<()> {
    WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
        .title("Corely")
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

/// When Corely was last hidden (by Esc, an action or losing focus).
static LAST_HIDE: Mutex<Option<Instant>> = Mutex::new(None);

/// Hides the launcher and remembers when, for `toggle`.
pub fn hide<R: Runtime>(handle: &AppHandle<R>) {
    *LAST_HIDE.lock().unwrap() = Some(Instant::now());
    let inner = handle.clone();
    let _ = handle.run_on_main_thread(move || {
        if let Some(w) = inner.get_webview_window("main") {
            let _ = w.hide();
        }
    });
}

/// Pressing the global shortcut grabs the keyboard, which takes focus from
/// Corely for an instant: with "Fechar ao perder foco" it hides itself just
/// before the shortcut arrives. A hide this recent means "it was open".
fn hidden_just_now() -> bool {
    LAST_HIDE
        .lock()
        .unwrap()
        .is_some_and(|t| t.elapsed() < Duration::from_millis(300))
}

/// Shortcut behaviour: close when the launcher is open, otherwise show it.
/// Only visibility counts: the shortcut itself makes it lose focus.
/// Returns whether it was opened.
pub fn toggle<R: Runtime>(handle: &AppHandle<R>) -> bool {
    let visible = handle
        .get_webview_window("main")
        .is_some_and(|w| w.is_visible().unwrap_or(false));
    if visible {
        hide(handle);
        return false;
    }
    if hidden_just_now() {
        return false;
    }
    show(handle);
    true
}

/// Top-left that centers a `size` window on `monitor`.
pub fn centered_position(monitor: &Rect, w: u32, h: u32) -> (i32, i32) {
    (
        monitor.x + (monitor.w.saturating_sub(w) / 2) as i32,
        monitor.y + (monitor.h.saturating_sub(h) / 2) as i32,
    )
}

pub fn show<R: Runtime>(handle: &AppHandle<R>) {
    // Before we take focus: the window-manager actions act on this one, and
    // the launcher opens on its monitor.
    #[cfg(target_os = "linux")]
    let monitor = {
        super::active_window::remember();
        super::active_window::launcher_monitor()
    };
    #[cfg(not(target_os = "linux"))]
    let monitor: Option<Rect> = None;
    let inner = handle.clone();
    let result = handle.run_on_main_thread(move || {
        let Some(win) = inner.get_webview_window("main") else {
            eprintln!("[window] get_webview_window('main') returned None");
            return;
        };
        // Before the first show the window has no real size yet (it reads
        // as ~0x0, which put the first launcher off-center): center with the
        // best guess, then again once it is mapped and sized.
        if let Some(mon) = monitor {
            let (w, h) = window_size(&win);
            let (x, y) = centered_position(&mon, w, h);
            let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
        }
        if let Err(e) = win.show() {
            eprintln!("[window] show() failed: {e}");
        }
        if let Some(mon) = monitor {
            recenter(&win, &mon);
        }
        if let Err(e) = win.set_focus() {
            eprintln!("[window] set_focus() failed: {e}");
        }
    });

    if let Err(e) = result {
        eprintln!("[window] run_on_main_thread() failed: {e}");
    }

    // Size may only settle after the WM maps the window: check once more.
    if let Some(mon) = monitor {
        let late = handle.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(60));
            let inner = late.clone();
            let _ = late.run_on_main_thread(move || {
                if let Some(w) = inner.get_webview_window("main") {
                    recenter(&w, &mon);
                }
            });
        });
    }

    refocus(handle);
}

/// Last real outer size seen (the window size never changes at runtime).
static LAST_SIZE: Mutex<Option<(u32, u32)>> = Mutex::new(None);

/// Outer size to center with: the real one once known, else the default
/// 800x600 logical size of a Tauri window.
fn window_size<R: Runtime>(win: &tauri::WebviewWindow<R>) -> (u32, u32) {
    match win.outer_size() {
        Ok(s) if s.width >= 100 && s.height >= 100 => {
            *LAST_SIZE.lock().unwrap() = Some((s.width, s.height));
            (s.width, s.height)
        }
        _ => LAST_SIZE.lock().unwrap().unwrap_or_else(|| {
            let scale = win.scale_factor().unwrap_or(1.0);
            ((800.0 * scale) as u32, (600.0 * scale) as u32)
        }),
    }
}

/// Moves the window to the exact center when its real size is known and it
/// isn't there yet.
fn recenter<R: Runtime>(win: &tauri::WebviewWindow<R>, mon: &Rect) {
    let Ok(s) = win.outer_size() else { return };
    if s.width < 100 || s.height < 100 {
        return;
    }
    *LAST_SIZE.lock().unwrap() = Some((s.width, s.height));
    let (x, y) = centered_position(mon, s.width, s.height);
    if win.outer_position().ok().map(|p| (p.x, p.y)) != Some((x, y)) {
        let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
    }
}

/// Gives the keyboard to the (visible) launcher, retrying while the WM
/// hasn't handed it over. Used after showing it and after a screen color pick.
pub fn refocus<R: Runtime>(handle: &AppHandle<R>) {
    {
        let inner = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            if let Some(w) = inner.get_webview_window("main") {
                let _ = w.set_focus();
            }
        });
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
                let _ = force_focus_x11();
                if let Some(w) = handle2.get_webview_window("main") {
                    let _ = w.set_focus();
                }
            }
        });
    }
}

/// Asks the window manager to activate our window. Errors are ignored: on
/// Wayland (no X11 connection) there is nothing to do.
#[cfg(target_os = "linux")]
fn force_focus_x11() -> Result<(), String> {
    use crate::platform::x11::{cardinals, connect, intern, send, sync, SOURCE_PAGER};
    use x11rb::protocol::xproto::AtomEnum;

    let (conn, screen) = connect()?;
    let root = screen.root;
    let pid_atom = intern(&conn, b"_NET_WM_PID")?;
    let active_atom = intern(&conn, b"_NET_ACTIVE_WINDOW")?;
    let clients_atom = intern(&conn, b"_NET_CLIENT_LIST")?;

    let our_pid = std::process::id();
    let ours = cardinals(&conn, root, clients_atom, AtomEnum::WINDOW, 4096)
        .into_iter()
        .find(|&win| cardinals(&conn, win, pid_atom, AtomEnum::CARDINAL, 1).first() == Some(&our_pid));
    if let Some(win) = ours {
        send(&conn, root, win, active_atom, [SOURCE_PAGER, 0, 0, 0, 0])?;
        sync(&conn)?;
    }
    Ok(())
}

#[tauri::command]
pub fn hide_window(app: AppHandle) {
    hide(&app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn centers_on_the_given_monitor() {
        let right = Rect::new(1920, 0, 1920, 1080);
        assert_eq!(centered_position(&right, 920, 580), (1920 + 500, 250));
        // Window bigger than the monitor: pinned to its corner.
        assert_eq!(centered_position(&Rect::new(0, 0, 800, 600), 920, 580), (0, 10));
    }
}
