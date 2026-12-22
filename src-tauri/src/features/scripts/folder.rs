//! The scripts folder: where it is and what counts as a script in it.

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::{fs, thread};

use super::metadata::{parse_metadata, read_head, ScriptInfo};

pub fn scripts_dir() -> Result<PathBuf, String> {
    config_dir()
        .map(|d| d.join("corely").join("scripts"))
        .ok_or_else(|| "Não foi possível localizar a pasta de configuração.".into())
}

fn config_dir() -> Option<PathBuf> {
    std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
}

const EXAMPLE_NAME: &str = "exemplo-ola.sh";

const EXAMPLE: &str = r#"#!/usr/bin/env bash
# @corely.title Olá do Corely
# @corely.description Script de exemplo: mostra a data e o argumento recebido
# @corely.icon 👋
# @corely.mode output
# @corely.argument seu nome

echo "Olá, ${1:-mundo}!"
echo "Hoje é $(date '+%d/%m/%Y %H:%M')."
echo
echo "Edite ou apague este arquivo em: $(dirname "$0")"
"#;

/// Creates the folder (with an example script) the first time.
pub fn ensure_dir(dir: &Path) -> std::io::Result<()> {
    if dir.exists() {
        return Ok(());
    }
    fs::create_dir_all(dir)?;
    let example = dir.join(EXAMPLE_NAME);
    fs::write(&example, EXAMPLE)?;
    fs::set_permissions(&example, fs::Permissions::from_mode(0o755))
}

pub fn is_executable(meta: &fs::Metadata) -> bool {
    meta.is_file() && meta.permissions().mode() & 0o111 != 0
}

/// The script's real file, if it lives directly inside `dir` (a symlink
/// counts only when it resolves inside the folder).
pub fn resolve_inside(dir: &Path, path: &Path) -> Option<PathBuf> {
    let dir = dir.canonicalize().ok()?;
    let target = path.canonicalize().ok()?;
    (target.parent() == Some(dir.as_path())).then_some(target)
}

pub fn list_in(dir: &Path) -> Vec<ScriptInfo> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut scripts: Vec<ScriptInfo> = entries
        .filter_map(Result::ok)
        .filter(|e| !e.file_name().to_string_lossy().starts_with('.'))
        .filter(|e| {
            resolve_inside(dir, &e.path()).is_some_and(|t| fs::metadata(t).is_ok_and(|m| is_executable(&m)))
        })
        .map(|e| {
            let path = e.path();
            parse_metadata(
                &e.file_name().to_string_lossy(),
                &path.to_string_lossy(),
                &read_head(&path),
            )
        })
        .collect();
    scripts.sort_by_key(|s| s.title.to_lowercase());
    scripts
}

/// Opens the folder in the file manager.
pub fn open(dir: &Path) -> Result<(), String> {
    let mut child = Command::new("xdg-open")
        .arg(dir)
        .spawn()
        .map_err(|e| e.to_string())?;
    // Reap it so it doesn't linger as a zombie.
    thread::spawn(move || child.wait());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::metadata::Mode;
    use super::super::runner::{run_in, TIMEOUT};
    use super::super::test_support::{tmp_dir, write_script};
    use super::*;

    #[test]
    fn lists_only_visible_executables_sorted() {
        let d = tmp_dir("list");
        write_script(&d, "b.sh", "# @corely.title Beta\n", 0o755);
        write_script(&d, "a.sh", "# @corely.title alfa\n", 0o755);
        write_script(&d, "notes.txt", "# @corely.title Texto\n", 0o644);
        write_script(&d, ".hidden.sh", "", 0o755);
        fs::create_dir(d.join("subdir")).unwrap();
        let titles: Vec<String> = list_in(&d).into_iter().map(|s| s.title).collect();
        assert_eq!(titles, vec!["alfa", "Beta"]);
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn seeds_example_script_once() {
        let d = tmp_dir("seed").join("scripts");
        ensure_dir(&d).unwrap();
        let listed = list_in(&d);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].title, "Olá do Corely");
        assert_eq!(listed[0].mode, Mode::Output);
        let out = run_in(&d, &listed[0].path, Some("Ana"), TIMEOUT).unwrap();
        assert!(out.stdout.starts_with("Olá, Ana!"), "{out:?}");
    }
}
