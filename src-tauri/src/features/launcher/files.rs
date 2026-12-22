//! File search in the home directory and opening results.

use gio::prelude::*;
use serde::Serialize;
use std::fs;
use std::path::Path;

use crate::shared::text::fold;

const MAX_RESULTS: usize = 15;
const MAX_DEPTH: usize = 4;
const MIN_QUERY_LEN: usize = 2;

const SKIP_DIRS: &[&str] = &[
    "node_modules",
    "target",
    ".git",
    ".cache",
    ".cargo",
    "vendor",
    "__pycache__",
    ".npm",
    ".rustup",
];

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub id: String,
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

fn walk_search(dir: &Path, query: &str, depth: usize, results: &mut Vec<FileEntry>) {
    if depth == 0 || results.len() >= MAX_RESULTS {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        if results.len() >= MAX_RESULTS {
            break;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let path = entry.path();
        let is_dir = path.is_dir();
        if is_dir && SKIP_DIRS.contains(&name.as_str()) {
            continue;
        }
        if fold(&name).contains(query) {
            let path_str = path.to_string_lossy().to_string();
            results.push(FileEntry {
                id: path_str.clone(),
                name,
                path: path_str,
                is_dir,
            });
        }
        if is_dir {
            walk_search(&path, query, depth - 1, results);
        }
    }
}

/// Files and folders under `$HOME` whose name contains `query`.
pub fn search(query: &str) -> Vec<FileEntry> {
    let q = fold(query.trim());
    if q.chars().count() < MIN_QUERY_LEN {
        return Vec::new();
    }
    let home = std::env::var("HOME").unwrap_or_default();
    let mut results = Vec::new();
    walk_search(Path::new(&home), &q, MAX_DEPTH, &mut results);
    results
}

/// Opens a file or folder with its default application. Never executes it,
/// even when it has the executable bit.
pub fn open(path: &str) -> Result<(), String> {
    let p = Path::new(path);
    if !p.exists() {
        return Err(format!("Arquivo não encontrado: {path}"));
    }
    let uri = gio::File::for_path(p).uri();
    gio::AppInfo::launch_default_for_uri(&uri, gio::AppLaunchContext::NONE).map_err(|e| {
        format!(
            "Não foi possível abrir {}: {e}",
            p.file_name().map(|n| n.to_string_lossy()).unwrap_or_default()
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_search_ignores_accents() {
        let dir = std::env::temp_dir().join(format!("corely-fold-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("girafa relatório.txt"), "").unwrap();
        let mut out = Vec::new();
        walk_search(&dir, &fold("girafa relatorio"), 2, &mut out);
        assert_eq!(out.len(), 1);
        let mut out = Vec::new();
        walk_search(&dir, &fold("RELATÓRIO"), 2, &mut out);
        assert_eq!(out.len(), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn open_path_refuses_missing_files() {
        assert!(open("/nao/existe/arquivo.txt")
            .unwrap_err()
            .contains("não encontrado"));
    }
}
