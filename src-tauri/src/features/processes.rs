//! Find and terminate processes by name, PID or listening TCP port.
//!
//! Reads Linux `/proc` directly: `/proc/net/tcp{,6}` maps listening sockets
//! to inodes, and `/proc/<pid>/fd` maps inodes back to processes. Sockets of
//! other users' processes can't be inspected without root, so those just
//! show no ports.

use std::collections::{HashMap, HashSet};
use std::fs;

use serde::Serialize;

const MAX_RESULTS: usize = 20;
const TCP_LISTEN: &str = "0A";

/// Session-critical process names (as in /proc/<pid>/status, max 15 chars).
/// Killing one can log the user out, so the launcher asks for confirmation.
const CRITICAL: &[&str] = &[
    "systemd",
    "init",
    "login",
    "sshd",
    "dbus-daemon",
    "dbus-broker",
    "polkitd",
    "NetworkManager",
    "gdm",
    "gdm-session-wor",
    "sddm",
    "lightdm",
    "Xorg",
    "Xwayland",
    "gnome-shell",
    "gnome-session-b",
    "mutter",
    "plasmashell",
    "kwin_x11",
    "kwin_wayland",
    "ksmserver",
    "xfce4-session",
    "xfwm4",
    "cinnamon",
    "sway",
    "Hyprland",
    "pipewire",
    "wireplumber",
    "pulseaudio",
];

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessInfo {
    pub pid: u32,
    pub name: String,
    pub command: String,
    pub ports: Vec<u16>,
    pub memory_kb: u64,
    /// Part of the desktop session (see `CRITICAL`).
    pub critical: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FindResult {
    pub processes: Vec<ProcessInfo>,
    /// The queried port is listening, but its owner is another user's
    /// process we can't inspect (e.g. nginx on 80).
    pub port_owned_by_other_user: bool,
}

/// What a query may match.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// Name, command, PID or port ("kill …").
    Any,
    /// Listening port only ("porta …").
    Port,
}

/// inode → port for every listening socket in a `/proc/net/tcp*` table.
pub fn parse_listening(table: &str) -> HashMap<u64, u16> {
    table
        .lines()
        .skip(1)
        .filter_map(|line| {
            let f: Vec<&str> = line.split_whitespace().collect();
            if f.len() < 10 || f[3] != TCP_LISTEN {
                return None;
            }
            let port = u16::from_str_radix(f[1].rsplit(':').next()?, 16).ok()?;
            let inode: u64 = f[9].parse().ok()?;
            (inode != 0).then_some((inode, port))
        })
        .collect()
}

/// "socket:[12345]" → 12345.
pub fn socket_inode(link: &str) -> Option<u64> {
    link.strip_prefix("socket:[")?.strip_suffix(']')?.parse().ok()
}

pub struct Status {
    pub name: Option<String>,
    pub rss_kb: u64,
    pub ppid: u32,
}

/// Name, VmRSS (kB) and parent PID from `/proc/<pid>/status`.
pub fn parse_status(status: &str) -> Status {
    let mut st = Status {
        name: None,
        rss_kb: 0,
        ppid: 0,
    };
    for line in status.lines() {
        if let Some(v) = line.strip_prefix("Name:") {
            st.name = Some(v.trim().to_string());
        } else if let Some(v) = line.strip_prefix("VmRSS:") {
            st.rss_kb = v
                .split_whitespace()
                .next()
                .and_then(|n| n.parse().ok())
                .unwrap_or(0);
        } else if let Some(v) = line.strip_prefix("PPid:") {
            st.ppid = v.trim().parse().unwrap_or(0);
        }
    }
    st
}

/// `root` and every process descending from it, given pid → parent pid.
pub fn descendants(parents: &HashMap<u32, u32>, root: u32) -> HashSet<u32> {
    let mut out = HashSet::from([root]);
    let mut changed = true;
    while changed {
        changed = false;
        for (&pid, &ppid) in parents {
            if !out.contains(&pid) && out.contains(&ppid) {
                out.insert(pid);
                changed = true;
            }
        }
    }
    out
}

fn listening_sockets() -> HashMap<u64, u16> {
    ["/proc/net/tcp", "/proc/net/tcp6"]
        .iter()
        .filter_map(|p| fs::read_to_string(p).ok())
        .flat_map(|t| parse_listening(&t))
        .collect()
}

fn ports_of(pid: u32, sockets: &HashMap<u64, u16>) -> Vec<u16> {
    let Ok(fds) = fs::read_dir(format!("/proc/{pid}/fd")) else {
        return Vec::new();
    };
    let mut ports: Vec<u16> = fds
        .filter_map(|e| fs::read_link(e.ok()?.path()).ok())
        .filter_map(|link| socket_inode(&link.to_string_lossy()))
        .filter_map(|inode| sockets.get(&inode).copied())
        .collect();
    ports.sort_unstable();
    ports.dedup();
    ports
}

struct Scan {
    processes: Vec<ProcessInfo>,
    parents: HashMap<u32, u32>,
    sockets: HashMap<u64, u16>,
}

