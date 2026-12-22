//! Script metadata, read from comments near the top of the file:
//!
//! ```sh
//! #!/bin/bash
//! # @corely.title Limpar Downloads
//! # @corely.description Apaga arquivos com mais de 30 dias
//! # @corely.icon 🧹
//! # @corely.mode output        (silent | output | copy)
//! # @corely.argument pasta      (optional: the launcher asks for one argument)
//! ```

use std::fs;
use std::io::Read;
use std::path::Path;

use serde::Serialize;

const HEADER_LINES: usize = 30;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    /// Run and close the launcher.
    Silent,
    /// Show stdout/stderr in Corely.
    Output,
    /// Copy stdout to the clipboard and close.
    Copy,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptInfo {
    pub path: String,
    pub file_name: String,
    pub title: String,
    pub description: Option<String>,
    pub icon: Option<String>,
    pub mode: Mode,
    /// Placeholder for the single argument, when the script takes one.
    pub argument: Option<String>,
}

/// Parses `@corely.*` metadata from the first lines of a script.
pub fn parse_metadata(file_name: &str, path: &str, head: &str) -> ScriptInfo {
    let mut info = ScriptInfo {
        path: path.to_string(),
        file_name: file_name.to_string(),
        title: title_from_file_name(file_name),
        description: None,
        icon: None,
        mode: Mode::Silent,
        argument: None,
    };
    for line in head.lines().take(HEADER_LINES) {
        // Only comment lines count: "# @corely.x", "// @corely.x", "-- @corely.x".
        let trimmed = line.trim_start();
        let body = ["#", "//", "--", ";"]
            .iter()
            .find_map(|c| trimmed.strip_prefix(c));
        let Some(rest) = body.map(str::trim_start).and_then(|b| b.strip_prefix("@corely.")) else {
            continue;
        };
        let (key, value) = rest.split_once(char::is_whitespace).unwrap_or((rest, ""));
        let value = value.trim();
        match key {
            "title" if !value.is_empty() => info.title = value.to_string(),
            "description" if !value.is_empty() => info.description = Some(value.to_string()),
            "icon" if !value.is_empty() => info.icon = Some(value.to_string()),
            "mode" => {
                info.mode = match value {
                    "output" => Mode::Output,
                    "copy" => Mode::Copy,
                    _ => Mode::Silent,
                }
            }
            "argument" => {
                info.argument = Some(if value.is_empty() {
                    "argumento".into()
                } else {
                    value.to_string()
                })
            }
            _ => {}
        }
    }
    info
}

/// "limpar-downloads.sh" → "Limpar downloads".
fn title_from_file_name(name: &str) -> String {
    let stem = name
        .rsplit_once('.')
        .map(|(s, _)| s)
        .filter(|s| !s.is_empty())
        .unwrap_or(name);
    let spaced = stem.replace(['-', '_'], " ");
    let mut c = spaced.chars();
    c.next()
        .map(|f| f.to_uppercase().chain(c).collect())
        .unwrap_or_default()
}

pub fn read_head(path: &Path) -> String {
    let mut buf = vec![0u8; 4096];
    let n = fs::File::open(path)
        .and_then(|mut f| f.read(&mut buf))
        .unwrap_or(0);
    String::from_utf8_lossy(&buf[..n]).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_metadata_with_defaults() {
        let head = "#!/bin/bash\n# @corely.title Limpar\n# @corely.icon 🧹\n# @corely.mode copy\n# @corely.argument pasta\n// @corely.description Faz coisas\n";
        let s = parse_metadata("limpar.sh", "/x/limpar.sh", head);
        assert_eq!(s.title, "Limpar");
        assert_eq!(s.icon.as_deref(), Some("🧹"));
        assert_eq!(s.mode, Mode::Copy);
        assert_eq!(s.argument.as_deref(), Some("pasta"));
        assert_eq!(s.description.as_deref(), Some("Faz coisas"));

        let bare = parse_metadata("limpar-downloads_velhos.py", "/x", "print(1)");
        assert_eq!(bare.title, "Limpar downloads velhos");
        assert_eq!(bare.mode, Mode::Silent);
        assert_eq!(bare.argument, None);
        assert_eq!(parse_metadata(".sh", "/x", "").title, ".sh");
    }

    #[test]
    fn metadata_only_from_comments() {
        let s = parse_metadata(
            "x.sh",
            "/x",
            "#!/bin/sh\necho '@corely.title Falso'\n# @corely.title Certo\n",
        );
        assert_eq!(s.title, "Certo");
    }
}
