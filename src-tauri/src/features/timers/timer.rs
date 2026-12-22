//! What a timer is, and the text of its notification.

use chrono::{DateTime, Local, TimeZone};
use serde::{Deserialize, Serialize};

const MAX_LABEL_CHARS: usize = 200;
/// Later than this, the notification says when it should have fired.
const LATE_AFTER_MS: i64 = 60_000;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Timer {
    /// Creation time in ms, bumped when two are created at once.
    pub id: i64,
    pub label: String,
    /// Unix time in ms.
    pub due_at: i64,
    /// Set for "timer 10m"; `None` for a reminder at a fixed time.
    pub duration_ms: Option<i64>,
}

impl Timer {
    /// Adds a timer to `list`, or explains why it can't.
    pub fn add(
        list: &mut Vec<Timer>,
        label: &str,
        due_at: i64,
        duration_ms: Option<i64>,
        now: i64,
    ) -> Result<Timer, String> {
        if due_at <= now {
            return Err("Esse horário já passou.".into());
        }
        let last_id = list.iter().map(|t| t.id).max().unwrap_or(0);
        let timer = Timer {
            id: now.max(last_id + 1),
            label: label.trim().chars().take(MAX_LABEL_CHARS).collect(),
            due_at,
            duration_ms,
        };
        list.push(timer.clone());
        list.sort_by_key(|t| t.due_at);
        Ok(timer)
    }

    /// Title and body of the notification.
    pub fn message(&self, now: i64) -> (String, String) {
        let kind = match self.duration_ms {
            Some(_) => "Timer encerrado",
            None => "Lembrete",
        };
        let late = now - self.due_at > LATE_AFTER_MS;
        let when = match Local.timestamp_millis_opt(self.due_at).single() {
            Some(due) if late => format!("Atrasado: era para {}", format_due(&due)),
            _ => String::new(),
        };
        if self.label.is_empty() {
            return (kind.into(), when);
        }
        let body = if when.is_empty() {
            kind.into()
        } else {
            format!("{kind} · {when}")
        };
        (self.label.clone(), body)
    }
}

fn format_due(due: &DateTime<Local>) -> String {
    due.format("%d/%m às %H:%M").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_800_000_000_000;

    #[test]
    fn adds_sorted_with_unique_ids() {
        let mut list = Vec::new();
        let b = Timer::add(&mut list, " b ", NOW + 2000, None, NOW).unwrap();
        let a = Timer::add(&mut list, "a", NOW + 1000, Some(1000), NOW).unwrap();
        assert_ne!(a.id, b.id);
        assert_eq!(b.label, "b");
        assert_eq!(list, vec![a, b]);
    }

    #[test]
    fn refuses_the_past_and_caps_the_label() {
        let mut list = Vec::new();
        assert!(Timer::add(&mut list, "x", NOW, None, NOW).is_err());
        assert!(list.is_empty());
        let t = Timer::add(&mut list, &"é".repeat(500), NOW + 1, None, NOW).unwrap();
        assert_eq!(t.label.chars().count(), MAX_LABEL_CHARS);
    }

    #[test]
    fn message_says_what_and_whether_it_is_late() {
        let mut t = Timer {
            id: 1,
            label: "café".into(),
            due_at: NOW,
            duration_ms: Some(1000),
        };
        assert_eq!(t.message(NOW + 500), ("café".into(), "Timer encerrado".into()));
        let (_, body) = t.message(NOW + 3_600_000);
        assert!(
            body.starts_with("Timer encerrado · Atrasado: era para "),
            "{body}"
        );
        t.label.clear();
        t.duration_ms = None;
        assert_eq!(t.message(NOW), ("Lembrete".into(), String::new()));
    }
}
