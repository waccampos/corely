//! Listing containers and changing their state.

use serde::{Deserialize, Serialize};

use super::cli::run;

/// One JSON object per line, with only what is used.
const FORMAT: &str = r#"{"id":{{json .ID}},"name":{{json .Names}},"image":{{json .Image}},"state":{{json .State}},"status":{{json .Status}},"ports":{{json .Ports}},"project":{{json (.Label "com.docker.compose.project")}}}"#;

#[derive(Deserialize)]
struct Row {
    id: String,
    name: String,
    image: String,
    state: String,
    status: String,
    ports: String,
    project: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Container {
    pub id: String,
    pub name: String,
    pub image: String,
    /// "running", "exited", "paused", "created", "restarting"…
    pub state: String,
    /// Exit code of a stopped container.
    pub exit_code: Option<i32>,
    /// Ports reachable from the host.
    pub ports: Vec<String>,
    /// Compose project.
    pub project: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Start,
    Stop,
    Restart,
    Unpause,
}

impl Action {
    fn verb(self) -> &'static str {
        match self {
            Action::Start => "start",
            Action::Stop => "stop",
            Action::Restart => "restart",
            Action::Unpause => "unpause",
        }
    }
}

/// "0.0.0.0:5672->5672/tcp, [::]:5672->5672/tcp, 9000/tcp" → ["5672"].
fn host_ports(ports: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for mapping in ports.split(", ") {
        let Some((host, _)) = mapping.split_once("->") else {
            continue;
        };
        let port = host.rsplit(':').next().unwrap_or(host).to_string();
        if !out.contains(&port) {
            out.push(port);
        }
    }
    out
}

/// "Exited (137) 2 days ago" → 137.
fn exit_code(status: &str) -> Option<i32> {
    status.strip_prefix("Exited (")?.split_once(')')?.0.parse().ok()
}

fn parse(output: &str) -> Vec<Container> {
    let mut list: Vec<Container> = output
        .lines()
        .filter_map(|line| serde_json::from_str::<Row>(line).ok())
        .map(|r| Container {
            exit_code: exit_code(&r.status),
            ports: host_ports(&r.ports),
            project: (!r.project.is_empty()).then_some(r.project),
            id: r.id,
            name: r.name,
            image: r.image,
            state: r.state,
        })
        .collect();
    // Never by state: a row must not move when its container starts or stops.
    list.sort_by(|a, b| (&a.project, &a.name).cmp(&(&b.project, &b.name)));
    list
}

pub fn list() -> Result<Vec<Container>, String> {
    run(&["ps", "--all", "--format", FORMAT]).map(|out| parse(&out))
}

/// Ids are hexadecimal, so they can never be read as an option.
pub fn check_id(id: &str) -> Result<(), String> {
    if (12..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(())
    } else {
        Err("Container inválido.".into())
    }
}

pub fn apply(id: &str, action: Action) -> Result<(), String> {
    check_id(id)?;
    run(&[action.verb(), id]).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_sorts_by_project_and_name() {
        let out = r#"{"id":"aaaaaaaaaaaa","name":"web","image":"nginx","state":"running","status":"Up 2 hours","ports":"0.0.0.0:80->80/tcp","project":"loja"}
{"id":"bbbbbbbbbbbb","name":"db","image":"postgres:17","state":"exited","status":"Exited (137) 2 days ago","ports":"","project":"loja"}
not json
{"id":"cccccccccccc","name":"solo","image":"redis","state":"created","status":"Created","ports":"","project":""}"#;
        let list = parse(out);
        let names: Vec<&str> = list.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, vec!["solo", "db", "web"]);
        assert_eq!(list[0].project, None);
        assert_eq!(list[1].exit_code, Some(137));
        assert_eq!(list[2].ports, vec!["80"]);
    }

    #[test]
    fn keeps_only_ports_published_on_the_host() {
        assert_eq!(
            host_ports(
                "0.0.0.0:5672->5672/tcp, [::]:5672->5672/tcp, 9000/tcp, 127.0.0.1:8000-8001->80-81/tcp"
            ),
            vec!["5672", "8000-8001"]
        );
        assert!(host_ports("").is_empty());
    }

    #[test]
    fn refuses_ids_that_could_be_options() {
        assert!(check_id("633d79d71cf5").is_ok());
        for id in ["", "--help", "abc", "633d79d71cf5; ls", "zzzzzzzzzzzz"] {
            assert!(check_id(id).is_err(), "{id}");
        }
    }

    /// Uses a container of its own on the real Docker:
    /// `cargo test --lib docker -- --ignored`.
    #[test]
    #[ignore]
    fn controls_a_real_container() {
        let name = format!("corely-test-{}", std::process::id());
        let script = "echo out; echo err >&2; exec sleep 60";
        let args = [
            "run",
            "-d",
            "--init",
            "--pull",
            "never",
            "--name",
            &name,
            "--entrypoint",
            "sh",
            "redis:7-alpine",
            "-c",
            script,
        ];
        run(&args).unwrap();
        let find = || list().unwrap().into_iter().find(|c| c.name == name).unwrap();
        let result = std::panic::catch_unwind(|| {
            let c = find();
            assert_eq!(c.state, "running");
            std::thread::sleep(std::time::Duration::from_millis(500));
            let logs = super::super::logs::read(&c.id).unwrap();
            assert!(logs.contains("out") && logs.contains("err"), "{logs}");
            apply(&c.id, Action::Stop).unwrap();
            assert_eq!(find().state, "exited");
            assert!(find().exit_code.is_some());
            apply(&c.id, Action::Start).unwrap();
            assert_eq!(find().state, "running");
        });
        run(&["rm", "-f", "-v", &name]).unwrap();
        assert!(result.is_ok());
    }
}
