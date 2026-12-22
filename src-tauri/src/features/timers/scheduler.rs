//! Fires the timers that are due.

use std::thread;
use std::time::Duration;

use chrono::Utc;
use tauri::AppHandle;

use crate::platform::notification;

use super::store;

/// Checking the clock, instead of sleeping until the next timer, keeps them
/// right after the computer sleeps or the time is adjusted.
const TICK: Duration = Duration::from_secs(1);
const RETRY_DELAY: Duration = Duration::from_secs(10);

/// Loads the saved timers and watches them. Those that expired while Corely
/// was closed fire right away.
pub fn start(app: AppHandle) {
    store::load(&app);
    thread::spawn(move || loop {
        thread::sleep(TICK);
        if let Err(e) = fire_due(&app) {
            eprintln!("[timers] falha ao avisar: {e}");
            thread::sleep(RETRY_DELAY);
        }
    });
}

/// A timer leaves the list only after its notification was shown.
fn fire_due(app: &AppHandle) -> Result<(), String> {
    let now = Utc::now().timestamp_millis();
    for timer in store::all().into_iter().filter(|t| t.due_at <= now) {
        let (title, body) = timer.message(now);
        notification::alert(&title, &body)?;
        store::update(app, |list| {
            list.retain(|t| t.id != timer.id);
            Ok(())
        })?;
    }
    Ok(())
}
