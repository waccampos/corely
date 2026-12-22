//! Lists and controls Docker containers through the `docker` command, so it
//! follows the user's context, host and permissions.

mod cli;
pub mod commands;
mod container;
mod logs;
