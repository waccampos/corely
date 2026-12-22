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
        .manage(features::answers::CurrencyState::default())
        .invoke_handler(tauri::generate_handler![
            features::launcher::commands::get_items,
            features::launcher::commands::launch_app,
            features::launcher::commands::search_files,
            features::launcher::commands::open_path,
            platform::window::hide_window,
            features::answers::commands::get_answer,
            features::processes::commands::find_processes,
            features::processes::commands::top_processes,
            features::processes::commands::kill_process,
            features::scripts::commands::list_scripts,
            features::scripts::commands::run_script,
            features::scripts::commands::open_scripts_folder,
            features::window_manager::commands::window_action,
            features::shortcuts::commands::get_shortcuts,
            features::shortcuts::commands::save_shortcut,
            features::shortcuts::commands::reset_shortcuts,
            features::shortcuts::commands::suspend_shortcuts,
            features::shortcuts::commands::resume_shortcuts,
            features::clipboard::commands::get_clipboard_history,
            features::clipboard::commands::delete_clipboard_item,
            features::clipboard::commands::clear_clipboard_history,
            features::clipboard::commands::write_clipboard,
            features::clipboard::commands::read_clipboard,
            features::clipboard::commands::write_secret_clipboard,
            features::clipboard::commands::restore_clipboard_item,
            features::clipboard::commands::paste_text,
            features::color_picker::pick_screen_color,
            features::docker::commands::list_containers,
            features::docker::commands::container_action,
            features::docker::commands::container_logs,
            features::qr_code::generate_qr,
            features::qr_code::copy_qr,
            features::qr_code::save_qr,
            features::timers::commands::list_timers,
            features::timers::commands::create_timer,
            features::timers::commands::cancel_timer,
        ])
        .setup(|app| {
            platform::tray::init(app)?;
            platform::window::init(app)?;
            features::shortcuts::init(app)?;
            features::clipboard::start_monitor(app.handle().clone());
            features::timers::start(app.handle().clone());
            features::answers::start_currency_refresh(app.handle());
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
