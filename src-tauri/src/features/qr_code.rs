//! QR Codes from any text: shown on screen, copied as an image or saved as PNG.

use std::borrow::Cow;
use std::fs::File;
use std::io::BufWriter;
use std::path::Path;

use arboard::{Clipboard, ImageData};
use qrcodegen::{QrCode, QrCodeEcc};
use tauri::{AppHandle, Manager};

/// Light margin, in modules. Readers need 4 to find the code.
const QUIET_ZONE: i32 = 4;
const PIXELS_PER_MODULE: usize = 12;

fn encode(text: &str) -> Result<QrCode, String> {
    if text.is_empty() {
        return Err("Digite um texto ou link.".into());
    }
    QrCode::encode_text(text, QrCodeEcc::Medium).map_err(|_| "Texto longo demais para um QR Code.".into())
}

/// One string per row, "1" for dark modules, margin included.
fn rows(code: &QrCode) -> Vec<String> {
    let range = -QUIET_ZONE..code.size() + QUIET_ZONE;
    range
        .clone()
        .map(|y| {
            range
                .clone()
                .map(|x| if code.get_module(x, y) { '1' } else { '0' })
                .collect()
        })
        .collect()
}

/// Side in pixels and one grayscale byte per pixel.
fn pixels(rows: &[String]) -> (usize, Vec<u8>) {
    let side = rows.len() * PIXELS_PER_MODULE;
    let mut out = Vec::with_capacity(side * side);
    for row in rows {
        let line: Vec<u8> = row
            .bytes()
            .flat_map(|b| [if b == b'1' { 0 } else { 255 }; PIXELS_PER_MODULE])
            .collect();
        for _ in 0..PIXELS_PER_MODULE {
            out.extend_from_slice(&line);
        }
    }
    (side, out)
}

fn write_png(path: &Path, text: &str) -> Result<(), String> {
    let (side, data) = pixels(&rows(&encode(text)?));
    let file = File::create_new(path).map_err(|e| e.to_string())?;
    let mut encoder = png::Encoder::new(BufWriter::new(file), side as u32, side as u32);
    encoder.set_color(png::ColorType::Grayscale);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
    writer.write_image_data(&data).map_err(|e| e.to_string())?;
    writer.finish().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn generate_qr(text: String) -> Result<Vec<String>, String> {
    encode(&text).map(|code| rows(&code))
}

#[tauri::command]
pub async fn copy_qr(text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (side, gray) = pixels(&rows(&encode(&text)?));
        let rgba: Vec<u8> = gray.into_iter().flat_map(|g| [g, g, g, 255]).collect();
        Clipboard::new()
            .and_then(|mut cb| {
                cb.set_image(ImageData {
                    width: side,
                    height: side,
                    bytes: Cow::Owned(rgba),
                })
            })
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Saves to the downloads folder and returns the file's path.
#[tauri::command]
pub async fn save_qr(app: AppHandle, text: String) -> Result<String, String> {
    let dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().home_dir())
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let name = chrono::Local::now().format("qrcode-%Y%m%d-%H%M%S%3f.png");
        let path = dir.join(name.to_string());
        write_png(&path, &text)?;
        Ok(path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rows_are_square_with_a_quiet_zone() {
        let r = rows(&encode("https://corely.app").unwrap());
        assert!(r.iter().all(|row| row.len() == r.len()));
        assert!(r[..4].iter().all(|row| !row.contains('1')));
        // Finder pattern: 7 dark modules right after the margin.
        assert!(r[4].starts_with("000011111110"));
    }

    #[test]
    fn refuses_empty_and_huge_texts() {
        assert!(encode("").is_err());
        assert!(encode(&"a".repeat(3000)).is_err_and(|e| e.contains("longo")));
        assert!(encode("ação 🚀").is_ok());
    }

    #[test]
    fn writes_a_readable_png_without_overwriting() {
        let path = std::env::temp_dir().join(format!("corely-qr-{}.png", std::process::id()));
        let _ = std::fs::remove_file(&path);
        write_png(&path, "oi").unwrap();
        let file = std::io::BufReader::new(File::open(&path).unwrap());
        let info = png::Decoder::new(file).read_info().unwrap();
        // Version 1 (21 modules) plus the margin on both sides.
        assert_eq!(info.info().width as usize, (21 + 8) * PIXELS_PER_MODULE);
        assert!(write_png(&path, "outro").is_err());
        let _ = std::fs::remove_file(&path);
    }
}