fn read_process(
    pid: u32,
    sockets: &HashMap<u64, u16>,
    parents: &mut HashMap<u32, u32>,
) -> Option<ProcessInfo> {
    let cmdline = fs::read(format!("/proc/{pid}/cmdline")).ok()?;
    // Kernel threads have an empty cmdline; nothing useful to kill there.
    if cmdline.is_empty() {
        return None;
    }
    let command = String::from_utf8_lossy(&cmdline)
        .split('\0')
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let st = parse_status(&fs::read_to_string(format!("/proc/{pid}/status")).ok()?);
    parents.insert(pid, st.ppid);
    let name = st.name?;
    Some(ProcessInfo {
        pid,
        critical: CRITICAL.contains(&name.as_str()),
        name,
        command,
        ports: ports_of(pid, sockets),
        memory_kb: st.rss_kb,
    })
}

fn scan() -> Scan {
    let sockets = listening_sockets();
    let mut parents = HashMap::new();
    let processes = fs::read_dir("/proc")
        .map(|entries| {
            entries
                .filter_map(|e| e.ok()?.file_name().to_str()?.parse::<u32>().ok())
                .filter_map(|pid| read_process(pid, &sockets, &mut parents))
                .collect()
        })
        .unwrap_or_default();
    Scan {
        processes,
        parents,
        sockets,
    }
}

/// Corely and its children (e.g. the WebKit web process): killing those
/// would kill the launcher itself.
fn protected_pids(parents: &HashMap<u32, u32>) -> HashSet<u32> {
    descendants(parents, std::process::id())
}

/// Every process except Corely's own tree.
fn all_processes() -> Vec<ProcessInfo> {
    let Scan {
        processes, parents, ..
    } = scan();
    let protected = protected_pids(&parents);
    processes
        .into_iter()
        .filter(|p| !protected.contains(&p.pid))
        .collect()
}

/// Strict decimal: "3000" and "03000", but not "+3000" or "3e3".
fn parse_number(q: &str) -> Option<u32> {
    (!q.is_empty() && q.bytes().all(|b| b.is_ascii_digit()))
        .then(|| q.parse().ok())
        .flatten()
}

/// A number matches a listening port (or, in `Mode::Any`, a PID); text
/// matches name or command.
pub fn filter(
    processes: Vec<ProcessInfo>,
    query: &str,
    mode: Mode,
    excluded: &HashSet<u32>,
) -> Vec<ProcessInfo> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Vec::new();
    }
    let number = parse_number(&q);
    if mode == Mode::Port && number.is_none() {
        return Vec::new();
    }
    let mut hits: Vec<(u8, ProcessInfo)> = processes
        .into_iter()
        .filter(|p| !excluded.contains(&p.pid))
        .filter_map(|p| {
            let rank = match number {
                Some(n) if p.ports.iter().any(|&port| u32::from(port) == n) => 0,
                Some(n) if mode == Mode::Any && p.pid == n => 1,
                Some(_) => return None,
                None if p.name.to_lowercase() == q => 0,
                None if p.name.to_lowercase().contains(&q) => 1,
                None if p.command.to_lowercase().contains(&q) => 2,
                None => return None,
            };
            Some((rank, p))
        })
        .collect();
    hits.sort_by(|(ra, a), (rb, b)| ra.cmp(rb).then(b.memory_kb.cmp(&a.memory_kb)));
    hits.into_iter().take(MAX_RESULTS).map(|(_, p)| p).collect()
}

pub fn find(query: &str, mode: Mode) -> FindResult {
    let Scan {
        processes,
        parents,
        sockets,
    } = scan();
    let protected = protected_pids(&parents);
    let found = filter(processes, query, mode, &protected);
    let port_owned_by_other_user = found.is_empty()
        && parse_number(query.trim()).is_some_and(|n| sockets.values().any(|&p| u32::from(p) == n));
    FindResult {
        processes: found,
        port_owned_by_other_user,
    }
}

/// Scanning /proc can take a while on a busy desktop: keep it off the main thread.
#[tauri::command]
pub async fn find_processes(query: String, ports_only: bool) -> Result<FindResult, String> {
    let mode = if ports_only { Mode::Port } else { Mode::Any };
    tauri::async_runtime::spawn_blocking(move || find(&query, mode))
        .await
        .map_err(|e| e.to_string())
}

/// The heaviest processes by memory, for the Processes screen.
pub fn top_by_memory(mut processes: Vec<ProcessInfo>, limit: usize, own_pid: u32) -> Vec<ProcessInfo> {
    processes.retain(|p| p.pid != own_pid);
    processes.sort_by_key(|p| std::cmp::Reverse(p.memory_kb));
    processes.truncate(limit);
    processes
}

#[tauri::command]
pub async fn top_processes(limit: usize) -> Result<Vec<ProcessInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        top_by_memory(all_processes(), limit.min(200), std::process::id())
    })
    .await
    .map_err(|e| e.to_string())
}

