//! Tauri commands of the Docker screen. All wait for the `docker` command,
//! and stopping can take 10 s, so none runs on the main thread.

use super::container::{self, Action, Container};
use super::logs;

#[tauri::command]
pub async fn list_containers() -> Result<Vec<Container>, String> {
    tauri::async_runtime::spawn_blocking(container::list)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn container_action(id: String, action: Action) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || container::apply(&id, action))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn container_logs(id: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || logs::read(&id))
        .await
        .map_err(|e| e.to_string())?
}
