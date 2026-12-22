//! User scripts: executables in `~/.config/corely/scripts` that show up in
//! the launcher. Metadata lives in comments near the top of the file:
//!
//! ```sh
//! #!/bin/bash
//! # @corely.title Limpar Downloads
//! # @corely.description Apaga arquivos com mais de 30 dias
//! # @corely.icon 🧹
//! # @corely.mode output        (silent | output | copy)
//! # @corely.argument pasta      (optional: the launcher asks for one argument)
//! ```

use std::fs;
use std::io::Read;
use std::os::unix::fs::PermissionsExt;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;

const HEADER_LINES: usize = 30;
const TIMEOUT: Duration = Duration::from_secs(30);
const MAX_OUTPUT_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    /// Run and close the launcher.
    Silent,
    /// Show stdout/stderr in Corely.
    Output,
    /// Copy stdout to the clipboard and close.
    Copy,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptInfo {
    pub path: String,
    pub file_name: String,
    pub title: String,
    pub description: Option<String>,
    pub icon: Option<String>,
    pub mode: Mode,
    /// Placeholder for the single argument, when the script takes one.
    pub argument: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptOutput {
    pub stdout: String,
    pub stderr: String,
    pub code: Option<i32>,
    pub timed_out: bool,
}

pub fn scripts_dir() -> Option<PathBuf> {
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))?;
    Some(base.join("corely").join("scripts"))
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
fn ensure_dir(dir: &Path) -> std::io::Result<()> {
    if dir.exists() {
        return Ok(());
    }
    fs::create_dir_all(dir)?;
    let example = dir.join(EXAMPLE_NAME);
    fs::write(&example, EXAMPLE)?;
    fs::set_permissions(&example, fs::Permissions::from_mode(0o755))
}

/// Parses `@corely.*` metadata from the first lines of a script.
pub fn parse_metadata(file_name: &str, path: &str, head: &str) -> ScriptInfo {
    let mut info = ScriptInfo {
        path: path.to_string(),
        file_name: file_name.to_string(),
        title: title_from_file_name(file_name),
        description: None,
        icon: None,
        mode: Mode::Silent,
        argument: None,
    };
    for line in head.lines().take(HEADER_LINES) {
        // Only comment lines count: "# @corely.x", "// @corely.x", "-- @corely.x".
        let trimmed = line.trim_start();
        let body = ["#", "//", "--", ";"]
            .iter()
            .find_map(|c| trimmed.strip_prefix(c));
        let Some(rest) = body.map(str::trim_start).and_then(|b| b.strip_prefix("@corely.")) else {
            continue;
        };
        let (key, value) = rest.split_once(char::is_whitespace).unwrap_or((rest, ""));
        let value = value.trim();
        match key {
            "title" if !value.is_empty() => info.title = value.to_string(),
            "description" if !value.is_empty() => info.description = Some(value.to_string()),
            "icon" if !value.is_empty() => info.icon = Some(value.to_string()),
            "mode" => {
                info.mode = match value {
                    "output" => Mode::Output,
                    "copy" => Mode::Copy,
                    _ => Mode::Silent,
                }
            }
            "argument" => {
                info.argument = Some(if value.is_empty() {
                    "argumento".into()
                } else {
                    value.to_string()
                })
            }
            _ => {}
        }
    }
    info
}

/// "limpar-downloads.sh" → "Limpar downloads".
fn title_from_file_name(name: &str) -> String {
    let stem = name
        .rsplit_once('.')
        .map(|(s, _)| s)
        .filter(|s| !s.is_empty())
        .unwrap_or(name);
    let spaced = stem.replace(['-', '_'], " ");
    let mut c = spaced.chars();
    c.next()
        .map(|f| f.to_uppercase().chain(c).collect())
        .unwrap_or_default()
}

fn is_executable(meta: &fs::Metadata) -> bool {
    meta.is_file() && meta.permissions().mode() & 0o111 != 0
}

fn read_head(path: &Path) -> String {
    let mut buf = vec![0u8; 4096];
    let n = fs::File::open(path)
        .and_then(|mut f| f.read(&mut buf))
        .unwrap_or(0);
    String::from_utf8_lossy(&buf[..n]).into_owned()
}

