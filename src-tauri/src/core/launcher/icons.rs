//! Finds desktop icons on disk and inlines them for the webview.

use base64::Engine;
use gio::prelude::*;
use std::fs;
use std::path::Path;

/// The icon as a data URL the webview can show.
pub fn to_data_url(icon: &gio::Icon) -> Option<String> {
    if let Ok(themed) = icon.clone().downcast::<gio::ThemedIcon>() {
        return themed
            .names()
            .iter()
            .find_map(|n| find_file(n.as_str()))
            .and_then(|path| encode(&path));
    }
    if let Ok(file_icon) = icon.clone().downcast::<gio::FileIcon>() {
        let path = file_icon.file().path()?;
        return encode(&path.to_string_lossy());
    }
    None
}

fn find_file(icon: &str) -> Option<String> {
    if icon.starts_with('/') {
        return Path::new(icon).exists().then(|| icon.to_string());
    }

    let image_exts = ["png", "svg", "xpm", "jpg"];
    let last_ext = Path::new(icon).extension().and_then(|e| e.to_str()).unwrap_or("");
    let stem: &str = if image_exts.contains(&last_ext) {
        Path::new(icon)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(icon)
    } else {
        icon
    };

    let home = std::env::var("HOME").unwrap_or_default();
    let icon_bases: Vec<String> = vec![
        format!("{home}/.local/share/icons"),
        "/usr/share/icons".into(),
        format!("{home}/.local/share/flatpak/exports/share/icons"),
        "/var/lib/flatpak/exports/share/icons".into(),
    ];

    let themes = ["hicolor", "Adwaita", "gnome", "breeze", "Papirus"];
    let sizes = [
        "scalable", "512x512", "256x256", "128x128", "64x64", "48x48", "32x32",
    ];
    let subdirs = ["apps", "categories", "devices", "legacy"];
    let exts = ["svg", "png", "xpm"];

    for base in &icon_bases {
        if base.is_empty() {
            continue;
        }
        for theme in &themes {
            for size in &sizes {
                for subdir in &subdirs {
                    for ext in &exts {
                        let p = format!("{base}/{theme}/{size}/{subdir}/{stem}.{ext}");
                        if Path::new(&p).exists() {
                            return Some(p);
                        }
                    }
                }
            }
        }
    }

    for ext in &exts {
        let p = format!("/usr/share/pixmaps/{stem}.{ext}");
        if Path::new(&p).exists() {
            return Some(p);
        }
    }
    let p = format!("/usr/share/pixmaps/{icon}");
    if Path::new(&p).exists() {
        return Some(p);
    }

    None
}

fn encode(path: &str) -> Option<String> {
    let bytes = fs::read(path).ok()?;
    let mime = if path.ends_with(".svg") {
        "image/svg+xml"
    } else if path.ends_with(".png") {
        "image/png"
    } else {
        "image/x-xpixmap"
    };
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Some(format!("data:{mime};base64,{b64}"))
}