/// SIGTERM, or SIGKILL when `force`. Refuses init and Corely itself.
#[tauri::command]
pub fn kill_process(pid: u32, force: bool) -> Result<(), String> {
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

    const TCP: &str = "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 0100007F:0BB8 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 41234 1 0000000000000000 100 0 0 10 0
   1: 0100007F:1F90 0100007F:D2F0 01 00000000:00000000 00:00000000 00000000  1000        0 41299 1 0000000000000000 20 4 30 10 -1
   2: 00000000:1538 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 0 1 0000000000000000 100 0 0 10 0";

    fn proc_(pid: u32, name: &str, command: &str, ports: &[u16], mem: u64) -> ProcessInfo {
        ProcessInfo {
            pid,
            name: name.into(),
            command: command.into(),
            ports: ports.to_vec(),
            memory_kb: mem,
            critical: false,
        }
    }

    #[test]
    fn parses_only_listening_sockets_with_inodes() {
        let map = parse_listening(TCP);
        assert_eq!(map.len(), 1);
        assert_eq!(map[&41234], 3000);
    }

    #[test]
    fn parses_socket_links_and_status() {
        assert_eq!(socket_inode("socket:[41234]"), Some(41234));
        assert_eq!(socket_inode("/dev/null"), None);
        let st = parse_status("Name:\tnode\nUmask:\t0002\nPPid:\t77\nVmRSS:\t  123456 kB\n");
        assert_eq!(st.name.as_deref(), Some("node"));
        assert_eq!(st.rss_kb, 123456);
        assert_eq!(st.ppid, 77);
    }

    #[test]
    fn filters_by_port_pid_name_and_command() {
        let list = vec![
            proc_(10, "node", "node server.js", &[3000], 100),
            proc_(3000, "bash", "bash", &[], 5),
            proc_(20, "firefox", "/usr/lib/firefox/firefox", &[], 900),
            proc_(
                21,
                "Web Content",
                "/usr/lib/firefox/firefox -contentproc",
                &[],
                300,
            ),
            proc_(99, "corely", "corely", &[], 50),
        ];
        let excluded = HashSet::from([99]);
        let pids = |q: &str| {
            filter(list.clone(), q, Mode::Any, &excluded)
                .iter()
                .map(|p| p.pid)
                .collect::<Vec<_>>()
        };
        let ports = |q: &str| {
            filter(list.clone(), q, Mode::Port, &excluded)
                .iter()
                .map(|p| p.pid)
                .collect::<Vec<_>>()
        };
        assert_eq!(pids("3000"), vec![10, 3000], "port first, then PID");
        assert_eq!(ports("3000"), vec![10], "porta never matches a PID");
        assert_eq!(ports("node"), Vec::<u32>::new());
        assert_eq!(pids("03000"), vec![10, 3000]);
        assert_eq!(
            pids("+3000"),
            Vec::<u32>::new(),
            "not a number, and no name contains it"
        );
        assert_eq!(pids("firefox"), vec![20, 21], "name before command match");
        assert_eq!(pids("NODE"), vec![10]);
        assert_eq!(pids("corely"), Vec::<u32>::new(), "never lists itself");
        assert_eq!(pids("  "), Vec::<u32>::new());
    }

    #[test]
    fn descendants_cover_the_whole_tree() {
        let parents = HashMap::from([(2, 1), (3, 2), (4, 3), (5, 1), (6, 5)]);
        let d = descendants(&parents, 2);
        assert_eq!(d, HashSet::from([2, 3, 4]));
    }

    #[test]
    fn never_offers_its_own_children() {
        let mut child = std::process::Command::new("sleep").arg("30").spawn().unwrap();
        let found = find(&child.id().to_string(), Mode::Any);
        assert!(found.processes.is_empty(), "Corely's own child must be protected");
        assert!(kill_process(child.id(), false).is_err());
        let _ = child.kill();
        let _ = child.wait();
    }

    #[test]
    fn top_by_memory_sorts_limits_and_skips_itself() {
        let list = vec![
            proc_(1, "a", "a", &[], 10),
            proc_(2, "b", "b", &[], 30),
            proc_(3, "c", "c", &[], 20),
        ];
        let pids: Vec<u32> = top_by_memory(list, 2, 2).iter().map(|p| p.pid).collect();
        assert_eq!(pids, vec![3, 1]);
    }

    #[test]
    fn refuses_to_kill_init_or_itself() {
        assert!(kill_process(1, false).is_err());
        assert!(kill_process(0, false).is_err());
        assert!(kill_process(std::process::id(), true).is_err());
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
        kill_process(pid, false).unwrap();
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
    fn flags_session_critical_names() {
        assert!(CRITICAL.contains(&"gnome-shell"));
        assert!(
            CRITICAL.iter().all(|n| n.len() <= 15),
            "/proc truncates names to 15 chars"
        );
    }

    #[test]
    fn finds_a_real_listening_port() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        // Scan without the own-tree protection: the listener lives in this process.
        let found = filter(scan().processes, &port.to_string(), Mode::Port, &HashSet::new());
        assert!(
            found
                .iter()
                .any(|p| p.pid == std::process::id() && p.ports.contains(&port)),
            "{found:?}"
        );
    }
}
