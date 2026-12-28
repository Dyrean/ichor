//! Bloodroam on this computer: starting it, and signing this app in.
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

pub const ADDRESS: &str = "http://127.0.0.1:7777";

/// Whether a Bloodroam answers at `origin`, and if not, why.
pub fn check(origin: &str) -> Result<(), String> {
    version_at(origin).map(|_| ())
}

/// The version of the Bloodroam that answers at `origin`.
fn version_at(origin: &str) -> Result<String, String> {
    let agent = ureq::Agent::new_with_config(ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(8))).build());
    let mut answer = agent.get(format!("{origin}/api/health")).call().map_err(|e| match e {
        ureq::Error::StatusCode(_) => "Something else answers at that address, not Bloodroam.".to_string(),
        _ => "Nothing answers at that address. Is the server running, and are you on its network?".to_string(),
    })?;
    let health: serde_json::Value = answer.body_mut().read_json().unwrap_or_default();
    if health["engine"].as_str().is_some_and(|e| e.contains("pi-durable")) { Ok(health["version"].as_str().unwrap_or_default().into()) } else { Err("Something else answers at that address, not Bloodroam.".into()) }
}

/// The program in Bloodroam's folder, whether it was built there or unpacked.
pub fn program(folder: &Path) -> Option<PathBuf> {
    if !folder.join("engine/main.mjs").is_file() {
        return None;
    }
    ["bloodroam", "target/bloodroam"].iter().map(|p| folder.join(p)).find(|p| p.is_file())
}

/// Desktop programs don't get the PATH a terminal has, so Node.js is looked up the way a terminal would.
fn node() -> Option<PathBuf> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
    let mut child = Command::new(shell).args(["-lic", "command -v node"]).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()?;
    let started = Instant::now();
    while child.try_wait().ok()?.is_none() {
        if started.elapsed() > Duration::from_secs(6) {
            let _ = child.kill();
            return None;
        }
        std::thread::sleep(Duration::from_millis(30));
    }
    let mut out = String::new();
    child.stdout?.read_to_string(&mut out).ok()?;
    out.lines().rev().map(PathBuf::from).find(|p| p.is_absolute() && p.is_file())
}

/// Starts the server unless one runs already. Returns its process id when this started it. `ours` is the one an earlier
/// start returned: when Bloodroam was updated since, that one is replaced, as its page and program no longer fit.
pub fn start(folder: &Path, ours: u32) -> Result<Option<u32>, String> {
    let program = program(folder).ok_or("Bloodroam isn't in that folder. Choose the folder you built or unpacked it in.")?;
    if let Ok(running) = version_at(ADDRESS) {
        let said = Command::new(&program).arg("version").output().map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_default();
        if said.is_empty() || said == format!("bloodroam {running}") || !is_ours(ours, folder) {
            return Ok(None);
        }
        stop(ours, folder);
        let asked = Instant::now();
        while check(ADDRESS).is_ok() && asked.elapsed() < Duration::from_secs(8) {
            std::thread::sleep(Duration::from_millis(100));
        }
    }
    fs::create_dir_all(folder.join(".bloodroam")).map_err(|e| e.to_string())?;
    let log_path = folder.join(".bloodroam/server.log");
    let log = File::create(&log_path).map_err(|e| e.to_string())?;
    let mut command = Command::new(program);
    command.arg("serve").current_dir(folder).stdin(Stdio::null()).stderr(log.try_clone().map_err(|e| e.to_string())?).stdout(log);
    if let Some(node) = node() {
        let path = std::env::var("PATH").unwrap_or_default();
        command.arg("--node-bin").arg(&node).env("PATH", format!("{}:{path}", node.parent().unwrap_or(Path::new("/")).display()));
    }
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0); // closing the app doesn't end it by itself
    let mut child = command.spawn().map_err(|e| format!("Bloodroam could not be started: {e}"))?;
    let started = Instant::now();
    while started.elapsed() < Duration::from_secs(20) {
        if check(ADDRESS).is_ok() {
            return Ok(Some(child.id()));
        }
        if child.try_wait().map_err(|e| e.to_string())?.is_some() {
            let said = fs::read_to_string(&log_path).unwrap_or_default();
            return Err(format!("Bloodroam stopped right away: {}", said.trim().lines().last().unwrap_or("it didn't say why")));
        }
        std::thread::sleep(Duration::from_millis(120));
    }
    let _ = child.kill();
    Err("Bloodroam took too long to start.".into())
}

/// A link that signs this app in. Whoever can run the program in its folder owns it already.
pub fn link(folder: &Path) -> Result<String, String> {
    let program = program(folder).ok_or("Bloodroam isn't in that folder.")?;
    let out = Command::new(program).args(["link", "--url", ADDRESS]).current_dir(folder).stdin(Stdio::null()).output().map_err(|e| e.to_string())?;
    let said = String::from_utf8_lossy(&out.stdout);
    said.split_whitespace().find(|w| w.contains("#join=")).map(str::to_string).ok_or_else(|| "Bloodroam didn't give a sign-in link.".into())
}

/// Starts lending this computer's models to the server `link` leads to. It ends with the app.
pub fn lend(folder: &Path, link: &str) -> Result<std::process::Child, String> {
    let script = folder.join("engine/lend.mjs");
    if !script.is_file() {
        return Err("To use your own models, first say where Bloodroam is on this computer, under “Use this computer”.".into());
    }
    let node = node().unwrap_or_else(|| "node".into());
    let path = std::env::var("PATH").unwrap_or_default();
    // The link goes in the environment: arguments can be read by every user of this computer.
    Command::new(&node)
        .arg(script)
        .env("BLOODROAM_LINK", link)
        .env("PATH", format!("{}:{path}", node.parent().unwrap_or(Path::new("/")).display()))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "Node.js isn't installed on this computer.".to_string())
}

/// Whether `pid` is still the server this app started, and not something else that got its number.
fn is_ours(pid: u32, folder: &Path) -> bool {
    if pid == 0 {
        return false;
    }
    #[cfg(target_os = "linux")]
    {
        // An updated program's old file is gone, which Linux adds to the name.
        let exe = fs::read_link(format!("/proc/{pid}/exe")).map(|p| p.display().to_string()).unwrap_or_default();
        let own = program(folder).and_then(|p| p.canonicalize().ok()).map(|p| p.display().to_string());
        own.is_some_and(|own| exe.trim_end_matches(" (deleted)") == own)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = folder;
        true
    }
}

/// Ends the server this app started, if that process is still the same program.
pub fn stop(pid: u32, folder: &Path) {
    if !is_ours(pid, folder) {
        return;
    }
    #[cfg(unix)]
    let _ = Command::new("kill").arg(pid.to_string()).status();
}
