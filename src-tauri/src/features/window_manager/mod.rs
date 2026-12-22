//! Snaps the window that was active before the launcher opened to halves,
//! quarters, maximized or centered. X11 only.

#[cfg(target_os = "linux")]
mod arrange;
pub mod commands;
mod geometry;
