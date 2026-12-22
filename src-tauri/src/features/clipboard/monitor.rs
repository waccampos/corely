//! Watches the system clipboard and records what is copied.

use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;

use arboard::Clipboard;
use tauri::{AppHandle, Emitter};

use super::{history, secret};

const POLL_INTERVAL: Duration = Duration::from_millis(500);

// Paused while Corely window is focused — avoids capturing WebKitGTK text selections
static PAUSED: AtomicBool = AtomicBool::new(false);

pub fn set_paused(paused: bool) {
    PAUSED.store(paused, Ordering::Relaxed);
}

pub fn start(app: AppHandle) {
    thread::spawn(move || {
        let Ok(mut cb) = Clipboard::new() else {
            return;
        };
        let mut last = String::new();
        loop {
            thread::sleep(POLL_INTERVAL);
            if PAUSED.load(Ordering::Relaxed) {
                continue;
            }
            let Ok(text) = cb.get_text() else {
                continue;
            };
            let text = text.trim();
            if text.is_empty() || text == last {
                continue;
            }
            last = text.to_string();
            if !secret::is_secret(text) && history::record(text) {
                let _ = app.emit("clipboard-updated", ());
            }
        }
    });
}
