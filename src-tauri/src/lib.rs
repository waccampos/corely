mod core;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_store::Builder::new().build())
        .manage(core::calculator::currency::CurrencyState::default())
        .invoke_handler(tauri::generate_handler![
            core::orchestrator::get_items,
            core::orchestrator::launch_app,
            core::orchestrator::search_files,
            core::orchestrator::open_path,
            core::commands::hide_window,
            core::calculator::calculate,
            core::processes::find_processes,
            core::processes::top_processes,
            core::processes::kill_process,
            core::scripts::list_scripts,
            core::scripts::run_script,
            core::scripts::open_scripts_folder,
            core::wm::window_action,
            core::shortcuts::get_shortcuts,
            core::shortcuts::save_shortcut,
            core::shortcuts::reset_shortcuts,
            core::shortcuts::suspend_shortcuts,
            core::shortcuts::resume_shortcuts,
            core::clipboard::get_clipboard_history,
            core::clipboard::delete_clipboard_item,
            core::clipboard::clear_clipboard_history,
            core::clipboard::write_clipboard,
            core::clipboard::read_clipboard,
            core::clipboard::write_secret_clipboard,
            core::clipboard::restore_clipboard_item,
            core::clipboard::paste_text,
            core::colorpick::pick_screen_color,
        ])
        .setup(|app| {
            core::tray::init(app)?;
            core::window::init(app)?;
            core::shortcuts::init(app)?;
            core::clipboard::start_monitor(app.handle().clone());
            start_currency_refresh(app.handle());
            if let Some(window) = app.get_webview_window("main") {
                window.on_window_event(|event| {
                    if let tauri::WindowEvent::Focused(focused) = event {
                        core::clipboard::set_paused(*focused);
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
    use core::calculator::currency::{CurrencyState, BACKGROUND_REFRESH};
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
