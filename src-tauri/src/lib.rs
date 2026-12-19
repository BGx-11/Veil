mod proxy;
mod db;

use proxy::{start_proxy, DownloadRegistry, PrivateClients};
use std::sync::Mutex;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use serde::Deserialize;
use tauri::{Emitter, Manager};

/// Privacy settings synced from the frontend
#[derive(Debug, Clone, Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrivacySettings {
    pub ad_blocker: bool,
    pub strip_referer: bool,
    pub block_cookies: bool,
    pub https_only: bool,
    #[serde(rename = "blockWebRTC")]
    pub block_webrtc: bool,
    pub canvas_noise: bool,
    pub normal_mode: bool,
}

impl Default for PrivacySettings {
    fn default() -> Self {
        Self {
            ad_blocker: true,
            strip_referer: true,
            block_cookies: false,
            https_only: false,
            block_webrtc: true,
            canvas_noise: true,
            normal_mode: false,
        }
    }
}

pub struct ProxyState {
    pub tor_enabled: Arc<Mutex<bool>>,
    pub tor_process: Mutex<Option<std::process::Child>>,
    pub tor_generation: AtomicU64,
    pub privacy_settings: Arc<Mutex<PrivacySettings>>,
    pub blocked_count: Arc<Mutex<u64>>,
    pub downloads: DownloadRegistry,
    pub private_clients: PrivateClients,
    pub private_owners: Mutex<std::collections::HashMap<String, Vec<String>>>,
}

#[tauri::command]
fn sync_privacy_settings(
    window: tauri::Window,
    state: tauri::State<ProxyState>,
    settings: PrivacySettings,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Change shared filters in the main window.".into());
    }
    *state.privacy_settings.lock().map_err(|_| "Filters unavailable")? = settings.clone();
    window.app_handle().emit("privacy-settings-changed", settings).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_privacy_settings(state: tauri::State<ProxyState>) -> Result<PrivacySettings, String> {
    state.privacy_settings.lock().map(|settings| settings.clone()).map_err(|_| "Filters unavailable".into())
}

#[tauri::command]
fn register_private_session(window: tauri::Window, state: tauri::State<ProxyState>, session: String) -> Result<(), String> {
    if !window.label().starts_with("incognito-") || session.len() > 64 || session.len() < 16 || !session.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-') {
        return Err("Invalid private session".into());
    }
    let mut owners = state.private_owners.lock().map_err(|_| "Private session state unavailable")?;
    let sessions = owners.entry(window.label().to_string()).or_default();
    if !sessions.contains(&session) { sessions.push(session); }
    Ok(())
}

#[tauri::command]
fn get_tor_enabled(state: tauri::State<ProxyState>) -> bool { *state.tor_enabled.lock().unwrap() }

#[tauri::command]
fn get_blocked_count(state: tauri::State<ProxyState>) -> u64 {
    *state.blocked_count.lock().unwrap()
}

