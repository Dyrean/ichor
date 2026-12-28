// Bloodroam in a window of its own: a list of servers, and the one that is open.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod address;
mod here;

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::ipc::CapabilityBuilder;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, RunEvent, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use url::Url;

/// What the app remembers between starts. No keys: those stay with each server's page.
#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    servers: Vec<String>,
    /// The one to open at start.
    last: String,
    /// Where Bloodroam is on this computer.
    folder: String,
    keep_running: bool,
    pid: u32,
    /// Servers that may use this computer's models for this person's messages.
    lending: Vec<String>,
}
impl Default for Saved {
    fn default() -> Self {
        Saved { servers: vec![], last: String::new(), folder: String::new(), keep_running: true, pid: 0, lending: vec![] }
    }
}

struct App {
    saved: Mutex<Saved>,
    /// The server whose page is open, or empty for the app's own page.
    open: Mutex<String>,
    /// Said once on the app's own page, such as why the last server could not be opened.
    trouble: Mutex<String>,
    /// The program that lends models to the open server.
    lender: Mutex<Option<std::process::Child>>,
}

fn file(app: &AppHandle) -> PathBuf {
    app.path().app_config_dir().expect("a folder for settings").join("servers.json")
}
fn change(app: &AppHandle, with: impl FnOnce(&mut Saved)) -> Result<(), String> {
    let state = app.state::<App>();
    let mut saved = state.saved.lock().unwrap();
    with(&mut saved);
    let path = file(app);
    fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
    let new = path.with_extension("new");
    fs::write(&new, serde_json::to_string_pretty(&*saved).unwrap()).and_then(|()| fs::rename(new, path)).map_err(|e| e.to_string())
}
fn window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window("main").ok_or_else(|| "The window is gone.".into())
}

/// Lets one server's page show notifications and come back here. Nothing else, whatever that page does.
fn allow_server(app: &AppHandle, origin: &str) -> Result<(), String> {
    let name = format!("server-{}", origin.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect::<String>());
    app.add_capability(CapabilityBuilder::new(name).window("main").local(false).remote(format!("{origin}/*")).permission("allow-notify").permission("allow-home").permission("allow-lend")).map_err(|e| e.to_string())
}

fn show(app: &AppHandle, url: Url) -> Result<(), String> {
    let origin = address::origin(&url);
    stop_lending(app);
    allow_server(app, &origin)?;
    *app.state::<App>().open.lock().unwrap() = origin.clone();
    change(app, |s| {
        s.servers.retain(|x| *x != origin);
        s.servers.insert(0, origin.clone());
        s.last = origin;
    })?;
    window(app)?.navigate(url).map_err(|e| e.to_string())
}

#[derive(Serialize)]
struct Shown {
    #[serde(flatten)]
    saved: Saved,
    trouble: String,
    here: &'static str,
}

#[tauri::command]
fn state(app: State<App>) -> Shown {
    Shown { saved: app.saved.lock().unwrap().clone(), trouble: std::mem::take(&mut app.trouble.lock().unwrap()), here: here::ADDRESS }
}

#[tauri::command(async)]
fn open_server(app: AppHandle, address: String) -> Result<(), String> {
    let url = address::parse(&address)?;
    here::check(&address::origin(&url))?;
    show(&app, url)
}

#[tauri::command]
fn forget_server(app: AppHandle, address: String) -> Result<(), String> {
    change(&app, |s| {
        s.servers.retain(|x| *x != address);
        if s.last == address {
            s.last.clear();
        }
    })
}

#[tauri::command(async)]
fn start_here(app: AppHandle, folder: String) -> Result<(), String> {
    let folder = match folder.strip_prefix("~/") {
        Some(rest) => app.path().home_dir().map_err(|e| e.to_string())?.join(rest),
        None => PathBuf::from(folder.trim()),
    };
    let ours = app.state::<App>().saved.lock().unwrap().pid;
    let pid = here::start(&folder, ours)?;
    let link = here::link(&folder)?;
    change(&app, |s| {
        s.folder = folder.display().to_string();
        if let Some(pid) = pid {
            s.pid = pid;
        }
    })?;
    show(&app, address::parse(&link)?)
}

#[tauri::command]
fn keep_running(app: AppHandle, on: bool) -> Result<(), String> {
    change(&app, |s| s.keep_running = on)
}

/// Lets a server use this computer's models, or no longer. Only the app's own page can say so.
#[tauri::command]
fn set_lending(app: AppHandle, address: String, on: bool) -> Result<(), String> {
    change(&app, |s| {
        s.lending.retain(|x| *x != address);
        if on {
            s.lending.push(address);
        }
    })
}

/// The open server's page hands over its key, and lending starts if this person turned it on for that server.
#[tauri::command(async)]
fn lend(app: AppHandle, key: String) -> Result<bool, String> {
    let state = app.state::<App>();
    let origin = state.open.lock().unwrap().clone();
    let saved = state.saved.lock().unwrap().clone();
    if origin.is_empty() || !saved.lending.contains(&origin) || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return Ok(false);
    }
    let mut lender = state.lender.lock().unwrap();
    if lender.as_mut().is_some_and(|c| matches!(c.try_wait(), Ok(None))) {
        return Ok(true);
    }
    *lender = Some(here::lend(&PathBuf::from(saved.folder), &format!("{origin}/#token={key}"))?);
    Ok(true)
}

