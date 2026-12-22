mod features;
mod platform;
mod shared;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_store::Builder::new().build())
        .manage(features::answers::currency::CurrencyState::default())
        .invoke_handler(tauri::generate_handler![
            features::launcher::commands::get_items,
            features::launcher::commands::launch_app,
            features::launcher::commands::search_files,
            features::launcher::commands::open_path,
            platform::window::hide_window,
            features::answers::get_answer,
            features::processes::find_processes,
            features::processes::top_processes,
            features::processes::kill_process,
            features::scripts::list_scripts,
            features::scripts::run_script,
            features::scripts::open_scripts_folder,
            features::window_manager::commands::window_action,
            features::shortcuts::get_shortcuts,
            features::shortcuts::save_shortcut,
            features::shortcuts::reset_shortcuts,
            features::shortcuts::suspend_shortcuts,
            features::shortcuts::resume_shortcuts,
            features::clipboard::get_clipboard_history,
            features::clipboard::delete_clipboard_item,
            features::clipboard::clear_clipboard_history,
            features::clipboard::write_clipboard,
            features::clipboard::read_clipboard,
            features::clipboard::write_secret_clipboard,
            features::clipboard::restore_clipboard_item,
            features::clipboard::paste_text,
            features::color_picker::pick_screen_color,
        ])
        .setup(|app| {
            platform::tray::init(app)?;
            platform::window::init(app)?;
            features::shortcuts::init(app)?;
            features::clipboard::start_monitor(app.handle().clone());
            start_currency_refresh(app.handle());
            if let Some(window) = app.get_webview_window("main") {
                window.on_window_event(|event| {
                    if let tauri::WindowEvent::Focused(focused) = event {
                        features::clipboard::set_paused(*focused);
                    }
                });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

/// Loads cached exchange rates from disk, then refreshes them right away and
/// every hour so currency answers stay current even before anyone asks.
fn start_currency_refresh(app: &tauri::AppHandle) {
    use features::answers::currency::{CurrencyState, BACKGROUND_REFRESH};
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
