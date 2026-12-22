//! Tauri commands of timers and reminders.

use chrono::Utc;
use tauri::AppHandle;

use super::store;
use super::timer::Timer;

#[tauri::command]
pub fn list_timers() -> Vec<Timer> {
    store::all()
}

#[tauri::command]
pub async fn create_timer(
    app: AppHandle,
    label: String,
    due_at: i64,
    duration_ms: Option<i64>,
) -> Result<Timer, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let now = Utc::now().timestamp_millis();
        store::update(&app, |list| Timer::add(list, &label, due_at, duration_ms, now))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn cancel_timer(app: AppHandle, id: i64) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        store::update(&app, |list| {
            list.retain(|t| t.id != id);
            Ok(())
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