fn stop_lending(app: &AppHandle) {
    if let Some(mut child) = app.state::<App>().lender.lock().unwrap().take() {
        let _ = (child.kill(), child.wait());
    }
}

/// Goes back to the list of servers.
#[tauri::command]
fn home(app: AppHandle) -> Result<(), String> {
    stop_lending(&app);
    app.state::<App>().open.lock().unwrap().clear();
    change(&app, |s| s.last.clear())?;
    window(&app)?.navigate(own_page()).map_err(|e| e.to_string())
}

fn own_page() -> Url {
    Url::parse(if cfg!(windows) { "http://tauri.localhost/index.html" } else { "tauri://localhost/index.html" }).unwrap()
}

#[tauri::command]
fn notify(app: AppHandle, title: String, body: String, tag: String) {
    let cut = |s: String, most: usize| s.chars().take(most).collect::<String>();
    let mut note = notify_rust::Notification::new();
    note.appname("Bloodroam").summary(&cut(title, 120)).body(&cut(body, 400).replace('<', "‹"));
    #[cfg(target_os = "linux")]
    note.icon("bloodroam").action("default", "Open").hint(notify_rust::Hint::DesktopEntry("bloodroam".into()));
    // Showing it and waiting for a click both take time.
    std::thread::spawn(move || {
        let Ok(shown) = note.show() else { return };
        #[cfg(target_os = "linux")]
        shown.wait_for_action(|action| {
            if action == "default" {
                if let Ok(w) = window(&app) {
                    let _ = (w.unminimize(), w.show(), w.set_focus());
                    let _ = w.eval(format!("window.bloodroamApp?.clicked({})", serde_json::to_string(&tag).unwrap()));
                }
            }
        });
        #[cfg(not(target_os = "linux"))]
        let _ = (shown, app, tag);
    });
}

/// Given to a server's page: its notifications become the system's.
const IN_PAGE: &str = r#"(() => {
  if (!/^https?:$/.test(location.protocol)) return;
  const call = (name, args) => window.__TAURI_INTERNALS__.invoke(name, args);
  const shown = new Map();
  window.Notification = class {
    static permission = "granted";
    static requestPermission() { return Promise.resolve("granted"); }
    constructor(title, { body = "", tag = String(Math.random()) } = {}) {
      this.onclick = null;
      shown.set(tag, this);
      call("notify", { title: String(title), body: String(body), tag }).catch(console.error);
    }
    close() {}
  };
  window.bloodroamApp = { device: DEVICE, home: () => call("home"), lend: (key) => call("lend", { key }), clicked: (tag) => shown.get(tag)?.onclick?.() };
})();"#;

fn device() -> String {
    let name = fs::read_to_string("/etc/hostname").ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).or_else(|| std::env::var("COMPUTERNAME").ok());
    name.map_or_else(|| "Bloodroam app".into(), |n| format!("Bloodroam app on {n}"))
}

fn in_browser(url: &Url) {
    if matches!(url.scheme(), "http" | "https" | "mailto") {
        let _ = open::that_detached(url.as_str());
    }
}

fn build_window(app: &AppHandle) -> tauri::Result<()> {
    let going = app.clone();
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Bloodroam")
        .inner_size(1280.0, 840.0)
        .min_inner_size(360.0, 480.0)
        .initialization_script(IN_PAGE.replace("DEVICE", &serde_json::to_string(&device()).unwrap()))
        .on_navigation(move |url| {
            // Only this app's page and the open server show here. Everything else is for the browser.
            let own = url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost") || matches!(url.scheme(), "about" | "blob");
            if own || address::origin(url) == *going.state::<App>().open.lock().unwrap() {
                return true;
            }
            in_browser(url);
            false
        })
        .on_new_window(|url, _| {
            in_browser(&url);
            NewWindowResponse::Deny
        })
        .on_page_load(|window, page| {
            if page.event() == PageLoadEvent::Finished {
                let _ = window.set_title("Bloodroam");
            }
        })
        .build()?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Ok(w) = window(app) {
                let _ = (w.unminimize(), w.show(), w.set_focus());
            }
        }))
        .setup(|app| {
            let app = app.handle().clone();
            let saved: Saved = fs::read_to_string(file(&app)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
            let last = saved.last.clone();
            let folder = saved.folder.clone();
            app.manage(App { saved: Mutex::new(saved), open: Mutex::default(), trouble: Mutex::default(), lender: Mutex::default() });
            build_window(&app)?;
            if !last.is_empty() {
                // Checked first, because a page that can't load leaves nothing to press.
                std::thread::spawn(move || {
                    let opened = if last == here::ADDRESS && !folder.is_empty() { start_here(app.clone(), folder) } else { open_server(app.clone(), last.clone()) };
                    if let Err(why) = opened {
                        *app.state::<App>().trouble.lock().unwrap() = format!("{last}: {why}");
                        let _ = window(&app).map(|w| w.eval("window.refresh?.()"));
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![state, open_server, forget_server, start_here, keep_running, notify, home, lend, set_lending])
        .build(tauri::generate_context!())
        .expect("the app could not start")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                stop_lending(app);
                let saved = app.state::<App>().saved.lock().unwrap().clone();
                if !saved.keep_running && saved.pid != 0 {
                    here::stop(saved.pid, &PathBuf::from(saved.folder));
                }
            }
        });
}
