//! What the launcher lists and opens: apps, system commands and files.

mod apps;
mod files;
mod icons;
mod system;

use serde::Serialize;

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum LauncherItem {
    App(apps::App),
    System(system::SystemCommand),
    File(files::FileEntry),
}

/// Runs a command line detached (no shell, so no quoting or expansion).
fn spawn_exec(exec: &str) {
    let mut parts = exec.split_whitespace();
    if let Some(cmd) = parts.next() {
        let _ = std::process::Command::new(cmd).args(parts).spawn();
    }
}

/// Apps by name, then system commands. Off the main thread: it reads every
/// desktop entry and icon from disk.
#[tauri::command]
pub async fn get_items() -> Result<Vec<LauncherItem>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut apps = apps::list();
        apps.sort_by_key(|a| a.name.to_lowercase());
        let system = system::list().into_iter().map(LauncherItem::System);
        apps.into_iter().map(LauncherItem::App).chain(system).collect()
    })
    .await
    .map_err(|e| e.to_string())
}

/// Off the main thread: walking `$HOME` can take a while.
#[tauri::command]
pub async fn search_files(query: String) -> Result<Vec<LauncherItem>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        files::search(&query)
            .into_iter()
            .map(LauncherItem::File)
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn launch_app(id: String, exec: String) {
    if id.starts_with(system::ID_PREFIX) {
        spawn_exec(&exec);
    } else {
        apps::launch(&id, &exec);
    }
}

#[tauri::command]
pub fn open_path(path: String) -> Result<(), String> {
    files::open(&path)
}
