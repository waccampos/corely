//! Runs a script with a timeout and bounded output.

use std::fs;
use std::io::Read;
use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;

use super::folder::{is_executable, resolve_inside};

pub const TIMEOUT: Duration = Duration::from_secs(30);

const MAX_OUTPUT_BYTES: usize = 64 * 1024;

/// How long to keep reading after the script itself is gone: anything it
/// left running in the background may hold the pipes open forever.
const DRAIN_GRACE: Duration = Duration::from_millis(300);

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptOutput {
    pub stdout: String,
    pub stderr: String,
    pub code: Option<i32>,
    pub timed_out: bool,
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

#[cfg(test)]
mod tests {
    use super::super::folder::list_in;
    use super::super::test_support::{tmp_dir, write_script};
    use super::*;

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
}
