//! Reads and writes the system clipboard.

use arboard::Clipboard;

pub fn write(text: String) -> Result<(), String> {
    Clipboard::new()
        .map_err(|e| e.to_string())?
        .set_text(text)
        .map_err(|e| e.to_string())
}

/// Current text, empty when the clipboard holds something else.
pub fn read() -> Result<String, String> {
    Clipboard::new()
        .map_err(|e| e.to_string())?
        .get_text()
        .or_else(|e| match e {
            arboard::Error::ContentNotAvailable => Ok(String::new()),
            e => Err(e.to_string()),
        })
}
