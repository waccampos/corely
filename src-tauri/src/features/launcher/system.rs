//! Power, session and volume commands.

use serde::Serialize;

pub const ID_PREFIX: &str = "system.";

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SystemCommand {
    pub id: String,
    pub name: String,
    pub exec: String,
    pub icon: Option<String>,
    pub description: Option<String>,
    pub keywords: Vec<String>,
    /// Destructive (power off, reboot…): the launcher asks before running it.
    pub confirm: bool,
}

fn command(id: &str, name: &str, exec: &str, keywords: &[&str], confirm: bool) -> SystemCommand {
    SystemCommand {
        id: format!("{ID_PREFIX}{id}"),
        name: name.into(),
        exec: exec.into(),
        icon: None,
        description: None,
        keywords: keywords.iter().map(|k| k.to_string()).collect(),
        confirm,
    }
}

/// Volume in steps of 10%; zero is "mute".
fn volume(percent: u8) -> SystemCommand {
    let name = match percent {
        0 => "Mutar volume".to_string(),
        p => format!("Mudar volume para {p}"),
    };
    command(
        &format!("volume.{percent}"),
        &name,
        &format!("pactl set-sink-volume @DEFAULT_SINK@ {percent}%"),
        &["volume", "som", "audio", "sound"],
        false,
    )
}

pub fn list() -> Vec<SystemCommand> {
    let mut commands = vec![
        command(
            "shutdown",
            "Desligar",
            "systemctl poweroff",
            &["shutdown", "power off", "desligar computador", "encerrar"],
            true,
        ),
        command(
            "reboot",
            "Reiniciar",
            "systemctl reboot",
            &["reboot", "restart", "reiniciar computador"],
            true,
        ),
        command(
            "suspend",
            "Suspender",
            "systemctl suspend",
            &["suspend", "sleep", "dormir", "hibernar"],
            true,
        ),
        command(
            "lock",
            "Bloquear tela",
            "loginctl lock-session",
            &["lock", "lock screen", "bloquear", "travar tela"],
            false,
        ),
    ];
    commands.extend((0..=100).step_by(10).map(volume));
    commands
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn destructive_system_commands_need_confirmation() {
        let cmds = list();
        let confirm = |id: &str| cmds.iter().find(|c| c.id == id).map(|c| c.confirm);
        assert_eq!(confirm("system.shutdown"), Some(true));
        assert_eq!(confirm("system.reboot"), Some(true));
        assert_eq!(confirm("system.suspend"), Some(true));
        assert_eq!(confirm("system.volume.50"), Some(false));
        assert_eq!(confirm("system.lock"), Some(false));
    }

    #[test]
    fn volume_goes_from_mute_to_full() {
        let volumes: Vec<SystemCommand> = list()
            .into_iter()
            .filter(|c| c.id.starts_with("system.volume."))
            .collect();
        assert_eq!(volumes.len(), 11);
        assert_eq!(volumes[0].name, "Mutar volume");
        assert_eq!(volumes[10].id, "system.volume.100");
        assert_eq!(volumes[10].exec, "pactl set-sink-volume @DEFAULT_SINK@ 100%");
    }
}
