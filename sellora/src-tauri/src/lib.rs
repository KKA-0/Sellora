mod updater;

use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Manager, RunEvent};

struct SidecarState(Mutex<Option<Child>>);

fn is_api_running() -> bool {
    let addr: SocketAddr = "127.0.0.1:8000".parse().expect("valid socket addr");
    TcpStream::connect_timeout(&addr, Duration::from_millis(150)).is_ok()
}

fn resolve_sidecar_path(app: &tauri::App, sidecar_name: &str) -> Option<PathBuf> {
    if let Ok(resource_dir) = app.path().resource_dir() {
        let bundled = resource_dir
            .join("binaries")
            .join("sellora-api")
            .join(sidecar_name);
        if bundled.exists() {
            return Some(bundled);
        }
        let bundled_flat = resource_dir.join("sellora-api").join(sidecar_name);
        if bundled_flat.exists() {
            return Some(bundled_flat);
        }
    }

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            let onedir_sibling = exe_dir.join("sellora-api").join(sidecar_name);
            if onedir_sibling.exists() {
                return Some(onedir_sibling);
            }
            let onefile_sibling = exe_dir.join(sidecar_name);
            if onefile_sibling.exists() {
                return Some(onefile_sibling);
            }
        }
    }

    None
}

fn spawn_api_sidecar(app: &tauri::App) -> Option<Child> {
    if is_api_running() {
        return None;
    }

    #[cfg(target_os = "windows")]
    let sidecar_name = "sellora-api.exe";
    #[cfg(not(target_os = "windows"))]
    let sidecar_name = "sellora-api";

    let Some(sidecar_path) = resolve_sidecar_path(app, sidecar_name) else {
        eprintln!("Sellora API sidecar ({sidecar_name}) not found; skipping auto-launch.");
        return None;
    };

    let mut cmd = Command::new(&sidecar_path);
    cmd.stdout(Stdio::null()).stderr(Stdio::null());

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    match cmd.spawn() {
        Ok(child) => Some(child),
        Err(err) => {
            eprintln!("Failed to launch Sellora API sidecar: {err}");
            None
        }
    }
}

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

fn unique_download_path(dir: &Path, filename: &str) -> PathBuf {
    let candidate = dir.join(filename);
    if !candidate.exists() {
        return candidate;
    }

    let path = Path::new(filename);
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("download");
    let ext = path.extension().and_then(|e| e.to_str());

    for idx in 1..1000 {
        let numbered = match ext {
            Some(e) if !e.is_empty() => format!("{stem} ({idx}).{e}"),
            _ => format!("{stem} ({idx})"),
        };
        let next = dir.join(numbered);
        if !next.exists() {
            return next;
        }
    }

    candidate
}

#[tauri::command]
fn save_download_file(
    app: tauri::AppHandle,
    filename: String,
    content: String,
) -> Result<String, String> {
    let safe_name = Path::new(&filename)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty())
        .ok_or_else(|| "Invalid filename".to_string())?;

    let downloads_dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().home_dir().map(|h| h.join("Downloads")))
        .map_err(|e| format!("Could not resolve Downloads directory: {e}"))?;

    std::fs::create_dir_all(&downloads_dir)
        .map_err(|e| format!("Failed to create Downloads directory: {e}"))?;

    let target_path = unique_download_path(&downloads_dir, safe_name);
    std::fs::write(&target_path, content)
        .map_err(|e| format!("Failed to save file: {e}"))?;

    Ok(target_path.to_string_lossy().to_string())
}

#[tauri::command]
async fn pick_packaging_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;

    let folder = tauri::async_runtime::spawn_blocking(move || {
        app.dialog().file().blocking_pick_folder()
    })
    .await
    .map_err(|e| format!("Failed to open folder picker: {e}"))?;

    Ok(folder.map(|p| p.to_string()))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(SidecarState(Mutex::new(None)))
        .setup(|app| {
            if let Some(child) = spawn_api_sidecar(app) {
                let state = app.state::<SidecarState>();
                if let Ok(mut guard) = state.0.lock() {
                    *guard = Some(child);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            save_download_file,
            updater::get_app_version,
            updater::check_for_update,
            updater::download_and_install_update,
            updater::exit_app,
            pick_packaging_folder
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<SidecarState>();
            if let Ok(mut guard) = state.0.lock() {
                if let Some(mut child) = guard.take() {
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
        }
    });
}
