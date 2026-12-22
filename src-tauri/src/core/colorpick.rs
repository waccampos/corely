//! "Capturar da tela": hides the launcher, shows a crosshair and returns
//! the color of the pixel the user clicks (any key cancels). X11 only.

use tauri::{AppHandle, Manager};

/// `[b, g, r, x]` (little-endian ZPixmap, depth 24/32) → "#rrggbb".
pub fn pixel_to_hex(data: &[u8], msb_first: bool) -> Option<String> {
    let px = data.get(..4)?;
    let (r, g, b) = if msb_first {
        (px[1], px[2], px[3])
    } else {
        (px[2], px[1], px[0])
    };
    Some(format!("#{r:02x}{g:02x}{b:02x}"))
}

#[cfg(target_os = "linux")]
fn pick_x11() -> Result<Option<String>, String> {
    use std::time::{Duration, Instant};
    use x11rb::connection::Connection;
    use x11rb::protocol::xproto::*;
    use x11rb::protocol::Event;
    use x11rb::rust_connection::RustConnection;

    let err = |e: &dyn std::fmt::Display| format!("Erro do X11: {e}");
    let (conn, screen_num) = RustConnection::connect(None).map_err(|e| err(&e))?;
    let screen = conn.setup().roots[screen_num].clone();
    let root = screen.root;

    // Crosshair from the standard cursor font (glyph 34).
    let font = conn.generate_id().map_err(|e| err(&e))?;
    conn.open_font(font, b"cursor").map_err(|e| err(&e))?;
    let cursor = conn.generate_id().map_err(|e| err(&e))?;
    conn.create_glyph_cursor(cursor, font, font, 34, 35, 0, 0, 0, 0xffff, 0xffff, 0xffff)
        .map_err(|e| err(&e))?;

    // The launcher is still unmapping: retry the grab briefly.
    let mut grabbed = false;
    for _ in 0..20 {
        let reply = conn
            .grab_pointer(
                false,
                root,
                EventMask::BUTTON_PRESS,
                GrabMode::ASYNC,
                GrabMode::ASYNC,
                x11rb::NONE,
                cursor,
                x11rb::CURRENT_TIME,
            )
            .map_err(|e| err(&e))?
            .reply()
            .map_err(|e| err(&e))?;
        if reply.status == GrabStatus::SUCCESS {
            grabbed = true;
            break;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    if !grabbed {
        return Err("Não foi possível capturar o mouse para escolher a cor.".into());
    }
    let _ = conn.grab_keyboard(false, root, x11rb::CURRENT_TIME, GrabMode::ASYNC, GrabMode::ASYNC);
    conn.flush().map_err(|e| err(&e))?;

    let deadline = Instant::now() + Duration::from_secs(30);
    let mut point = None;
    while Instant::now() < deadline {
        match conn.poll_for_event().map_err(|e| err(&e))? {
            Some(Event::ButtonPress(e)) => {
                point = Some((e.root_x, e.root_y));
                break;
            }
            Some(Event::KeyPress(_)) => break,
            Some(_) => {}
            None => std::thread::sleep(Duration::from_millis(10)),
        }
    }
    let _ = conn.ungrab_pointer(x11rb::CURRENT_TIME);
    let _ = conn.ungrab_keyboard(x11rb::CURRENT_TIME);
    let _ = conn.free_cursor(cursor);
    let _ = conn.close_font(font);
    conn.flush().map_err(|e| err(&e))?;

    let Some((x, y)) = point else { return Ok(None) };
    let img = conn
        .get_image(ImageFormat::Z_PIXMAP, root, x, y, 1, 1, !0)
        .map_err(|e| err(&e))?
        .reply()
        .map_err(|e| err(&e))?;
    let msb = conn.setup().image_byte_order == ImageOrder::MSB_FIRST;
    pixel_to_hex(&img.data, msb)
        .map(Some)
        .ok_or_else(|| "Formato de imagem não suportado.".into())
}

/// Picks a color from the screen. `None` when the user cancelled.
#[tauri::command]
pub async fn pick_screen_color(app: AppHandle) -> Result<Option<String>, String> {
    #[cfg(target_os = "linux")]
    {
        if std::env::var("XDG_SESSION_TYPE").is_ok_and(|t| t.eq_ignore_ascii_case("wayland")) {
            return Err("A captura de cor da tela só funciona em sessões X11.".into());
        }
        let hide = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(w) = hide.get_webview_window("main") {
                let _ = w.hide();
            }
        });
        let result = tauri::async_runtime::spawn_blocking(pick_x11)
            .await
            .map_err(|e| e.to_string())?;
        let show = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(w) = show.get_webview_window("main") {
                let _ = w.show();
            }
        });
        // The pointer grab just ended: the WM may keep the keyboard on the
        // window behind. Insist, like the normal open does.
        crate::core::window::refocus(&app);
        result
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        Err("Captura de cor disponível apenas no Linux (X11).".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_pixels() {
        assert_eq!(
            pixel_to_hex(&[0x76, 0xe6, 0x00, 0xff], false).as_deref(),
            Some("#00e676")
        );
        assert_eq!(
            pixel_to_hex(&[0x00, 0x00, 0xe6, 0x76], true).as_deref(),
            Some("#00e676")
        );
        assert_eq!(pixel_to_hex(&[1, 2], false), None);
    }
}
