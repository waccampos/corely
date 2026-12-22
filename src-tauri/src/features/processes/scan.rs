//! Reads running processes from Linux `/proc`.
//!
//! `/proc/net/tcp{,6}` maps listening sockets to inodes, and `/proc/<pid>/fd`
//! maps inodes back to processes. Sockets of other users' processes can't be
//! inspected without root, so those just show no ports.

use std::collections::{HashMap, HashSet};
use std::fs;

use serde::Serialize;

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

pub struct Scan {
    pub processes: Vec<ProcessInfo>,
    pub parents: HashMap<u32, u32>,
    pub sockets: HashMap<u64, u16>,
}

/// inode → port for every listening socket in a `/proc/net/tcp*` table.
fn parse_listening(table: &str) -> HashMap<u64, u16> {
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
fn socket_inode(link: &str) -> Option<u64> {
    link.strip_prefix("socket:[")?.strip_suffix(']')?.parse().ok()
}

struct Status {
    name: Option<String>,
    rss_kb: u64,
    ppid: u32,
}

/// Name, VmRSS (kB) and parent PID from `/proc/<pid>/status`.
fn parse_status(status: &str) -> Status {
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
fn descendants(parents: &HashMap<u32, u32>, root: u32) -> HashSet<u32> {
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

pub fn scan() -> Scan {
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
pub fn protected_pids(parents: &HashMap<u32, u32>) -> HashSet<u32> {
    descendants(parents, std::process::id())
}

#[cfg(test)]
mod tests {
    use super::*;

    const TCP: &str = "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 0100007F:0BB8 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 41234 1 0000000000000000 100 0 0 10 0
   1: 0100007F:1F90 0100007F:D2F0 01 00000000:00000000 00:00000000 00000000  1000        0 41299 1 0000000000000000 20 4 30 10 -1
   2: 00000000:1538 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 0 1 0000000000000000 100 0 0 10 0";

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
    fn descendants_cover_the_whole_tree() {
        let parents = HashMap::from([(2, 1), (3, 2), (4, 3), (5, 1), (6, 5)]);
        let d = descendants(&parents, 2);
        assert_eq!(d, HashSet::from([2, 3, 4]));
    }

    #[test]
    fn flags_session_critical_names() {
        assert!(CRITICAL.contains(&"gnome-shell"));
        assert!(
            CRITICAL.iter().all(|n| n.len() <= 15),
            "/proc truncates names to 15 chars"
        );
    }
}
