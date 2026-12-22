//! Installed desktop applications (freedesktop entries, through GIO).

use gio::prelude::*;
use serde::Serialize;
use std::collections::HashSet;
use std::path::Path;

use super::{icons, spawn_exec};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct App {
    pub id: String,
    pub name: String,
    pub exec: String,
    pub icon: Option<String>,
    pub description: Option<String>,
    /// Extra search terms: generic name, desktop-file keywords, executable.
    pub keywords: Vec<String>,
}

/// Installed applications, one per name.
pub fn list() -> Vec<App> {
    let mut seen: HashSet<String> = HashSet::new();

    gio::AppInfo::all()
        .into_iter()
        .filter(|info| info.should_show())
        .filter_map(|info| {
            let name = info.name().to_string();
            if !seen.insert(name.to_lowercase()) {
                return None;
            }

            let id = info
                .id()
                .map(|s| s.to_string())
                .unwrap_or_else(|| name.to_lowercase().replace(' ', "-"));

            let exec = info.executable().to_string_lossy().to_string();
            let icon = info.icon().as_ref().and_then(icons::to_data_url);
            let description = info
                .description()
                .map(|d| d.to_string())
                .filter(|d| !d.is_empty());

            let mut keywords: Vec<String> = Vec::new();
            if let Ok(desktop) = info.clone().downcast::<gio::DesktopAppInfo>() {
                if let Some(g) = desktop.generic_name() {
                    keywords.push(g.to_string());
                }
                keywords.extend(desktop.keywords().iter().map(|k| k.to_string()));
            }
            if let Some(bin) = Path::new(&exec).file_name().and_then(|b| b.to_str()) {
                keywords.push(bin.to_string());
            }

            Some(App {
                id,
                name,
                exec,
                icon,
                description,
                keywords,
            })
        })
        .collect()
}

/// Launches through the desktop entry, else runs `exec` directly.
pub fn launch(id: &str, exec: &str) {
    if let Some(desktop) = gio::DesktopAppInfo::new(id) {
        let _ = desktop.launch(&[], gio::AppLaunchContext::NONE);
        return;
    }
    spawn_exec(exec);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `get_items` runs on a worker thread; tests do too.
    #[test]
    fn lists_each_app_once_off_the_main_thread() {
        let names: Vec<String> = list().into_iter().map(|a| a.name.to_lowercase()).collect();
        let unique: HashSet<&String> = names.iter().collect();
        assert_eq!(unique.len(), names.len());
    }
}
