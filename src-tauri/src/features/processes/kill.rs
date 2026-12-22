//! Terminates a process.

use super::scan::{protected_pids, scan};

/// SIGTERM, or SIGKILL when `force`. Refuses init and Corely itself.
pub fn terminate(pid: u32, force: bool) -> Result<(), String> {
    if pid <= 1 || protected_pids(&scan().parents).contains(&pid) {
        return Err("Esse processo não pode ser encerrado pelo Corely.".into());
    }
    let pid = i32::try_from(pid).map_err(|_| "PID inválido".to_string())?;
    let signal = if force { libc::SIGKILL } else { libc::SIGTERM };
    // SAFETY: kill(2) has no memory-safety preconditions.
    if unsafe { libc::kill(pid, signal) } == 0 {
        return Ok(());
    }
    let err = std::io::Error::last_os_error();
    Err(match err.raw_os_error() {
        Some(libc::EPERM) => "Sem permissão: o processo pertence a outro usuário.".into(),
        Some(libc::ESRCH) => "O processo já foi encerrado.".into(),
        _ => format!("Falha ao encerrar: {err}"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    use super::super::search::{find, Mode};

    #[test]
    fn refuses_to_kill_init_or_itself() {
        assert!(terminate(1, false).is_err());
        assert!(terminate(0, false).is_err());
        assert!(terminate(std::process::id(), true).is_err());
    }

    #[test]
    fn kills_a_real_detached_process() {
        // `setsid` re-parents the sleeper away from this test process, so it
        // isn't protected as one of "our" children.
        let out = std::process::Command::new("sh")
            .args(["-c", "setsid sleep 30 >/dev/null 2>&1 & echo $!"])
            .output()
            .unwrap();
        let pid: u32 = String::from_utf8_lossy(&out.stdout).trim().parse().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(100));
        let found = find(&pid.to_string(), Mode::Any);
        assert_eq!(found.processes.first().map(|p| p.pid), Some(pid), "{found:?}");
        terminate(pid, false).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(200));
        assert!(
            !std::path::Path::new(&format!("/proc/{pid}")).exists() || {
                // a zombie awaiting reaping by init also counts as terminated
                fs::read_to_string(format!("/proc/{pid}/status"))
                    .map(|s| s.contains("State:\tZ"))
                    .unwrap_or(true)
            }
        );
    }

    #[test]
    fn never_offers_its_own_children() {
        let mut child = std::process::Command::new("sleep").arg("30").spawn().unwrap();
        let found = find(&child.id().to_string(), Mode::Any);
        assert!(found.processes.is_empty(), "Corely's own child must be protected");
        assert!(terminate(child.id(), false).is_err());
        let _ = child.kill();
        let _ = child.wait();
    }
}