/// The script's real file, if it lives directly inside `dir` (a symlink
/// counts only when it resolves inside the folder).
fn resolve_inside(dir: &Path, path: &Path) -> Option<PathBuf> {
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

fn truncate_output(mut bytes: Vec<u8>) -> String {
    let cut = bytes.len() > MAX_OUTPUT_BYTES;
    if cut {
        bytes.truncate(MAX_OUTPUT_BYTES);
        // Don't split a multi-byte character at the cut.
        let valid = match std::str::from_utf8(&bytes) {
            Ok(_) => bytes.len(),
            Err(e) if e.error_len().is_none() => e.valid_up_to(),
            Err(_) => bytes.len(),
        };
        bytes.truncate(valid);
    }
    let mut s = String::from_utf8_lossy(&bytes).into_owned();
    if cut {
        s.push_str("\n… (saída truncada)");
    }
    s
}

/// How long to keep reading after the script itself is gone: anything it
/// left running in the background may hold the pipes open forever.
const DRAIN_GRACE: Duration = Duration::from_millis(300);

/// Captured output of one pipe, filled by a reader thread.
#[derive(Default)]
struct Capture {
    bytes: Vec<u8>,
    done: bool,
}

/// Reads `pipe` to EOF on a thread, keeping only the first
/// `MAX_OUTPUT_BYTES + 1` bytes (the extra byte flags truncation) and
/// discarding the rest, so a chatty script can't exhaust memory nor block
/// on a full pipe.
fn capture(mut pipe: impl Read + Send + 'static) -> Arc<(Mutex<Capture>, Condvar)> {
    let shared = Arc::new((Mutex::new(Capture::default()), Condvar::new()));
    let inner = Arc::clone(&shared);
    std::thread::spawn(move || {
        let mut chunk = [0u8; 8192];
        loop {
            let n = match pipe.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(n) => n,
            };
            let mut c = inner.0.lock().unwrap();
            let room = (MAX_OUTPUT_BYTES + 1).saturating_sub(c.bytes.len());
            c.bytes.extend_from_slice(&chunk[..n.min(room)]);
        }
        inner.0.lock().unwrap().done = true;
        inner.1.notify_all();
    });
    shared
}

/// Waits until the reader hits EOF or `deadline`, then takes what it has.
/// A reader still blocked (pipe held by a background process) is left to
/// drain on its own.
fn collect(shared: &Arc<(Mutex<Capture>, Condvar)>, deadline: Instant) -> Vec<u8> {
    let (lock, cv) = &**shared;
    let mut c = lock.lock().unwrap();
    while !c.done {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            break;
        }
        c = cv.wait_timeout(c, left).unwrap().0;
    }
    std::mem::take(&mut c.bytes)
}

/// Only runs executables that live directly inside `dir` (no symlink or
/// `..` escapes), with a timeout.
pub fn run_in(
    dir: &Path,
    path: &str,
    argument: Option<&str>,
    timeout: Duration,
) -> Result<ScriptOutput, String> {
    let dir = dir
        .canonicalize()
        .map_err(|e| format!("Pasta de scripts indisponível: {e}"))?;
    let target = resolve_inside(&dir, Path::new(path))
        .ok_or_else(|| "Só é possível executar scripts da pasta de scripts do Corely.".to_string())?;
    let meta = fs::metadata(&target).map_err(|e| e.to_string())?;
    if !is_executable(&meta) {
        return Err("O arquivo não é executável (use chmod +x).".into());
    }

    let build = |program: &Path, script: Option<&Path>| {
        let mut cmd = Command::new(program);
        if let Some(s) = script {
            cmd.arg(s);
        }
        cmd.current_dir(&dir)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        // Own process group, so a timeout also kills whatever it spawned.
        cmd.process_group(0);
        if let Some(arg) = argument {
            cmd.arg(arg);
        }
        cmd
    };
    let spawn = || {
        let mut attempt = 0;
        loop {
            let result = match build(&target, None).spawn() {
                // No shebang: run it with sh, like a shell would.
                Err(e) if e.raw_os_error() == Some(libc::ENOEXEC) => {
                    build(Path::new("/bin/sh"), Some(&target)).spawn()
                }
                other => other,
            };
            match result {
                // "Text file busy": the file is still open for writing (an
                // editor saving it, or a fork racing with the write). Retry.
                Err(e) if e.raw_os_error() == Some(libc::ETXTBSY) && attempt < 10 => {
                    attempt += 1;
                    std::thread::sleep(Duration::from_millis(25));
                }
                other => break other,
            }
        }
    };
    let mut child = spawn().map_err(|e| format!("Falha ao iniciar: {e}"))?;

    let out = capture(child.stdout.take().unwrap());
    let err = capture(child.stderr.take().unwrap());

    let start = Instant::now();
    let mut timed_out = false;
    let status = loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            break Some(status);
        }
        if start.elapsed() >= timeout {
            if let Ok(pgid) = i32::try_from(child.id()) {
                // SAFETY: kill(2) has no memory-safety preconditions; a
                // negative pid targets the process group we created above.
                unsafe { libc::kill(-pgid, libc::SIGKILL) };
            }
            let _ = child.kill();
            let _ = child.wait();
            timed_out = true;
            break None;
        }
        std::thread::sleep(Duration::from_millis(20));
    };

    let deadline = Instant::now() + DRAIN_GRACE;
    Ok(ScriptOutput {
        stdout: truncate_output(collect(&out, deadline)),
        stderr: truncate_output(collect(&err, deadline)),
        code: status.and_then(|s| s.code()),
        timed_out,
    })
}

