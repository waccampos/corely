//! Clipboard history, secrets and pasting into other apps.

pub mod commands;
mod history;
mod monitor;
mod paste;
mod secret;
mod system;

pub use monitor::{set_paused, start as start_monitor};
