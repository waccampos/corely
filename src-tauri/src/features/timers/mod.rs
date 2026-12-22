//! Timers and reminders. They live here, not in the window, so they keep
//! counting while Corely is hidden, and on disk, so they survive a restart.

pub mod commands;
mod scheduler;
mod store;
mod timer;

pub use scheduler::start;