#[tauri::command]
pub async fn list_scripts() -> Result<Vec<ScriptInfo>, String> {
    let dir = scripts_dir().ok_or("Não foi possível localizar a pasta de configuração.")?;
    tauri::async_runtime::spawn_blocking(move || {
        ensure_dir(&dir).map_err(|e| e.to_string())?;
        Ok(list_in(&dir))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn run_script(path: String, argument: Option<String>) -> Result<ScriptOutput, String> {
    let dir = scripts_dir().ok_or("Não foi possível localizar a pasta de configuração.")?;
    tauri::async_runtime::spawn_blocking(move || run_in(&dir, &path, argument.as_deref(), TIMEOUT))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn open_scripts_folder() -> Result<String, String> {
    let dir = scripts_dir().ok_or("Não foi possível localizar a pasta de configuração.")?;
    ensure_dir(&dir).map_err(|e| e.to_string())?;
    let mut child = Command::new("xdg-open")
        .arg(&dir)
        .spawn()
        .map_err(|e| e.to_string())?;
    // Reap it so it doesn't linger as a zombie.
    std::thread::spawn(move || child.wait());
    Ok(dir.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("corely-scripts-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn write_script(dir: &Path, name: &str, body: &str, mode: u32) -> PathBuf {
        let p = dir.join(name);
        fs::write(&p, body).unwrap();
        fs::set_permissions(&p, fs::Permissions::from_mode(mode)).unwrap();
        p
    }

    #[test]
    fn parses_metadata_with_defaults() {
        let head = "#!/bin/bash\n# @corely.title Limpar\n# @corely.icon 🧹\n# @corely.mode copy\n# @corely.argument pasta\n// @corely.description Faz coisas\n";
        let s = parse_metadata("limpar.sh", "/x/limpar.sh", head);
        assert_eq!(s.title, "Limpar");
        assert_eq!(s.icon.as_deref(), Some("🧹"));
        assert_eq!(s.mode, Mode::Copy);
        assert_eq!(s.argument.as_deref(), Some("pasta"));
        assert_eq!(s.description.as_deref(), Some("Faz coisas"));

        let bare = parse_metadata("limpar-downloads_velhos.py", "/x", "print(1)");
        assert_eq!(bare.title, "Limpar downloads velhos");
        assert_eq!(bare.mode, Mode::Silent);
        assert_eq!(bare.argument, None);
        assert_eq!(parse_metadata(".sh", "/x", "").title, ".sh");
    }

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
    fn runs_with_argument_and_captures_output() {
        let d = tmp_dir("run");
        let p = write_script(
            &d,
            "eco.sh",
            "#!/bin/sh\necho \"oi $1\"\necho erro >&2\nexit 3\n",
            0o755,
        );
        let out = run_in(&d, &p.to_string_lossy(), Some("mundo; rm -rf /"), TIMEOUT).unwrap();
        assert_eq!(
            out.stdout, "oi mundo; rm -rf /\n",
            "argument is passed verbatim, not through a shell"
        );
        assert_eq!(out.stderr, "erro\n");
        assert_eq!(out.code, Some(3));
        assert!(!out.timed_out);
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn kills_scripts_that_time_out() {
        let d = tmp_dir("timeout");
        let p = write_script(&d, "slow.sh", "#!/bin/sh\necho start\nsleep 30\n", 0o755);
        let start = Instant::now();
        let out = run_in(&d, &p.to_string_lossy(), None, Duration::from_millis(300)).unwrap();
        assert!(out.timed_out);
        assert!(start.elapsed() < Duration::from_secs(5));
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn refuses_files_outside_the_folder_or_not_executable() {
        let d = tmp_dir("refuse");
        let other = tmp_dir("refuse-other");
        let outside = write_script(&other, "x.sh", "#!/bin/sh\necho hi\n", 0o755);
        assert!(run_in(&d, &outside.to_string_lossy(), None, TIMEOUT).is_err());
        let sneaky = d.join("..").join(outside.file_name().unwrap());
        assert!(run_in(&d, &sneaky.to_string_lossy(), None, TIMEOUT).is_err());
        std::os::unix::fs::symlink(&outside, d.join("link.sh")).unwrap();
        assert!(run_in(&d, &d.join("link.sh").to_string_lossy(), None, TIMEOUT).is_err());
        let plain = write_script(&d, "plain.sh", "echo hi\n", 0o644);
        assert!(run_in(&d, &plain.to_string_lossy(), None, TIMEOUT)
            .unwrap_err()
            .contains("executável"));
        let _ = fs::remove_dir_all(d);
        let _ = fs::remove_dir_all(other);
    }

    #[test]
    fn background_children_dont_hold_the_run() {
        let d = tmp_dir("bg");
        let p = write_script(&d, "bg.sh", "#!/bin/sh\nsleep 5 &\necho done\n", 0o755);
        let start = Instant::now();
        let out = run_in(&d, &p.to_string_lossy(), None, Duration::from_secs(2)).unwrap();
        assert!(
            start.elapsed() < Duration::from_secs(2),
            "took {:?}",
            start.elapsed()
        );
        assert_eq!(out.stdout, "done\n");
        assert_eq!(out.code, Some(0));
        assert!(!out.timed_out);
        // A setsid'd grandchild escapes the process-group kill on timeout.
        let p = write_script(&d, "esc.sh", "#!/bin/sh\nsetsid sleep 5 &\nsleep 30\n", 0o755);
        let start = Instant::now();
        let out = run_in(&d, &p.to_string_lossy(), None, Duration::from_millis(300)).unwrap();
        assert!(out.timed_out);
        assert!(
            start.elapsed() < Duration::from_secs(2),
            "took {:?}",
            start.elapsed()
        );
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn endless_output_stays_bounded() {
        let d = tmp_dir("yes");
        let p = write_script(&d, "yes.sh", "#!/bin/sh\nexec yes\n", 0o755);
        let out = run_in(&d, &p.to_string_lossy(), None, Duration::from_millis(500)).unwrap();
        assert!(out.timed_out);
        assert!(out.stdout.len() < MAX_OUTPUT_BYTES + 100);
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn truncation_keeps_utf8_whole() {
        let s = truncate_output("é".repeat(MAX_OUTPUT_BYTES).into_bytes());
        assert!(!s.contains('\u{FFFD}'));
        assert!(s.ends_with("(saída truncada)"));
    }

    #[test]
    fn symlinks_inside_and_scripts_without_shebang() {
        let d = tmp_dir("links");
        let real = write_script(&d, ".real.sh", "#!/bin/sh\necho real\n", 0o755);
        std::os::unix::fs::symlink(&real, d.join("link.sh")).unwrap();
        write_script(
            &d,
            "plain.sh",
            "# @corely.title Sem shebang\necho sem shebang\n",
            0o755,
        );
        let listed = list_in(&d);
        let titles: Vec<&str> = listed.iter().map(|s| s.title.as_str()).collect();
        assert_eq!(titles, vec!["Link", "Sem shebang"]);
        let out = run_in(&d, &d.join("link.sh").to_string_lossy(), None, TIMEOUT).unwrap();
        assert_eq!(out.stdout, "real\n");
        let out = run_in(&d, &d.join("plain.sh").to_string_lossy(), None, TIMEOUT).unwrap();
        assert_eq!(out.stdout, "sem shebang\n");
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn metadata_only_from_comments() {
        let s = parse_metadata(
            "x.sh",
            "/x",
            "#!/bin/sh\necho '@corely.title Falso'\n# @corely.title Certo\n",
        );
        assert_eq!(s.title, "Certo");
    }

    #[test]
    fn caps_huge_output() {
        let d = tmp_dir("huge");
        let p = write_script(
            &d,
            "big.sh",
            "#!/bin/sh\nhead -c 300000 /dev/zero | tr '\\0' 'a'\n",
            0o755,
        );
        let out = run_in(&d, &p.to_string_lossy(), None, TIMEOUT).unwrap();
        assert!(out.stdout.len() < MAX_OUTPUT_BYTES + 100);
        assert!(out.stdout.ends_with("(saída truncada)"));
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
