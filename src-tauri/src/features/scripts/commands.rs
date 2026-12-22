//! Tauri commands of the user scripts.

use super::folder;
use super::folder::{ensure_dir, list_in, scripts_dir};
use super::metadata::ScriptInfo;
use super::runner::{run_in, ScriptOutput, TIMEOUT};

#[tauri::command]
pub async fn list_scripts() -> Result<Vec<ScriptInfo>, String> {
    let dir = scripts_dir()?;
    tauri::async_runtime::spawn_blocking(move || {
        ensure_dir(&dir).map_err(|e| e.to_string())?;
        Ok(list_in(&dir))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn run_script(path: String, argument: Option<String>) -> Result<ScriptOutput, String> {
    let dir = scripts_dir()?;
    tauri::async_runtime::spawn_blocking(move || run_in(&dir, &path, argument.as_deref(), TIMEOUT))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn open_scripts_folder() -> Result<String, String> {
    let dir = scripts_dir()?;
    ensure_dir(&dir).map_err(|e| e.to_string())?;
    folder::open(&dir)?;
    Ok(dir.to_string_lossy().into_owned())
}
