use axum::{
    extract::{Query, Extension},
    http::{StatusCode, HeaderMap, Uri, Method},
    body::Bytes,
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use reqwest::Client;
use serde::{Deserialize, Serialize};

use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::collections::HashMap;
use std::path::PathBuf;
use url::Url;
use tauri::{AppHandle, Emitter, Manager};
use tokio::fs::OpenOptions;
use tokio::io::AsyncWriteExt;
use futures_util::StreamExt;
use adblock::engine::Engine;
use adblock::lists::ParseOptions;

use crate::PrivacySettings;

#[derive(Deserialize)]
pub struct ProxyQuery {
    url: String,
    #[serde(default)]
    raw: Option<bool>,
    #[serde(default)]
    incognito: Option<bool>,
    #[serde(default)]
    session: Option<String>,
}

#[derive(Serialize)]
pub struct ReadabilityResponse {
    title: String,
    content: String,
    #[serde(rename = "siteName")]
    site_name: String,
    #[serde(rename = "readingTime")]
    reading_time: u32,
    #[serde(rename = "wordCount")]
    word_count: usize,
}

/// Shared proxy context
#[derive(Clone)]
pub struct ProxyContext {
    pub tor_state: Arc<Mutex<bool>>,
    pub privacy: Arc<Mutex<PrivacySettings>>,
    pub blocked_count: Arc<Mutex<u64>>,
    pub blocklist: Arc<Engine>,
    pub app_handle: AppHandle,
    pub referer_map: Arc<Mutex<std::collections::HashMap<String, (String, bool, Option<String>)>>>,
    pub private_clients: PrivateClients,
    pub client_normal: Client,
    pub client_tor: Option<Client>,
    pub downloads: DownloadRegistry,
}

#[derive(Default)]
pub struct DownloadControl { pub paused: AtomicBool, pub cancelled: AtomicBool }
pub type PrivateClients = Arc<Mutex<HashMap<String, (Client, Option<Client>)>>>;
pub type DownloadRegistry = Arc<Mutex<HashMap<String, Arc<DownloadControl>>>>;
// Only the download worker gets to associate an id with a local file.
#[derive(Default)]
pub struct CompletedDownloads(Mutex<HashMap<String, PathBuf>>);

impl CompletedDownloads {
    pub fn path(&self, id: &str) -> Result<PathBuf, String> {
        self.0.lock().map_err(|_| "Download state unavailable.")?
            .get(id).cloned().ok_or_else(|| "Unknown download.".to_owned())
    }

    pub fn forget(&self, ids: &[String]) -> Result<(), String> {
        let mut finished = self.0.lock().map_err(|_| "Download state unavailable.")?;
        for id in ids {
            finished.remove(id);
        }
        Ok(())
    }

    fn record(&self, id: &str, file: &std::path::Path) {
        if let Ok(mut finished) = self.0.lock() {
            finished.insert(id.to_owned(), file.to_owned());
        }
    }
}

static DOWNLOAD_SEQUENCE: AtomicU64 = AtomicU64::new(0);

#[derive(Serialize, Clone)]
pub struct DownloadEvent {
    pub id: String,
    pub filename: String,
    pub url: String,
    pub total_bytes: u64,
}

#[derive(Serialize, Clone)]
pub struct DownloadProgress {
    pub id: String,
    pub received_bytes: u64,
    pub state: String,
}

fn safe_download_name(input: &str) -> String {
    let last = input.rsplit(['/', '\\']).next().unwrap_or("");
    let cleaned: String = last.chars().filter(|c| !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*')).take(180).collect();
    let cleaned = cleaned.trim().trim_matches('.').trim();
    let stem = cleaned.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6" | "COM7" | "COM8" | "COM9" | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6" | "LPT7" | "LPT8" | "LPT9");
    if cleaned.is_empty() || reserved { "downloaded_file".to_string() } else { cleaned.to_string() }
}

fn download_owner(
    private: bool,
    session: Option<&str>,
    owners: &std::collections::HashMap<String, Vec<String>>,
) -> Option<String> {
    if !private {
        return Some("main".into());
    }
    let session = session?;
    owners.iter().find_map(|(label, sessions)| {
        sessions.iter().any(|id| id == session).then(|| label.clone())
    })
}

fn handle_download(res: reqwest::Response, app_handle: AppHandle, target_url: String, downloads: DownloadRegistry, owner: String) {
    let id = format!("{}-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis(), DOWNLOAD_SEQUENCE.fetch_add(1, Ordering::Relaxed));
    
    let mut filename = "downloaded_file".to_string();
    if let Some(cd) = res.headers().get("content-disposition").and_then(|v| v.to_str().ok()) {
        if let Some(idx) = cd.find("filename=") {
            let part = &cd[idx + 9..];
            let part = part.trim_matches(|c| c == '"' || c == '\'');
            let name = part.split(';').next().unwrap_or(part);
            filename = name.to_string();
        }
    } else if let Ok(url) = Url::parse(&target_url) {
        if let Some(segments) = url.path_segments() {
            if let Some(last) = segments.last() {
                if !last.is_empty() {
                    filename = last.to_string();
                }
            }
        }
    }
    
    let filename = safe_download_name(&filename);
    let total_bytes = res.content_length().unwrap_or(0);
    let control = Arc::new(DownloadControl::default());
    if let Ok(mut registry) = downloads.lock() { registry.insert(id.clone(), control.clone()); }
    else { return; }
    
    let _ = app_handle.emit_to(owner.as_str(), "download-started", DownloadEvent {
        id: id.clone(),
        filename: filename.clone(),
        url: target_url.clone(),
        total_bytes,
    });
    
    tokio::spawn(async move {
        let download_dir = dirs::download_dir();
        let mut opened = None;
        for index in 0..1000 {
            let Some(download_dir) = &download_dir else { break };
            let name = if index == 0 { filename.clone() } else {
                let path = std::path::Path::new(&filename);
                let stem = path.file_stem().and_then(|x| x.to_str()).unwrap_or("downloaded_file");
                match path.extension().and_then(|x| x.to_str()) { Some(ext) => format!("{} ({}).{}", stem, index, ext), None => format!("{} ({})", stem, index) }
            };
            let path = download_dir.join(name);
            match OpenOptions::new().write(true).create_new(true).open(&path).await {
                Ok(file) => { opened = Some((path, file)); break; }
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(_) => break,
            }
        }
        let (save_path, mut file) = match opened {
            Some(value) => value,
            None => {
                let _ = app_handle.emit_to(owner.as_str(), "download-progress", DownloadProgress { id: id.clone(), received_bytes: 0, state: "interrupted".into() });
                if let Ok(mut registry) = downloads.lock() { registry.remove(&id); }
                return;
            }
        };
        
        let mut stream = res.bytes_stream();
        let mut received_bytes = 0u64;
        let mut last_emit = std::time::Instant::now();
        
        let mut outcome = "completed";
        loop {
            if control.cancelled.load(Ordering::SeqCst) { outcome = "cancelled"; break; }
            if control.paused.load(Ordering::SeqCst) { tokio::time::sleep(std::time::Duration::from_millis(100)).await; continue; }
            let chunk = tokio::select! { chunk = stream.next() => chunk, _ = tokio::time::sleep(std::time::Duration::from_millis(100)) => continue };
            match chunk {
                Some(Ok(bytes)) => { if file.write_all(&bytes).await.is_err() { outcome="interrupted"; break; } received_bytes += bytes.len() as u64; }
                Some(Err(_)) => { outcome="interrupted"; break; }
                None => break,
            }
            if last_emit.elapsed().as_millis() > 500 {
                let _ = app_handle.emit_to(owner.as_str(), "download-progress", DownloadProgress { id: id.clone(), received_bytes, state: "progressing".into() });
                last_emit = std::time::Instant::now();
            }
        }
        if outcome == "completed" && (file.flush().await.is_err() || (total_bytes > 0 && received_bytes != total_bytes)) { outcome = "interrupted"; }
        drop(file);
        if outcome == "completed" {
            app_handle.state::<CompletedDownloads>().record(&id, &save_path);
        } else {
            let _ = tokio::fs::remove_file(&save_path).await;
        }
        let _ = app_handle.emit_to(owner.as_str(), "download-progress", DownloadProgress {
            id: id.clone(),
            received_bytes,
            state: outcome.to_string(),

        });
        if let Ok(mut registry) = downloads.lock() { registry.remove(&id); }
    });
}

/// Build the ad/tracker blocklist from embedded domains
fn build_blocklist() -> Engine {
    // Curated list of ~2500 most common ad/tracker domains
    // Sources: Peter Lowe's list, StevenBlack/hosts (condensed)
    let domains = include_str!("blocklist.txt");
    let rules: Vec<String> = domains
        .lines()
        .filter(|l| !l.is_empty() && !l.starts_with('#') && *l != "0.0.0.0")
        .map(|l| format!("||{}^", l.trim().to_lowercase()))
        .collect();
    
    let engine = Engine::from_rules(&rules, ParseOptions::default());
    engine
}

use adblock::request::Request;

/// Check if a URL's domain matches any blocked domain
fn is_blocked(url_str: &str, blocklist: &Engine) -> bool {
    if let Ok(req) = Request::new(url_str, "", "") {
        let check = blocklist.check_network_request(&req);
        check.matched
    } else {
        false
    }
}

/// JavaScript to inject for WebRTC leak protection
const WEBRTC_BLOCK_SCRIPT: &str = r#"<script>
(function(){
  // Block WebRTC IP leak by neutering RTCPeerConnection
  if(window.RTCPeerConnection){
    const orig=window.RTCPeerConnection;
    window.RTCPeerConnection=function(cfg,cons){
      if(cfg&&cfg.iceServers){cfg.iceServers=[];}
      return new orig(cfg,cons);
    };
    window.RTCPeerConnection.prototype=orig.prototype;
  }
  if(window.webkitRTCPeerConnection){window.webkitRTCPeerConnection=window.RTCPeerConnection;}
  if(window.mozRTCPeerConnection){window.mozRTCPeerConnection=window.RTCPeerConnection;}
  // Also block enumerateDevices to prevent fingerprinting
  if(navigator.mediaDevices&&navigator.mediaDevices.enumerateDevices){
    navigator.mediaDevices.enumerateDevices=function(){return Promise.resolve([]);};
  }
})();
</script>"#;

/// JavaScript to inject for canvas fingerprint noise
const CANVAS_NOISE_SCRIPT: &str = r#"<script>
(function(){
  // Add random noise to canvas fingerprinting methods
  const origToDataURL=HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL=function(type){
    const ctx=this.getContext('2d');
    if(ctx){
      const imageData=ctx.getImageData(0,0,this.width,this.height);
      for(let i=0;i<imageData.data.length;i+=4){
        imageData.data[i]^=(Math.random()*2)|0;
      }
      ctx.putImageData(imageData,0,0);
    }
    return origToDataURL.apply(this,arguments);
  };
  const origGetImageData=CanvasRenderingContext2D.prototype.getImageData;
  CanvasRenderingContext2D.prototype.getImageData=function(){
    const data=origGetImageData.apply(this,arguments);
    for(let i=0;i<data.data.length;i+=4){
      data.data[i]^=(Math.random()*2)|0;
    }
    return data;
  };
  // WebGL fingerprinting protection
  const getParam=WebGLRenderingContext.prototype.getParameter;
  WebGLRenderingContext.prototype.getParameter=function(p){
    if(p===37445)return'Veil Browser';
    if(p===37446)return'Veil Graphics';
    return getParam.apply(this,arguments);
  };
  // AudioContext fingerprint protection
  const audioCtx=window.AudioContext||window.webkitAudioContext;
  if(audioCtx){
    const origCreateOscillator=audioCtx.prototype.createOscillator;
    audioCtx.prototype.createOscillator=function(){
      const osc=origCreateOscillator.apply(this,arguments);
      const origStart=osc.start;
      osc.start=function(){
        osc.frequency.value+=(Math.random()*0.0001);
        return origStart.apply(this,arguments);
      };
      return osc;
    };
  }
})();
</script>"#;

pub async fn start_proxy(
    listener: std::net::TcpListener,
    tor_state: Arc<Mutex<bool>>,
    privacy: Arc<Mutex<PrivacySettings>>,
    blocked_count: Arc<Mutex<u64>>,
    app_handle: AppHandle,
    downloads: DownloadRegistry,
    private_clients: PrivateClients,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let blocklist = Arc::new(build_blocklist());
    let referer_map = Arc::new(Mutex::new(std::collections::HashMap::new()));
    
    let default_headers = {
        let mut headers = reqwest::header::HeaderMap::new();
        headers.insert(reqwest::header::ACCEPT, "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8".parse().unwrap());
        headers.insert(reqwest::header::ACCEPT_LANGUAGE, "en-US,en;q=0.5".parse().unwrap());
        headers.insert(reqwest::header::UPGRADE_INSECURE_REQUESTS, "1".parse().unwrap());
        headers
    };

    let user_agent = concat!("Veil/", env!("CARGO_PKG_VERSION"));

    let client_normal = Client::builder().no_proxy().dns_resolver(Arc::new(PublicDnsResolver)).redirect(redirect_policy()).default_headers(default_headers.clone()).user_agent(user_agent).build()?;
    // A Tor setup failure must never silently select a direct client.
    let client_tor = reqwest::Proxy::all("socks5h://127.0.0.1:9050").ok().and_then(|proxy| Client::builder().redirect(redirect_policy()).proxy(proxy).default_headers(default_headers.clone()).user_agent(user_agent).build().ok());

    let ctx = ProxyContext { tor_state, privacy, blocked_count, blocklist, app_handle, referer_map, private_clients, client_normal, client_tor, downloads };

    let app = Router::new()
        .route("/proxy", get(handle_proxy).post(handle_proxy).options(handle_options))
        .route("/readability", get(handle_readability).options(handle_options))
        .route("/ac", get(handle_autocomplete).options(handle_options))
        .fallback(axum::routing::any(handle_fallback))
        .layer(Extension(ctx));
        
    let listener = tokio::net::TcpListener::from_std(listener)?;
    println!("Proxy listening on 127.0.0.1:8181");
    axum::serve(listener, app).await?;
    Ok(())
}

async fn handle_options() -> impl axum::response::IntoResponse {
    axum::response::Response::builder()
        .status(StatusCode::OK)
        .header("Access-Control-Allow-Origin", "*")
        .header("Access-Control-Allow-Methods", "GET, OPTIONS, POST")
        .header("Access-Control-Allow-Headers", "*")
        .body(axum::body::Body::empty())
        .unwrap()
}

fn build_client(ctx: &ProxyContext, is_incognito: bool, session: Option<&str>) -> Option<Client> {
    let tor_enabled = *ctx.tor_state.lock().ok()?;
    if !is_incognito { return if tor_enabled { ctx.client_tor.clone() } else { Some(ctx.client_normal.clone()) }; }
    let session = session.filter(|id| id.len() >= 16 && id.len() <= 64 && id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-'))?;
    let mut clients = ctx.private_clients.lock().ok()?;
    let pair = clients.entry(session.to_string()).or_insert_with(|| {
        let jar = Arc::new(reqwest::cookie::Jar::default());
        let direct = Client::builder().no_proxy().dns_resolver(Arc::new(PublicDnsResolver)).redirect(redirect_policy()).cookie_provider(jar.clone()).build().expect("private HTTP client");
        let tor = reqwest::Proxy::all("socks5h://127.0.0.1:9050").ok().and_then(|proxy| Client::builder().redirect(redirect_policy()).cookie_provider(jar).proxy(proxy).build().ok());
        (direct, tor)
    });
    if tor_enabled { pair.1.clone() } else { Some(pair.0.clone()) }
}

fn tor_unavailable() -> Response {
    Response::builder().status(StatusCode::SERVICE_UNAVAILABLE)
        .header("Access-Control-Allow-Origin", "*")
        .body(axum::body::Body::from("Tor is unavailable; the request was not sent directly."))
        .unwrap()
}

/// Apply HTTPS-only upgrade to URL
fn maybe_upgrade_https(url: &str, settings: &PrivacySettings) -> String {
    if settings.https_only && url.starts_with("http://") {
        url.replacen("http://", "https://", 1)
    } else {
        url.to_string()
    }
}

fn trusted_local_origin(value: &str) -> bool {
    let Ok(url) = Url::parse(value) else { return false; };
    match (url.scheme(), url.host_str(), url.port_or_known_default()) {
        ("tauri", Some("localhost"), _) => true,
        ("http" | "https", Some("tauri.localhost"), _) => true,
        ("http", Some("localhost"), Some(3000)) => true,
        ("http", Some("127.0.0.1"), Some(8181)) => true,
        _ => false,
    }
}

fn is_blocked_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(ip) => {
            let o = ip.octets();
            ip.is_private() || ip.is_loopback() || ip.is_link_local() || ip.is_unspecified() || ip.is_multicast() || ip.is_broadcast()
                || o[0] == 0 || (o[0] == 100 && (64..=127).contains(&o[1])) || o[0] >= 240
        }
        std::net::IpAddr::V6(ip) => ip.is_loopback() || ip.is_unspecified() || ip.is_multicast() || ip.is_unique_local() || ip.is_unicast_link_local()
            || ip.to_ipv4_mapped().map(|v| is_blocked_ip(v.into())).unwrap_or(false),
    }
}

struct PublicDnsResolver;
impl reqwest::dns::Resolve for PublicDnsResolver {
    fn resolve(&self, name: reqwest::dns::Name) -> reqwest::dns::Resolving {
        let host = name.as_str().to_owned();
        Box::pin(async move {
            let addresses: Vec<_> = tokio::net::lookup_host((host.as_str(), 0)).await?
                .filter(|address| !is_blocked_ip(address.ip())).collect();
            if addresses.is_empty() {
                return Err(std::io::Error::new(std::io::ErrorKind::PermissionDenied, "DNS resolved only to blocked addresses").into());
            }
            Ok(Box::new(addresses.into_iter()) as reqwest::dns::Addrs)
        })
    }
}

fn validate_target(target_url: &str) -> Result<Url, (StatusCode, &'static str)> {
    let parsed_url = Url::parse(target_url).map_err(|_| (StatusCode::BAD_REQUEST, "Invalid URL"))?;
    if !matches!(parsed_url.scheme(), "http" | "https") || !parsed_url.username().is_empty() || parsed_url.password().is_some() {
        return Err((StatusCode::FORBIDDEN, "Only HTTP/HTTPS URLs without credentials are allowed"));
    }
    let host = parsed_url.host_str().ok_or((StatusCode::BAD_REQUEST, "URL has no host"))?;
    let trimmed = host.trim_matches(['[', ']']).trim_end_matches('.');
    let local = trimmed.eq_ignore_ascii_case("localhost") || trimmed.to_ascii_lowercase().ends_with(".localhost")
        || trimmed.parse::<std::net::IpAddr>().map(is_blocked_ip).unwrap_or(false);
    if local { return Err((StatusCode::FORBIDDEN, "Local network access forbidden")); }
    Ok(parsed_url)
}

fn redirect_policy() -> reqwest::redirect::Policy {
    reqwest::redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= 10 { return attempt.error("Too many redirects"); }
        if validate_target(attempt.url().as_str()).is_err() { return attempt.error("Redirect to a blocked address"); }
        attempt.follow()
    })
}

