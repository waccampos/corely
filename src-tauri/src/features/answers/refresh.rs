//! Keeps exchange rates current in the background.

use tauri::Manager;

use super::currency::{CurrencyState, BACKGROUND_REFRESH};

/// Loads cached exchange rates from disk, then refreshes them right away and
/// every hour so currency answers stay current even before anyone asks.
pub fn start(app: &tauri::AppHandle) {
    if let Ok(dir) = app.path().app_data_dir() {
        app.state::<CurrencyState>().init(dir.join("exchange-rates.json"));
    }
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = handle.state::<CurrencyState>();
        loop {
            state.ensure_fresh().await;
            tokio::time::sleep(BACKGROUND_REFRESH).await;
        }
    });
}