#[tauri::command]
fn toggle_tor(state: tauri::State<ProxyState>, app_handle: tauri::AppHandle, enable: bool) -> Result<String, String> {
    let mut tor_enabled = state.tor_enabled.lock().unwrap();
    if *tor_enabled == enable {
        return Ok(if enable { "Tor already enabled".into() } else { "Tor already disabled".into() });
    }
    *tor_enabled = enable;
    let generation = state.tor_generation.fetch_add(1, Ordering::SeqCst) + 1;
    if enable {
        let app_clone = app_handle.clone();
        std::thread::spawn(move || {
            let tor_dir = std::env::temp_dir().join("veil-tor");
            let tor_exe = tor_dir.join("tor").join("tor.exe");
            
            if !tor_exe.exists() {
                let _ = app_clone.emit("tor-log", "Downloading Tor Expert Bundle...");
                let archive_path = tor_dir.join("tor.tar.gz");
                let _ = std::fs::create_dir_all(&tor_dir);
                
                let mut extract = false;
                if let Ok(resource_path) = app_clone.path().resolve("tor.tar.gz", tauri::path::BaseDirectory::Resource) {
                    if resource_path.exists() {
                        let _ = app_clone.emit("tor-log", "Using bundled Tor Expert Bundle...");
                        let _ = std::fs::copy(&resource_path, &archive_path);
                        extract = true;
                    }
                }
                
                if !extract {
                    let _ = app_clone.emit("tor-log", "Downloading Tor Expert Bundle...");
                    let url = "https://archive.torproject.org/tor-package-archive/torbrowser/13.5.3/tor-expert-bundle-windows-x86_64-13.5.3.tar.gz";
                    let status = std::process::Command::new("curl")
                        .args(["-s", "-L", url, "-o", archive_path.to_str().unwrap()])
                        .status();
                        
                    if let Ok(st) = status {
                        if st.success() { extract = true; }
                    }
                }
                
                if extract {
                    let _ = app_clone.emit("tor-log", "Extracting Tor (this may take a moment)...");
                    let _ = std::process::Command::new("tar")
                        .args(["-xf", archive_path.to_str().unwrap(), "-C", tor_dir.to_str().unwrap()])
                        .status();
                }
            }
            
            if tor_exe.exists() {
                let _ = app_clone.emit("tor-log", "Starting local Tor daemon...");
                let result = std::process::Command::new(&tor_exe)
                    .current_dir(&tor_dir)
                    .args([
                        "--DataDirectory",
                        tor_dir.join("data").to_str().unwrap(),
                        "--GeoIPFile",
                        tor_dir.join("data").join("geoip").to_str().unwrap(),
                        "--GeoIPv6File",
                        tor_dir.join("data").join("geoip6").to_str().unwrap(),
                    ])
                    .stdout(std::process::Stdio::piped())
                    .stderr(std::process::Stdio::null())
                    .spawn();
                let mut child = match result { Ok(child) => child, Err(_) => { let _ = app_clone.emit("tor-log", "Tor error: could not start Tor. Requests remain blocked."); return; } };

                let stdout = child.stdout.take().unwrap();
                
                // Store the child process so we can kill it later
                if let Some(state) = app_clone.try_state::<ProxyState>() {
                    let enabled = state.tor_enabled.lock().unwrap();
                    if !*enabled || state.tor_generation.load(Ordering::SeqCst) != generation { let _ = child.kill(); let _ = child.wait(); return; }
                    let mut proc = state.tor_process.lock().unwrap();
                    *proc = Some(child);
                } else {
                    let _ = child.kill(); let _ = child.wait(); return;
                }

                use std::io::{BufRead, BufReader};
                let reader = BufReader::new(stdout);
                for line in reader.lines() {
                    if let Ok(l) = line {
                        if l.contains("Bootstrapped") {
                            let parts: Vec<&str> = l.split("Bootstrapped").collect();
                            if parts.len() > 1 {
                                let _ = app_clone.emit("tor-log", format!("Bootstrapped{}", parts[1]));
                            }
                        }
                    }
                }
            } else {
                let _ = app_clone.emit("tor-log", "Tor error: setup failed. Requests remain blocked.");
            }
        });
        Ok("Tor enabled".into())
    } else {
        // Kill the Tor process if it exists
        let mut proc = state.tor_process.lock().unwrap();
        if let Some(mut child) = proc.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        let _ = app_handle.emit("tor-log", "Tor disconnected");
        Ok("Tor disabled".into())
    }
}

#[tauri::command]
fn maximize_window(window: tauri::Window) {
    if let Ok(is_maximized) = window.is_maximized() {
        if is_maximized {
            let _ = window.unmaximize();
        } else {
            let _ = window.maximize();
        }
    }
}

#[tauri::command]
fn minimize_window(window: tauri::Window) {
    let _ = window.minimize();
}

#[tauri::command]
fn close_window(window: tauri::Window) {
    let _ = window.close();
}

