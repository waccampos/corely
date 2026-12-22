//! Desktop notifications, straight through D-Bus.

use std::collections::HashMap;

use gio::glib::variant::{ToVariant, Variant};

const SERVICE: &str = "org.freedesktop.Notifications";
const PATH: &str = "/org/freedesktop/Notifications";
const CRITICAL: u8 = 2;
const NEVER_EXPIRES: i32 = 0;
const CALL_TIMEOUT_MS: i32 = 5000;

/// The body accepts a subset of HTML, so user text must be escaped.
fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

/// Shows an alert with sound that stays on screen until dismissed. Blocks
/// until the notification service answers.
pub fn alert(title: &str, body: &str) -> Result<(), String> {
    let hints: HashMap<&str, Variant> = HashMap::from([
        ("urgency", CRITICAL.to_variant()),
        ("sound-name", "alarm-clock-elapsed".to_variant()),
    ]);
    let params = (
        "Corely",
        0u32, // replaces no previous notification
        "corely",
        title,
        escape(body),
        Vec::<String>::new(),
        hints,
        NEVER_EXPIRES,
    )
        .to_variant();
    gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE)
        .and_then(|bus| {
            bus.call_sync(
                Some(SERVICE),
                PATH,
                SERVICE,
                "Notify",
                Some(&params),
                None,
                gio::DBusCallFlags::NONE,
                CALL_TIMEOUT_MS,
                gio::Cancellable::NONE,
            )
        })
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escapes_markup() {
        assert_eq!(escape("a <b> & c"), "a &lt;b&gt; &amp; c");
    }

    /// Shows a real notification: `cargo test --lib notification -- --ignored`.
    #[test]
    #[ignore]
    fn shows_a_real_notification() {
        alert("Teste do Corely", "Pode fechar: <teste> & fim").unwrap();
    }
}