fn validate_proxy_request(headers: &HeaderMap, target_url: &str) -> Result<Url, (StatusCode, &'static str)> {
    let origin = headers.get("origin").and_then(|v| v.to_str().ok());
    let referer = headers.get("referer").and_then(|v| v.to_str().ok());
    // Opaque sandbox frames send Origin: null; only accept them with a local proxy referrer.
    let origin_ok = origin.map(trusted_local_origin).unwrap_or(false);
    let referrer_ok = referer.map(trusted_local_origin).unwrap_or(false);
    if origin.is_some() && origin != Some("null") && !origin_ok { return Err((StatusCode::FORBIDDEN, "Invalid origin")); }
    if !origin_ok && !referrer_ok { return Err((StatusCode::FORBIDDEN, "Missing trusted origin")); }
    validate_target(target_url)
}

fn forward_header(name: &str, strip_referer: bool, block_cookies: bool) -> bool {
    match name {
        "referer" => !strip_referer,
        "cookie" => !block_cookies,
        "host" | "connection" | "content-length" | "accept-encoding" | "origin" |
        "proxy-authorization" | "proxy-connection" | "transfer-encoding" | "upgrade" => false,
        _ => !name.starts_with("sec-fetch-"),
    }
}

async fn handle_proxy(
    method: Method,
    headers: HeaderMap,
    Query(params): Query<ProxyQuery>,
    Extension(ctx): Extension<ProxyContext>,
    body: Bytes,
) -> impl IntoResponse {
    if let Err((status, msg)) = validate_proxy_request(&headers, &params.url) {
        return Response::builder().status(status).body(axum::body::Body::from(msg)).unwrap();
    }

    let is_incognito = params.incognito.unwrap_or(false);
    let settings = ctx.privacy.lock().unwrap().clone();
    let is_normal = settings.normal_mode && !is_incognito;
    
    // Ad blocking check (skip in normal mode)
    if !is_normal && settings.ad_blocker && is_blocked(&params.url, &ctx.blocklist) {
        let mut count = ctx.blocked_count.lock().unwrap();
        *count += 1;
        return Response::builder()
            .status(StatusCode::NO_CONTENT)
            .header("Access-Control-Allow-Origin", "*")
            .header("X-Veil-Blocked", "true")
            .body(axum::body::Body::empty())
            .unwrap();
    }

    let client = match build_client(&ctx, is_incognito, params.session.as_deref()) { Some(client) => client, None => return tor_unavailable() };
    let target_url = maybe_upgrade_https(&params.url, &settings);
    let is_raw = params.raw.unwrap_or(false);

    let mut request = if method == Method::POST {
        client.post(&target_url).body(body)
    } else {
        client.get(&target_url)
    };
    
    // Keep local webview metadata out of requests to a remote site. Search
    // and icon requests need only the client defaults, never shell headers.
    if !is_raw {
        for (key, val) in headers.iter() {
            if forward_header(key.as_str(), !is_normal && settings.strip_referer, !is_normal && settings.block_cookies) {
                request = request.header(key, val);
            }
        }
    }
    if !is_normal && settings.block_cookies {
        // Suppress cookies from the per-window jar as well as webview headers.
        request = request.header("Cookie", "");
    }
    if is_raw {
        request = request.timeout(std::time::Duration::from_secs(25));
    }

    match request.send().await {
        Ok(res) => {
            let status = res.status();
            let mut builder = Response::builder().status(status.as_u16());

            let is_html = res.headers()
                .get("content-type")
                .and_then(|v| v.to_str().ok())
                .map(|v| v.contains("text/html"))
                .unwrap_or(false);

            let is_attachment = res.headers()
                .get("content-disposition")
                .and_then(|v| v.to_str().ok())
                .map(|v| v.to_lowercase().contains("attachment"))
                .unwrap_or(false);

            let is_octet_stream = res.headers()
                .get("content-type")
                .and_then(|v| v.to_str().ok())
                .map(|v| v.to_lowercase().contains("application/octet-stream") || v.to_lowercase().contains("application/zip") || v.to_lowercase().contains("application/x-msdownload"))
                .unwrap_or(false);

            if !is_raw && (is_attachment || is_octet_stream) {
                let owner = ctx.app_handle.state::<crate::ProxyState>().private_owners.lock().ok()
                    .and_then(|owners| download_owner(is_incognito, params.session.as_deref(), &owners));
                let Some(owner) = owner else {
                    return Response::builder().status(StatusCode::FORBIDDEN)
                        .body(axum::body::Body::from("The download window is no longer available.")).unwrap();
                };
                handle_download(res, ctx.app_handle.clone(), target_url, ctx.downloads.clone(), owner);
                return Response::builder()
                    .status(StatusCode::NO_CONTENT)
                    .header("Access-Control-Allow-Origin", "*")
                    .body(axum::body::Body::empty())
                    .unwrap();
            }

            for (key, val) in res.headers().iter() {
                let key_str = key.as_str().to_lowercase();
                // Skip transfer/encoding headers
                if key_str == "transfer-encoding" || key_str == "content-length" || key_str == "content-encoding" {
                    continue;
                }
                // Skip original CORS headers so we don't send duplicates
                if key_str.starts_with("access-control-allow-") {
                    continue;
                }
                // Strip security headers that prevent iframe loading, script injection, or referer tracking needed by fallback
                if key_str == "content-security-policy" || key_str == "content-security-policy-report-only" || key_str == "x-frame-options" || key_str == "referrer-policy" {
                    continue;
                }
                // Block Set-Cookie only if strict blocking is enabled in normal mode
                if (is_raw || (!is_normal && settings.block_cookies)) && key_str == "set-cookie" {
                    continue;
                }
                builder = builder.header(key.as_str(), val.as_bytes());
            }
            builder = builder.header("Access-Control-Allow-Origin", "*");

            if is_html && !is_raw {
                let final_url = res.url().to_string();
                let mut text = res.text().await.unwrap_or_default();
                
                // Serialize a URL as JavaScript data, not executable markup.
                let original_url_json = serde_json::to_string(&final_url).unwrap_or_else(|_| "\"\"".into()).replace('<', "\\u003c");
                let script_tag = format!(r#"<script>
                  const ORIGINAL_URL = {};
                  document.addEventListener('contextmenu', function(e) {{
                      // We block the default context menu because "Inspect Element" will inspect the Veil UI instead of this iframe.
                      // True Webview-level inspect is currently unavailable for proxy iframes.
                      e.preventDefault();
                  }});
                  document.addEventListener('click', function(e) {{
                    let a = e.target.closest('a');
                    if (a && a.getAttribute('href') && !a.getAttribute('href').startsWith('javascript:')) {{
                      e.preventDefault();
                      try {{
                          let target = new URL(a.getAttribute('href'), ORIGINAL_URL).href;
                          window.parent.postMessage({{ type: 'navigate', url: target }}, '*');
                      }} catch(err) {{}}
                    }}
                  }}, true);
                  document.addEventListener('submit', function(e) {{
                    let f = e.target;
                    if (f && f.method && f.method.toUpperCase() === 'POST') {{
                      try {{
                        const target = new URL(f.getAttribute('action') || ORIGINAL_URL, ORIGINAL_URL);
                        if (!['http:', 'https:'].includes(target.protocol)) {{ e.preventDefault(); return; }}
                        const current = new URL(window.location.href);
                        const proxy = new URL('/proxy', current.origin);
                        proxy.searchParams.set('url', target.href);
                        if (current.searchParams.get('incognito') === 'true') {{
                          proxy.searchParams.set('incognito', 'true');
                          proxy.searchParams.set('session', current.searchParams.get('session') || '');
                        }}
                        f.action = proxy.href;
                      }} catch(err) {{ e.preventDefault(); }}
                    }} else if (f && f.method && f.method.toUpperCase() === 'GET') {{
                      e.preventDefault();
                      try {{
                          let action = f.getAttribute('action') || '';
                          let url = new URL(action, ORIGINAL_URL);
                          let formData = new FormData(f);
                          for (let [key, val] of formData.entries()) {{
                              url.searchParams.set(key, val);
                          }}
                          window.parent.postMessage({{ type: 'navigate', url: url.toString() }}, '*');
                      }} catch(err) {{}}
                    }}
                  }}, true);
                  document.addEventListener('visibilitychange', function() {{
                    if (document.hidden) {{
                      let v = document.querySelector('video');
                      if (v && !v.paused && !document.pictureInPictureElement) {{
                        try {{ v.requestPictureInPicture().catch(()=>{{}}); }} catch(e) {{}}
                      }}
                    }}
                  }});
                  window.addEventListener('DOMContentLoaded', function() {{
                    window.parent.postMessage({{ type: 'page-info', title: document.title }}, '*');
                    let icon = document.querySelector('link[rel="icon"], link[rel="shortcut icon"]');
                    if (icon && icon.getAttribute('href')) {{
                      try {{
                        const iconUrl = new URL(icon.getAttribute('href'), ORIGINAL_URL);
                        if (iconUrl.origin === new URL(ORIGINAL_URL).origin) window.parent.postMessage({{ type: 'favicon', url: iconUrl.href }}, '*');
                      }} catch(err) {{}}
                    }}
                    const obs = new MutationObserver(() => {{
                      window.parent.postMessage({{ type: 'page-info', title: document.title }}, '*');
                    }});
                    const t = document.querySelector('title');
                    if(t) obs.observe(t, {{ childList: true }});
                  let muteMedia = false;
                  const previouslyAudible = new WeakSet();
                  function updateMedia(media) {{
                    if (!(media instanceof HTMLMediaElement)) return;
                    if (muteMedia && !media.muted) {{
                      previouslyAudible.add(media);
                      media.muted = true;
                    }} else if (!muteMedia && previouslyAudible.has(media)) {{
                      previouslyAudible.delete(media);
                      media.muted = false;
                    }}
                  }}
                  document.addEventListener('play', event => updateMedia(event.target), true);
                  document.addEventListener('volumechange', event => updateMedia(event.target), true);
                  window.addEventListener('message', function(e) {{
                    if (e.source !== window.parent) return;
                    if (e.data?.type === 'veil-mute') {{
                      muteMedia = e.data.muted === true;
                      document.querySelectorAll('video,audio').forEach(updateMedia);
                    }}
                    if (e.data?.type === 'veil-read-article') {{
                      const article = document.querySelector('article,main') || document.body;
                      const text = article?.innerText?.slice(0,5000) || '';
                      window.parent.postMessage({{type:'veil-article', text, request:e.data.request}}, '*');
                    }}
                    if (e.data && e.data.type === 'veil-find') {{
                      const query = typeof e.data.query === 'string' ? e.data.query.slice(0, 500) : '';
                      let found = false;
                      try {{
                        if (query) found = window.find(query, !!e.data.caseSensitive, !!e.data.backwards, true, false, false, false);
                        else window.getSelection()?.removeAllRanges();
                      }} catch(err) {{}}
                      window.parent.postMessage({{ type: 'veil-find-result', found }}, '*');
                    }}
                  }});
                  }});
                </script>"#, original_url_json);
                
                // Build privacy injection scripts
                let mut privacy_scripts = String::new();
                if !is_normal {
                    if settings.block_webrtc {
                        privacy_scripts.push_str(WEBRTC_BLOCK_SCRIPT);
                    }
                    if settings.canvas_noise {
                        privacy_scripts.push_str(CANVAS_NOISE_SCRIPT);
                    }
                }
                
                let is_captcha = (status.as_u16() == 403 || status.as_u16() == 429) && 
                    (text.contains("cf-turnstile") || text.contains("cf-browser-verification") || text.contains("hcaptcha") || text.contains("recaptcha") || text.contains("Cloudflare"));
                
                let mut captcha_overlay = String::new();
                if is_captcha {
                    captcha_overlay = r#"
                    <div style="position:fixed;top:0;left:0;right:0;background:#ef4444;color:white;padding:12px 24px;z-index:2147483647;font-family:system-ui;display:flex;justify-content:space-between;align-items:center;box-shadow:0 4px 6px rgba(0,0,0,0.1);">
                        <div style="display:flex;align-items:center;gap:12px;">
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>
                            <div>
                                <div style="font-weight:600;font-size:14px;">CAPTCHA Detected</div>
                                <div style="font-size:12px;opacity:0.9;">Veil's proxy prevents this verification from loading.</div>
                            </div>
                        </div>
                    </div>"#.replace("{{", "{").replace("}}", "}");
                }

                let injected = format!("{}{}{}", captcha_overlay, script_tag, privacy_scripts);

                let lower_text = text.to_lowercase();
                if let Some(idx) = lower_text.find("<head") {
                    if let Some(end_idx) = lower_text[idx..].find('>') {
                        text.insert_str(idx + end_idx + 1, &injected);
                    } else {
                        text.insert_str(0, &injected);
                    }
                } else if let Some(idx) = lower_text.find("<html") {
                    if let Some(end_idx) = lower_text[idx..].find('>') {
                        let head_block = format!("<head>{}</head>", injected);
                        text.insert_str(idx + end_idx + 1, &head_block);
                    } else {
                        text.insert_str(0, &injected);
                    }
                } else {
                    text.insert_str(0, &injected);
                }
                
                builder.body(axum::body::Body::from(text)).unwrap()
            } else {
                let bytes = res.bytes().await.unwrap_or_default();
                builder.body(axum::body::Body::from(bytes)).unwrap()
            }
        }
        Err(e) => {
            println!("Proxy request failed: {}", e);
            let error_html = format!(r#"
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>Connection Failed - Veil Browser</title>
    <style>
        body {{
            margin: 0;
            padding: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 100vh;
            background: #fafafa;
            font-family: system-ui, -apple-system, sans-serif;
            color: #111827;
        }}
        .container {{
            max-width: 420px;
            padding: 40px;
            text-align: center;
            background: #ffffff;
            border-radius: 24px;
            box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05), 0 2px 4px -1px rgba(0,0,0,0.03);
            border: 1px solid #f3f4f6;
        }}
        .icon {{
            width: 64px;
            height: 64px;
            background: #fee2e2;
            color: #ef4444;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            margin: 0 auto 24px auto;
            font-size: 32px;
        }}
        h1 {{ margin: 0 0 12px 0; font-size: 24px; font-weight: 600; letter-spacing: -0.025em; }}
        p {{ margin: 0 0 24px 0; font-size: 14px; color: #6b7280; line-height: 1.5; }}
        .details {{
            margin: 0 0 24px 0;
            padding: 16px;
            background: #f3f4f6;
            border-radius: 12px;
            font-family: monospace;
            font-size: 12px;
            color: #4b5563;
            word-break: break-all;
            text-align: left;
        }}
        button {{
            background: #6366f1;
            color: white;
            border: none;
            padding: 12px 28px;
            border-radius: 9999px;
            font-size: 14px;
            font-weight: 500;
            cursor: pointer;
            transition: background 0.2s;
        }}
        button:hover {{ background: #4f46e5; }}
    </style>
</head>
<body>
    <div class="container">
        <div class="icon">!</div>
        <h1>Connection Failed</h1>
        <p>Veil Browser could not connect to this website. It may be offline, or blocked by your current network settings (e.g. Tor Mode).</p>
        <div class="details">{}</div>
        <button onclick="window.location.reload()">Try Again</button>
    </div>
    <!-- Padding to ensure Chromium doesn't replace this with its own error page:
         {}
    -->
</body>
</html>
"#, e, "X".repeat(512));

            Response::builder()
                .status(StatusCode::BAD_GATEWAY)
                .header("Content-Type", "text/html")
                .header("Access-Control-Allow-Origin", "*")
                .body(axum::body::Body::from(error_html))
                .unwrap()
        }
    }
}

async fn handle_readability(
    headers: HeaderMap,
    Query(params): Query<ProxyQuery>,
    Extension(ctx): Extension<ProxyContext>,
) -> impl IntoResponse {
    if let Err((status, msg)) = validate_proxy_request(&headers, &params.url) {
        return Response::builder().status(status).body(axum::body::Body::from(msg)).unwrap();
    }
    let target_url = params.url;
    let client = match build_client(&ctx, params.incognito.unwrap_or(false), params.session.as_deref()) { Some(client) => client, None => return tor_unavailable() };

    match client.get(&target_url).send().await {
        Ok(res) => {
            let html = res.text().await.unwrap_or_default();
            let url_obj = Url::parse(&target_url).unwrap_or(Url::parse("http://example.com").unwrap());
            
            let mut cursor = std::io::Cursor::new(html);
            match readability::extractor::extract(&mut cursor, &url_obj) {
                Ok(product) => {
                    let word_count = product.content.split_whitespace().count();
                    let reading_time = std::cmp::max(1, (word_count / 200) as u32);
                    
                    let resp = ReadabilityResponse {
                        title: product.title,
                        content: product.content,
                        site_name: url_obj.host_str().unwrap_or("").to_string(),
                        reading_time,
                        word_count,
                    };
                    
                    Response::builder()
                        .status(StatusCode::OK)
                        .header("Access-Control-Allow-Origin", "*")
                        .header("Content-Type", "application/json")
                        .body(axum::body::Body::from(serde_json::to_string(&resp).unwrap()))
                        .unwrap()
                }
                Err(_) => {
                    Response::builder()
                        .status(StatusCode::INTERNAL_SERVER_ERROR)
                        .header("Access-Control-Allow-Origin", "*")
                        .body(axum::body::Body::from("Failed to parse article"))
                        .unwrap()
                }
            }
        }
        Err(_) => {
            Response::builder()
                .status(StatusCode::BAD_GATEWAY)
                .header("Access-Control-Allow-Origin", "*")
                .body(axum::body::Body::from("Failed to fetch article"))
                .unwrap()
        }
    }
}

async fn handle_autocomplete(
    headers: HeaderMap,
    Query(params): Query<ProxyQuery>,
    Extension(ctx): Extension<ProxyContext>,
) -> impl IntoResponse {
    if let Err((status, msg)) = validate_proxy_request(&headers, "https://duckduckgo.com/") {
        return Response::builder().status(status).body(axum::body::Body::from(msg)).unwrap();
    }
    let client = match build_client(&ctx, false, None) { Some(client) => client, None => return tor_unavailable() };
    let url = format!("https://duckduckgo.com/ac/?q={}&type=list", urlencoding::encode(&params.url));
    
    match client.get(&url).send().await {
        Ok(res) => {
            let status = res.status();
            let mut builder = Response::builder().status(status.as_u16());
            builder = builder.header("Access-Control-Allow-Origin", "*");
            let bytes = res.bytes().await.unwrap_or_default();
            builder.body(axum::body::Body::from(bytes)).unwrap()
        }
        Err(_) => {
            Response::builder()
                .status(StatusCode::BAD_GATEWAY)
                .header("Access-Control-Allow-Origin", "*")
                .body(axum::body::Body::from("[]"))
                .unwrap()
        }
    }
}

async fn handle_fallback(
    headers: HeaderMap,
    uri: Uri,
    Extension(ctx): Extension<ProxyContext>,
) -> impl IntoResponse {
    let referer = match headers.get("referer").and_then(|v| v.to_str().ok()) {
        Some(r) => r,
        None => return Response::builder().status(404).body(axum::body::Body::from("Not Found")).unwrap(),
    };
    
    let mut base_target_str = String::new();
    let mut is_incognito = false;
    let mut session: Option<String> = None;
    
    if let Ok(ref_url) = Url::parse(referer) {
        if ref_url.path() == "/proxy" {
            for (k, v) in ref_url.query_pairs() {
                if k == "url" {
                    base_target_str = v.into_owned();
                } else if k == "incognito" && v == "true" {
                    is_incognito = true;
                } else if k == "session" {
                    session = Some(v.into_owned());
                }
            }
        }
    }
    
    if base_target_str.is_empty() {
        let map = ctx.referer_map.lock().unwrap();
        if let Some((target, inc, saved_session)) = map.get(referer) {
            base_target_str = target.clone();
            is_incognito = *inc;
            session = saved_session.clone();
        }
    }
    
    if base_target_str.is_empty() {
        return Response::builder().status(404).body(axum::body::Body::from("Not Found")).unwrap();
    }
    
    let path_and_query = uri.path_and_query().map(|pq| pq.as_str()).unwrap_or("/");
    let base_target = match Url::parse(&base_target_str) {
        Ok(u) => u,
        Err(_) => return Response::builder().status(404).body(axum::body::Body::from("Not Found")).unwrap(),
    };
    
    let resolved_url = match base_target.join(path_and_query) {
        Ok(u) => u.to_string(),
        Err(_) => return Response::builder().status(404).body(axum::body::Body::from("Not Found")).unwrap(),
    };

    if let Err((status, msg)) = validate_proxy_request(&headers, &resolved_url) {
        return Response::builder().status(status).body(axum::body::Body::from(msg)).unwrap();
    }
    
    let current_url = format!("http://127.0.0.1:8181{}", path_and_query);
    {
        let mut map = ctx.referer_map.lock().unwrap();
        if map.len() > 10000 {
            map.clear();
        }
        map.insert(current_url, (resolved_url.clone(), is_incognito, session.clone()));
    }
    
    // Ad blocking check for sub-resources
    let settings = ctx.privacy.lock().unwrap().clone();
    let is_normal = settings.normal_mode && !is_incognito;
    if !is_normal && settings.ad_blocker && is_blocked(&resolved_url, &ctx.blocklist) {
        let mut count = ctx.blocked_count.lock().unwrap();
        *count += 1;
        return Response::builder()
            .status(StatusCode::NO_CONTENT)
            .header("Access-Control-Allow-Origin", "*")
            .header("X-Veil-Blocked", "true")
            .body(axum::body::Body::empty())
            .unwrap();
    }
    
    let client = match build_client(&ctx, is_incognito, session.as_deref()) { Some(client) => client, None => return tor_unavailable() };
    
    let res = match client.get(&resolved_url).send().await {
        Ok(r) => r,
        Err(_) => return Response::builder().status(502).body(axum::body::Body::from("Bad Gateway")).unwrap(),
    };
    
    let mut builder = Response::builder().status(res.status());
        
    for (key, val) in res.headers().iter() {
        let key_str = key.as_str().to_lowercase();
        if key_str == "transfer-encoding" {
            continue;
        }
        // Skip original CORS headers
        if key_str.starts_with("access-control-allow-") {
            continue;
        }
        // Block Set-Cookie in privacy mode
        if (!is_normal && settings.block_cookies) && key_str == "set-cookie" {
            continue;
        }
        builder = builder.header(key.as_str(), val.as_bytes());
    }
    builder = builder.header("Access-Control-Allow-Origin", "*");
    
    let bytes = res.bytes().await.unwrap_or_default();
    builder.body(axum::body::Body::from(bytes)).unwrap()
}

#[cfg(test)]
mod download_name_tests {
    use super::safe_download_name;

    #[test]
    fn private_downloads_only_notify_the_initiating_window() {
        let owners = std::collections::HashMap::from([
            ("incognito-1".to_owned(), vec!["first".to_owned()]),
            ("incognito-2".to_owned(), vec!["second".to_owned()]),
        ]);
        assert_eq!(super::download_owner(true, Some("second"), &owners).as_deref(), Some("incognito-2"));
        assert_eq!(super::download_owner(true, Some("missing"), &owners), None);
        assert_eq!(super::download_owner(true, None, &owners), None);
        assert_eq!(super::download_owner(false, None, &owners).as_deref(), Some("main"));
    }

    #[test]
    fn privacy_filters_drop_original_values_before_forwarding() {
        assert!(!super::forward_header("referer", true, false));
        assert!(!super::forward_header("cookie", false, true));
        assert!(!super::forward_header("origin", false, false));
        assert!(!super::forward_header("proxy-authorization", false, false));
        assert!(super::forward_header("content-type", true, true));
        assert!(super::forward_header("cookie", false, false));
    }

    #[test]
    fn proxy_rejects_untrusted_origins_even_with_fetch_headers() {
        use axum::http::HeaderMap;
        let mut headers = HeaderMap::new();
        headers.insert("origin", "https://untrusted.example".parse().unwrap());
        headers.insert("sec-fetch-dest", "empty".parse().unwrap());
        assert!(super::validate_proxy_request(&headers, "https://example.com/").is_err());
        headers.insert("origin", "https://tauri.localhost".parse().unwrap());
        assert!(super::validate_proxy_request(&headers, "https://example.com/").is_ok());
        headers.insert("origin", "https://tauri.localhost.attacker.example".parse().unwrap());
        assert!(super::validate_proxy_request(&headers, "https://example.com/").is_err());
    }

    #[tokio::test]
    async fn dns_resolver_rejects_loopback_results() {
        use reqwest::dns::Resolve;
        let resolver = super::PublicDnsResolver;
        let name = "localhost".parse().unwrap();
        assert!(resolver.resolve(name).await.is_err());
    }

    #[test]
    fn rejects_local_and_reserved_ip_literals() {
        for url in ["http://127.0.0.2", "http://169.254.1.2", "http://[::1]", "http://[fc00::1]", "http://[::ffff:127.0.0.1]", "http://localhost.", "http://100.64.1.2"] {
            assert!(super::validate_target(url).is_err(), "allowed {url}");
        }
        assert!(super::validate_target("https://example.com/").is_ok());
    }

    #[test]
    fn strips_path_and_windows_reserved_names() {
        assert_eq!(safe_download_name("../../report.pdf"), "report.pdf");
        assert_eq!(safe_download_name("C:\\Users\\test\\document.txt"), "document.txt");
        assert_eq!(safe_download_name("CON.txt"), "downloaded_file");
        assert_eq!(safe_download_name("..."), "downloaded_file");
        assert_eq!(safe_download_name("a:b?.txt"), "ab.txt");
    }
}

#[cfg(test)]
mod completed_download_tests {
    use super::*;

    #[test]
    fn files_are_looked_up_by_download_id_and_can_be_forgotten() {
        let downloads = CompletedDownloads::default();
        let path = PathBuf::from("report.pdf");
        assert!(downloads.path("report.pdf").is_err());
        downloads.record("done", &path);
        assert_eq!(downloads.path("done").unwrap(), path);
        downloads.forget(&["done".to_owned()]).unwrap();
        assert!(downloads.path("done").is_err());
    }
}