#[tauri::command]
async fn open_incognito_window(app_handle: tauri::AppHandle) -> Result<(), String> {
    use tauri::{WebviewWindowBuilder, WebviewUrl};
    
    let label = format!("incognito-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos());
    
    let _ = WebviewWindowBuilder::new(&app_handle, label, WebviewUrl::App("/browser/?incognito=true".into()))
        .title("Veil Browser - Incognito")
        .inner_size(1200.0, 800.0)
        .decorations(false)
        .incognito(true)
        .build()
        .map_err(|e| e.to_string())?;
        
    Ok(())
}

#[tauri::command]
async fn open_native_window(app_handle: tauri::AppHandle, state: tauri::State<'_, ProxyState>, url: String) -> Result<(), String> {
    use tauri::{WebviewWindowBuilder, WebviewUrl};
    if *state.tor_enabled.lock().map_err(|_| "Tor state unavailable")? { return Err("External windows bypass Tor and cannot be opened while Tor is enabled.".into()); }
    
    let label = format!("native-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs());
    
    let parsed_url = url.parse().map_err(|e: url::ParseError| e.to_string())?;
    
    let _ = WebviewWindowBuilder::new(&app_handle, label, WebviewUrl::External(parsed_url))
        .title("Veil - Secure Native Context")
        .inner_size(1000.0, 700.0)
        .build()
        .map_err(|e| e.to_string())?;
        
    Ok(())
}

#[tauri::command]
fn show_download(id: String, app: tauri::AppHandle) -> Result<(), String> {
    let file = app.state::<proxy::CompletedDownloads>().path(&id)?;
    if !file.is_file() {
        return Err("This download was moved or removed.".into());
    }
    #[cfg(windows)]
    std::process::Command::new("explorer.exe")
        .arg("/select,")
        .arg(file)
        .spawn()
        .map_err(|_| "Could not show the download in Explorer.")?;
    #[cfg(not(windows))]
    open::that(file.parent().ok_or("Invalid download directory.")?)
        .map_err(|_| "Could not show the download.")?;
    Ok(())
}

#[tauri::command]
fn forget_downloads(app: tauri::AppHandle, ids: Vec<String>) -> Result<(), String> {
    app.state::<proxy::CompletedDownloads>().forget(&ids)
}

#[tauri::command]
fn pause_download(state: tauri::State<ProxyState>, id: String) -> Result<String, String> {
    let registry = state.downloads.lock().map_err(|_| "Download state unavailable")?;
    let control = registry.get(&id).ok_or("Download is no longer active")?;
    control.paused.store(true, Ordering::SeqCst);
    Ok("paused".into())
}

#[tauri::command]
fn resume_download(state: tauri::State<ProxyState>, id: String) -> Result<String, String> {
    let registry = state.downloads.lock().map_err(|_| "Download state unavailable")?;
    let control = registry.get(&id).ok_or("Download is no longer active")?;
    control.paused.store(false, Ordering::SeqCst);
    Ok("resumed".into())
}

#[tauri::command]
fn cancel_download(state: tauri::State<ProxyState>, id: String) -> Result<String, String> {
    let registry = state.downloads.lock().map_err(|_| "Download state unavailable")?;
    let control = registry.get(&id).ok_or("Download is no longer active")?;
    control.cancelled.store(true, Ordering::SeqCst);
    Ok("cancelling".into())
}

#[tauri::command]
async fn sync_data(_encrypted_payload: String, _device_id: String) -> Result<String, String> {
    Err("Sync is not available in this version.".into())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let tor_state = Arc::new(Mutex::new(false));
    let privacy_settings = Arc::new(Mutex::new(PrivacySettings::default()));
    let blocked_count = Arc::new(Mutex::new(0u64));
    let downloads: DownloadRegistry = Arc::new(Mutex::new(std::collections::HashMap::new()));
    let private_clients: PrivateClients = Arc::new(Mutex::new(std::collections::HashMap::new()));
    
    tauri::Builder::default()
        .manage(proxy::CompletedDownloads::default())
        .manage(ProxyState {
            tor_enabled: tor_state.clone(),
            tor_process: Mutex::new(None),
            tor_generation: AtomicU64::new(0),
            privacy_settings: privacy_settings.clone(),
            blocked_count: blocked_count.clone(),
            downloads: downloads.clone(),
            private_clients: private_clients.clone(),
            private_owners: Mutex::new(std::collections::HashMap::new()),
        })
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                let state = window.state::<ProxyState>();
                let sessions = state.private_owners.lock().ok().and_then(|mut owners| owners.remove(window.label())).unwrap_or_default();
                if let Ok(mut clients) = state.private_clients.lock() { for session in sessions { clients.remove(&session); } };
            }
        })
        .setup(move |app| {
            let app_handle = app.handle().clone();
            
            // Initialize SQLite DB
            if let Ok(conn) = db::init_db(&app_handle) {
                app.manage(conn);
            } else {
                eprintln!("Failed to initialize history database.");
            }
            
            // Reserve the app's proxy port before opening the browser UI. A failed bind
            // must not leave the webview pointing at a different local process.
            let listener = std::net::TcpListener::bind(("127.0.0.1", 8181))?;
            listener.set_nonblocking(true)?;
            tauri::async_runtime::spawn(async move {
                let server = start_proxy(listener, tor_state, privacy_settings, blocked_count, app_handle.clone(), downloads, private_clients).await;
                if let Err(error) = server {
                    eprintln!("Veil could not keep its local service running: {error}");
                    let _ = app_handle.emit("service-unavailable", ());
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            sync_privacy_settings,
            get_privacy_settings,
            get_blocked_count,
            get_tor_enabled,
            register_private_session,
            toggle_tor,
            maximize_window,
            minimize_window,
            close_window,
            show_download,
            forget_downloads,
            open_incognito_window,
            open_native_window,
            pause_download,
            resume_download,
            cancel_download,
            sync_data,
            db::add_history,
            db::set_history_title,
            db::get_history,
            db::clear_history
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
