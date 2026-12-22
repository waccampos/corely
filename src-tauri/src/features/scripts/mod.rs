//! User scripts: executables in `~/.config/corely/scripts` that show up in
//! the launcher.

pub mod commands;
mod folder;
mod metadata;
mod runner;
#[cfg(test)]
mod test_support;
