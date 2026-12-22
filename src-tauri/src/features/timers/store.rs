//! Pending timers, in memory and on disk.

use std::sync::Mutex;

use tauri::{AppHandle, Emitter};
use tauri_plugin_store::StoreExt;

use super::timer::Timer;

const STORE_FILE: &str = "timers.json";
const STORE_KEY: &str = "timers";

static TIMERS: Mutex<Vec<Timer>> = Mutex::new(Vec::new());

/// Soonest first.
pub fn all() -> Vec<Timer> {
    TIMERS.lock().unwrap().clone()
}

pub fn load(app: &AppHandle) {
    let stored: Option<Vec<Timer>> = app
        .store(STORE_FILE)
        .ok()
        .and_then(|s| s.get(STORE_KEY))
        .and_then(|v| serde_json::from_value(v).ok());
    if let Some(list) = stored {
        *TIMERS.lock().unwrap() = list;
    }
}

/// Changes the list and saves it. If either fails nothing changes, so a
/// timer the user sees is always one that survives a restart.
pub fn update<T>(
    app: &AppHandle,
    change: impl FnOnce(&mut Vec<Timer>) -> Result<T, String>,
) -> Result<T, String> {
    let mut timers = TIMERS.lock().unwrap();
    let mut next = timers.clone();
    let result = change(&mut next)?;
    save(app, &next)?;
    *timers = next;
    drop(timers);
    let _ = app.emit("timers-updated", ());
    Ok(result)
}

fn save(app: &AppHandle, timers: &[Timer]) -> Result<(), String> {
    let store = app.store(STORE_FILE).map_err(|e| e.to_string())?;
    store.set(
        STORE_KEY,
        serde_json::to_value(timers).map_err(|e| e.to_string())?,
    );
    store.save().map_err(|e| e.to_string())
}
