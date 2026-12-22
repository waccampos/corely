//! What was copied, kept in memory only.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

const MAX_ITEMS: usize = 50;

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct ClipItem {
    pub id: u32,
    #[serde(rename = "type")]
    pub item_type: String, // "code" | "url" | "text"
    pub content: String,
    pub timestamp: u64,
}

static HISTORY: OnceLock<Mutex<Vec<ClipItem>>> = OnceLock::new();

static NEXT_ID: AtomicU32 = AtomicU32::new(1);

fn history() -> &'static Mutex<Vec<ClipItem>> {
    HISTORY.get_or_init(|| Mutex::new(Vec::new()))
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn classify(s: &str) -> &'static str {
    let s = s.trim();
    if s.starts_with("http://") || s.starts_with("https://") || s.starts_with("ftp://") {
        return "url";
    }
    let code_hints = [
        "fn ",
        "let ",
        "const ",
        "var ",
        "function ",
        "class ",
        "import ",
        "from ",
        "def ",
        "sudo ",
        "apt ",
        "git ",
        "npm ",
        "cargo ",
        "docker ",
        "#!/",
        "=>",
        "->",
        "::",
        "//",
        "/*",
        ") {",
        "() {",
    ];
    if code_hints.iter().any(|h| s.contains(h)) {
        return "code";
    }
    "text"
}

fn make_id() -> u32 {
    NEXT_ID.fetch_add(1, Ordering::Relaxed)
}

/// Newest first.
pub fn all() -> Vec<ClipItem> {
    history().lock().unwrap().clone()
}

pub fn remove(id: u32) {
    history().lock().unwrap().retain(|i| i.id != id);
}

pub fn clear() {
    history().lock().unwrap().clear();
}

/// Puts back an item removed by mistake ("Desfazer"), at its old position.
pub fn restore(item: ClipItem, index: usize) {
    let mut hist = history().lock().unwrap();
    if hist.iter().any(|i| i.id == item.id || i.content == item.content) {
        return;
    }
    let at = index.min(hist.len());
    hist.insert(at, item);
}

/// Puts `text` at the top, moving it there if it was already listed.
/// `false` when it's the top item already and nothing changed.
pub fn record(text: &str) -> bool {
    let mut hist = history().lock().unwrap();
    if hist.first().is_some_and(|i| i.content == text) {
        return false;
    }
    hist.retain(|i| i.content != text);
    hist.insert(
        0,
        ClipItem {
            id: make_id(),
            item_type: classify(text).to_string(),
            content: text.to_string(),
            timestamp: now_secs(),
        },
    );
    hist.truncate(MAX_ITEMS);
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The history is global: tests that change it run one at a time.
    static SERIAL: Mutex<()> = Mutex::new(());

    #[test]
    fn restore_puts_the_item_back_in_place_once() {
        let _guard = SERIAL.lock().unwrap();
        let mut hist = history().lock().unwrap();
        hist.clear();
        for (id, c) in [(901, "a"), (902, "b")] {
            hist.push(ClipItem {
                id,
                item_type: "text".into(),
                content: c.into(),
                timestamp: 0,
            });
        }
        drop(hist);
        let removed = ClipItem {
            id: 903,
            item_type: "text".into(),
            content: "x".into(),
            timestamp: 0,
        };
        restore(removed.clone(), 1);
        restore(removed, 1);
        let contents: Vec<String> = history()
            .lock()
            .unwrap()
            .iter()
            .map(|i| i.content.clone())
            .collect();
        assert_eq!(contents, vec!["a", "x", "b"]);
        history().lock().unwrap().clear();
    }

    #[test]
    fn records_without_duplicates_and_with_a_limit() {
        let _guard = SERIAL.lock().unwrap();
        clear();
        assert!(record("a"));
        assert!(!record("a"), "already on top");
        assert!(record("b"));
        assert!(record("a"), "moves back to the top");
        let contents = || all().into_iter().map(|i| i.content).collect::<Vec<_>>();
        assert_eq!(contents(), vec!["a", "b"]);
        for i in 0..MAX_ITEMS + 5 {
            record(&format!("item {i}"));
        }
        assert_eq!(all().len(), MAX_ITEMS);
        clear();
    }
}
