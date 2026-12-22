//! Desktop integration: our own window, the tray and X11. Never depends on `features`.

#[cfg(target_os = "linux")]
pub mod active_window;
pub mod geometry;
pub mod notification;
pub mod tray;
pub mod window;
#[cfg(target_os = "linux")]
pub mod x11;
