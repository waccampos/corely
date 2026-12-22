//! System-wide keyboard shortcuts, editable in Settings.

pub mod commands;
mod keys;
mod registry;
mod store;

pub use registry::init;
