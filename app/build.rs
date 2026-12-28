fn main() {
    // Naming the commands makes each one need a permission; see `capabilities/` and `allow_server`.
    let commands = tauri_build::AppManifest::new().commands(&["state", "open_server", "forget_server", "start_here", "keep_running", "notify", "home", "lend", "set_lending"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands)).expect("tauri build");
}
