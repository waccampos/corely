//! Finds processes by name, PID or listening TCP port.

use std::collections::HashSet;

use serde::Serialize;

use super::scan::{protected_pids, scan, ProcessInfo, Scan};

const MAX_RESULTS: usize = 20;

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

/// Strict decimal: "3000" and "03000", but not "+3000" or "3e3".
fn parse_number(q: &str) -> Option<u32> {
    (!q.is_empty() && q.bytes().all(|b| b.is_ascii_digit()))
        .then(|| q.parse().ok())
        .flatten()
}

/// A number matches a listening port (or, in `Mode::Any`, a PID); text
/// matches name or command.
fn filter(processes: Vec<ProcessInfo>, query: &str, mode: Mode, excluded: &HashSet<u32>) -> Vec<ProcessInfo> {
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

/// Every process except Corely's own tree.
pub fn all_processes() -> Vec<ProcessInfo> {
    let Scan {
        processes, parents, ..
    } = scan();
    let protected = protected_pids(&parents);
    processes
        .into_iter()
        .filter(|p| !protected.contains(&p.pid))
        .collect()
}

/// The heaviest processes by memory, for the Processes screen.
pub fn top_by_memory(mut processes: Vec<ProcessInfo>, limit: usize, own_pid: u32) -> Vec<ProcessInfo> {
    processes.retain(|p| p.pid != own_pid);
    processes.sort_by_key(|p| std::cmp::Reverse(p.memory_kb));
    processes.truncate(limit);
    processes
}

#[cfg(test)]
mod tests {
    use super::*;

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
