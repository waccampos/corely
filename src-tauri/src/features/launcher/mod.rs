//! What the launcher lists and opens: apps, system commands and files.

mod apps;
pub mod commands;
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
