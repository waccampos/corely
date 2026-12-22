//! Reads the latest log lines of a container.

use std::io::Read;

use super::cli::{docker, explain, spawn_error};
use super::container::check_id;

const TAIL: &str = "500";
const MAX_BYTES: u64 = 1024 * 1024;

/// stdout and stderr share one pipe, so lines keep the order they came in.
pub fn read(id: &str) -> Result<String, String> {
    check_id(id)?;
    let (reader, writer) = std::io::pipe().map_err(|e| e.to_string())?;
    let mut cmd = docker(&["logs", "--tail", TAIL, id]);
    cmd.stdout(writer.try_clone().map_err(|e| e.to_string())?)
        .stderr(writer);
    let mut child = cmd.spawn().map_err(spawn_error)?;
    // Closes our writing ends: otherwise the read below never finishes.
    drop(cmd);
    let mut bytes = Vec::new();
    let read = reader.take(MAX_BYTES).read_to_end(&mut bytes);
    let status = child.wait().map_err(|e| e.to_string())?;
    read.map_err(|e| e.to_string())?;
    let text = strip_ansi(&String::from_utf8_lossy(&bytes));
    // Past the limit docker dies of a broken pipe, which isn't a failure.
    if status.success() || bytes.len() as u64 == MAX_BYTES {
        Ok(text)
    } else {
        Err(explain(&text))
    }
}

/// Removes terminal colors and other escape sequences.
fn strip_ansi(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\u{1b}' if chars.peek() == Some(&'[') => {
                chars.next();
                // Ends at the first byte in this range.
                for c in chars.by_ref() {
                    if ('@'..='~').contains(&c) {
                        break;
                    }
                }
            }
            '\u{1b}' | '\r' => {}
            c => out.push(c),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_colors_and_carriage_returns() {
        assert_eq!(strip_ansi("\u{1b}[1;31merro\u{1b}[0m [ok]\r\n"), "erro [ok]\n");
        assert_eq!(strip_ansi("fim\u{1b}["), "fim");
    }

    #[test]
    fn refuses_a_bad_id() {
        assert!(read("--follow").is_err());
    }
}
