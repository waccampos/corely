//! Turns the keys shown in Settings (⌃, ⇧, Espaço…) into global shortcuts.

use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut};

// Converts display-key tokens (⌃, ⇧, Espaço, ↵ …) into a Shortcut for the global plugin.
// Returns None if no non-modifier key is found — those shortcuts are in-app only.
pub fn keys_to_shortcut(keys: &[String]) -> Option<Shortcut> {
    let mut mods = Modifiers::empty();
    let mut code: Option<Code> = None;

    for key in keys {
        match key.as_str() {
            "⌃" => mods |= Modifiers::CONTROL,
            "⇧" => mods |= Modifiers::SHIFT,
            "⌥" => mods |= Modifiers::ALT,
            "⌘" => mods |= Modifiers::META,
            "Espaço" => code = Some(Code::Space),
            "Esc" => code = Some(Code::Escape),
            "↵" => code = Some(Code::Enter),
            "↑" => code = Some(Code::ArrowUp),
            "↓" => code = Some(Code::ArrowDown),
            "←" => code = Some(Code::ArrowLeft),
            "→" => code = Some(Code::ArrowRight),
            "⇥" => code = Some(Code::Tab),
            "⌫" => code = Some(Code::Backspace),
            "F1" => code = Some(Code::F1),
            "F2" => code = Some(Code::F2),
            "F3" => code = Some(Code::F3),
            "F4" => code = Some(Code::F4),
            "F5" => code = Some(Code::F5),
            "F6" => code = Some(Code::F6),
            "F7" => code = Some(Code::F7),
            "F8" => code = Some(Code::F8),
            "F9" => code = Some(Code::F9),
            "F10" => code = Some(Code::F10),
            "F11" => code = Some(Code::F11),
            "F12" => code = Some(Code::F12),
            k if k.chars().count() == 1 => {
                code = k.chars().next().and_then(char_to_code);
            }
            _ => {}
        }
    }

    code.map(|c| Shortcut::new(if mods.is_empty() { None } else { Some(mods) }, c))
}

fn char_to_code(c: char) -> Option<Code> {
    match c.to_ascii_uppercase() {
        'A' => Some(Code::KeyA),
        'B' => Some(Code::KeyB),
        'C' => Some(Code::KeyC),
        'D' => Some(Code::KeyD),
        'E' => Some(Code::KeyE),
        'F' => Some(Code::KeyF),
        'G' => Some(Code::KeyG),
        'H' => Some(Code::KeyH),
        'I' => Some(Code::KeyI),
        'J' => Some(Code::KeyJ),
        'K' => Some(Code::KeyK),
        'L' => Some(Code::KeyL),
        'M' => Some(Code::KeyM),
        'N' => Some(Code::KeyN),
        'O' => Some(Code::KeyO),
        'P' => Some(Code::KeyP),
        'Q' => Some(Code::KeyQ),
        'R' => Some(Code::KeyR),
        'S' => Some(Code::KeyS),
        'T' => Some(Code::KeyT),
        'U' => Some(Code::KeyU),
        'V' => Some(Code::KeyV),
        'W' => Some(Code::KeyW),
        'X' => Some(Code::KeyX),
        'Y' => Some(Code::KeyY),
        'Z' => Some(Code::KeyZ),
        '0' => Some(Code::Digit0),
        '1' => Some(Code::Digit1),
        '2' => Some(Code::Digit2),
        '3' => Some(Code::Digit3),
        '4' => Some(Code::Digit4),
        '5' => Some(Code::Digit5),
        '6' => Some(Code::Digit6),
        '7' => Some(Code::Digit7),
        '8' => Some(Code::Digit8),
        '9' => Some(Code::Digit9),
        '\\' => Some(Code::Backslash),
        '/' => Some(Code::Slash),
        '.' => Some(Code::Period),
        ',' => Some(Code::Comma),
        ';' => Some(Code::Semicolon),
        '\'' => Some(Code::Quote),
        '[' => Some(Code::BracketLeft),
        ']' => Some(Code::BracketRight),
        '-' => Some(Code::Minus),
        '=' => Some(Code::Equal),
        '`' => Some(Code::Backquote),
        _ => None,
    }
}

/// A global shortcut needs a modifier (or a function key): a plain letter
/// would be swallowed system-wide.
pub fn validate(keys: &[String]) -> Result<Shortcut, String> {
    let shortcut = keys_to_shortcut(keys).ok_or("Tecla não suportada para atalho global.")?;
    let has_mod = keys.iter().any(|k| ["⌃", "⌥", "⇧", "⌘"].contains(&k.as_str()));
    let fkey = keys
        .iter()
        .any(|k| k.len() >= 2 && k.starts_with('F') && k[1..].parse::<u8>().is_ok());
    if !has_mod && !fkey {
        return Err("Use Ctrl, Alt, Shift ou Super junto com a tecla (ou uma tecla F1–F12).".into());
    }
    Ok(shortcut)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(k: &[&str]) -> Vec<String> {
        k.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn validates_global_combinations() {
        assert!(validate(&keys(&["A"])).is_err());
        assert!(validate(&keys(&["⌃", "⇧", "F"])).is_ok());
        assert!(validate(&keys(&["F9"])).is_ok());
        assert!(validate(&keys(&["⌃", "Espaço"])).is_ok());
        assert!(validate(&keys(&["⌃", "Ç"])).is_err());
    }
}
