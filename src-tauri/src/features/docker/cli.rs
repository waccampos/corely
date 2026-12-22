//! Runs `docker` and explains its failures.

use std::io::ErrorKind;
use std::process::{Command, Stdio};

pub fn docker(args: &[&str]) -> Command {
    let mut cmd = Command::new("docker");
    cmd.args(args).stdin(Stdio::null());
    cmd
}

pub fn run(args: &[&str]) -> Result<String, String> {
    let out = docker(args).output().map_err(spawn_error)?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    } else {
        Err(explain(&String::from_utf8_lossy(&out.stderr)))
    }
}

pub fn spawn_error(e: std::io::Error) -> String {
    match e.kind() {
        ErrorKind::NotFound => "O Docker não está instalado.".into(),
        _ => format!("Falha ao executar o Docker: {e}"),
    }
}

pub fn explain(stderr: &str) -> String {
    let msg = stderr.trim();
    let lower = msg.to_lowercase();
    if lower.contains("permission denied") && lower.contains("docker") && lower.contains("sock") {
        return "Sem permissão para usar o Docker: adicione seu usuário ao grupo docker e entre de novo na sessão.".into();
    }
    if lower.contains("cannot connect to the docker daemon")
        || lower.contains("failed to connect to the docker api")
    {
        return "O Docker não está rodando.".into();
    }
    if lower.contains("no such container") {
        return "Esse container não existe mais.".into();
    }
    let detail = msg
        .lines()
        .next()
        .unwrap_or_default()
        .trim_start_matches("Error response from daemon: ");
    if detail.is_empty() {
        "O Docker falhou sem dizer o motivo.".into()
    } else {
        detail.into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explains_common_failures() {
        assert!(explain(
            "permission denied while trying to connect to the docker API at unix:///var/run/docker.sock"
        )
        .contains("permissão"));
        assert!(explain("Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?").contains("não está rodando"));
        assert!(explain("failed to connect to the docker API at unix:///x.sock").contains("não está rodando"));
        assert_eq!(
            explain("Error response from daemon: port is already allocated\nmore"),
            "port is already allocated"
        );
        assert!(!explain("  ").is_empty());
    }
}
