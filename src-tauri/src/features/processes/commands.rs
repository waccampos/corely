//! Tauri commands of the processes screen.

use super::kill::terminate;
use super::scan::ProcessInfo;
use super::search::{all_processes, find, top_by_memory, FindResult, Mode};

/// Scanning /proc can take a while on a busy desktop: keep it off the main thread.
#[tauri::command]
pub async fn find_processes(query: String, ports_only: bool) -> Result<FindResult, String> {
    let mode = if ports_only { Mode::Port } else { Mode::Any };
    tauri::async_runtime::spawn_blocking(move || find(&query, mode))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn top_processes(limit: usize) -> Result<Vec<ProcessInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        top_by_memory(all_processes(), limit.min(200), std::process::id())
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn kill_process(pid: u32, force: bool) -> Result<(), String> {
    terminate(pid, force)
}
