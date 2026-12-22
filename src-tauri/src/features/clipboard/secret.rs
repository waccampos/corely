//! Secrets (generated passwords): never recorded, and cleared after a while.

use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use arboard::Clipboard;

use super::system;

/// Text copied as a secret (generated password): never recorded in history.
static SECRET: Mutex<Option<String>> = Mutex::new(None);

/// How long a copied secret stays in the clipboard.
const SECRET_TTL: Duration = Duration::from_secs(45);

pub fn is_secret(text: &str) -> bool {
    SECRET.lock().unwrap().as_deref() == Some(text)
}

/// Copies a secret: kept out of the history and cleared from the clipboard
/// after `SECRET_TTL` if it's still there.
pub fn copy(text: String) -> Result<(), String> {
    *SECRET.lock().unwrap() = Some(text.clone());
    system::write(text.clone())?;
    thread::spawn(move || {
        thread::sleep(SECRET_TTL);
        if let Ok(mut cb) = Clipboard::new() {
            if cb.get_text().is_ok_and(|t| t.trim() == text.trim()) {
                let _ = cb.set_text(String::new());
            }
        }
        let mut secret = SECRET.lock().unwrap();
        if secret.as_deref() == Some(text.as_str()) {
            *secret = None;
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secrets_are_recognized() {
        *SECRET.lock().unwrap() = Some("s3nh@".into());
        assert!(is_secret("s3nh@"));
        assert!(!is_secret("outra"));
        *SECRET.lock().unwrap() = None;
    }
}
