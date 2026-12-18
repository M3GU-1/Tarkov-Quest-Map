use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct OverlaySettings {
    pub quests: bool,
    pub pmc_extracts: bool,
    pub scav_extracts: bool,
    pub transits: bool,
    pub locks: bool,
    pub labels: bool,
    pub hazards: bool,
    pub pin_labels: bool,
    pub pmc_spawns: bool,
    pub scav_spawns: bool,
    pub sniper_scav_spawns: bool,
    pub boss_spawns: bool,
}

impl Default for OverlaySettings {
    fn default() -> Self {
        Self {
            quests: true,
            pmc_extracts: true,
            scav_extracts: false,
            transits: false,
            locks: false,
            labels: true,
            hazards: false,
            pin_labels: true,
            pmc_spawns: false,
            scav_spawns: false,
            sniper_scav_spawns: false,
            boss_spawns: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LocationTrackerSettings {
    pub enabled: bool,
    pub screenshot_dir: String,
    pub auto_switch_floor: bool,
    pub auto_center: bool,
    pub show_trail: bool,
}

impl Default for LocationTrackerSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            screenshot_dir: String::new(),
            auto_switch_floor: true,
            auto_center: true,
            show_trail: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct QuestLogSyncSettings {
    pub enabled: bool,
    pub logs_dir: String,
    pub auto_add_started: bool,
    pub auto_complete_finished: bool,
    pub auto_complete_prereqs: bool,
    pub game_mode_filter: String,
}

impl Default for QuestLogSyncSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            logs_dir: String::new(),
            auto_add_started: true,
            auto_complete_finished: true,
            auto_complete_prereqs: false,
            game_mode_filter: "all".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UserState {
    pub active_quest_ids: Vec<String>,
    pub completed_quest_ids: Vec<String>,
    pub completed_objective_ids: Vec<String>,
    pub game_mode: String,
    pub overlays: OverlaySettings,
    pub location_tracker: LocationTrackerSettings,
    pub hideout_levels: HashMap<String, u32>,
    pub quest_log_sync: QuestLogSyncSettings,
}

impl Default for UserState {
    fn default() -> Self {
        Self {
            active_quest_ids: vec![],
            completed_quest_ids: vec![],
            completed_objective_ids: vec![],
            game_mode: "regular".to_string(),
            overlays: OverlaySettings::default(),
            location_tracker: LocationTrackerSettings::default(),
            hideout_levels: HashMap::new(),
            quest_log_sync: QuestLogSyncSettings::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub app_name: String,
    pub version: String,
    pub runtime: String,
    pub state_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ParsedScreenshotLocation {
    pub filename: String,
    pub timestamp: Option<String>,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub qx: Option<f64>,
    pub qy: Option<f64>,
    pub qz: Option<f64>,
    pub qw: Option<f64>,
    pub world_yaw_deg: Option<f64>,
    pub detected_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct WatcherStatus {
    pub watching: bool,
    pub path: String,
    pub resolved_path: String,
    pub screenshot_count: usize,
    pub last_error: Option<String>,
    pub latest_location: Option<ParsedScreenshotLocation>,
}

#[derive(Default)]
struct WatcherRuntime {
    stop_flag: Option<Arc<AtomicBool>>,
    status: WatcherStatus,
}

#[derive(Default)]
pub struct WatcherManager(Mutex<WatcherRuntime>);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QuestLogEvent {
    pub task_id: String,
    pub kind: String,
    pub dt: u64,
    pub log_timestamp: String,
    pub game_mode: String,
    pub source_file: String,
    pub template_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestLogScanResult {
    pub resolved_path: String,
    pub sessions_scanned: usize,
    pub files_scanned: usize,
    pub total_events: usize,
    pub started_task_ids: Vec<String>,
    pub completed_task_ids: Vec<String>,
    pub failed_task_ids: Vec<String>,
    pub events: Vec<QuestLogEvent>,
    pub detected_modes: Vec<String>,
    pub latest_event_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct QuestLogWatcherStatus {
    pub watching: bool,
    pub path: String,
    pub resolved_path: String,
    pub files_tracked: usize,
    pub last_error: Option<String>,
    pub latest_event: Option<QuestLogEvent>,
}

#[derive(Default)]
struct QuestLogWatcherRuntime {
    stop_flag: Option<Arc<AtomicBool>>,
    status: QuestLogWatcherStatus,
}

#[derive(Default)]
pub struct QuestLogWatcherManager(Mutex<QuestLogWatcherRuntime>);

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn system_time_to_ms(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or_else(|_| now_ms())
}

fn parse_float_tuple<const N: usize>(segment: &str) -> Option<[f64; N]> {
    let mut vals = [0.0_f64; N];
    let mut count = 0usize;
    for part in segment.split(',') {
        let trimmed = part.trim();
        if trimmed.is_empty() || count >= N {
            return None;
        }
        let v: f64 = trimmed.parse().ok()?;
        if !v.is_finite() {
            return None;
        }
        vals[count] = v;
        count += 1;
    }
    if count == N {
        Some(vals)
    } else {
        None
    }
}

/// Convert a Unity left-handed quaternion (qx, qy, qz, qw) to world yaw in degrees [0, 360),
/// where 0° faces +Z (North in Unity world space) and +90° faces +X (East).
pub fn quaternion_to_world_yaw_deg(qx: f64, qy: f64, qz: f64, qw: f64) -> Option<f64> {
    let norm_sq = qx * qx + qy * qy + qz * qz + qw * qw;
    if !norm_sq.is_finite() || !(0.01..=4.0).contains(&norm_sq) {
        return None;
    }
    let inv_norm = 1.0 / norm_sq.sqrt();
    let x = qx * inv_norm;
    let y = qy * inv_norm;
    let z = qz * inv_norm;
    let w = qw * inv_norm;

    let fx = 2.0 * (w * y + x * z);
    let fz = 1.0 - 2.0 * (x * x + y * y);
    let yaw_rad = if fx * fx + fz * fz >= 1e-6 {
        fx.atan2(fz)
    } else {
        let siny = 2.0 * (w * y + x * z);
        let cosy = 1.0 - 2.0 * (y * y + z * z);
        siny.atan2(cosy)
    };
    Some(yaw_rad.to_degrees().rem_euclid(360.0))
}

fn strip_duplicate_index(stem: &str) -> &str {
    if let Some(without_close) = stem.strip_suffix(')') {
        if let Some(idx) = without_close.rfind(" (") {
            let digits = &without_close[idx + 2..];
            if !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()) {
                return &stem[..idx];
            }
        }
    }
    stem
}

pub fn parse_tarkov_screenshot_filename(
    raw_name: &str,
    detected_at_ms: u64,
) -> Option<ParsedScreenshotLocation> {
    let filename = raw_name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(raw_name)
        .trim();
    if filename.is_empty() {
        return None;
    }

    let dot_idx = filename.rfind('.')?;
    let ext = &filename[dot_idx + 1..];
    if !matches!(ext.to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg") {
        return None;
    }

    let stem = strip_duplicate_index(&filename[..dot_idx]);
    let mut segments: Vec<&str> = Vec::new();
    for raw_seg in stem.split('_') {
        if let Some(bracket_idx) = raw_seg.find(']') {
            let before = &raw_seg[..=bracket_idx];
            let after = &raw_seg[bracket_idx + 1..];
            if !before.is_empty() {
                segments.push(before);
            }
            if !after.is_empty() {
                segments.push(after);
            }
        } else if !raw_seg.is_empty() {
            segments.push(raw_seg);
        }
    }

    let (pos_idx, [x, y, z]) = segments
        .iter()
        .enumerate()
        .find_map(|(idx, seg)| parse_float_tuple::<3>(seg).map(|coords| (idx, coords)))?;

    let mut qx = None;
    let mut qy = None;
    let mut qz = None;
    let mut qw = None;
    let mut world_yaw_deg = None;

    if let Some(quat_seg) = segments.get(pos_idx + 1) {
        if let Some([rx, ry, rz, rw]) = parse_float_tuple::<4>(quat_seg) {
            if let Some(yaw) = quaternion_to_world_yaw_deg(rx, ry, rz, rw) {
                qx = Some(rx);
                qy = Some(ry);
                qz = Some(rz);
                qw = Some(rw);
                world_yaw_deg = Some(yaw);
            }
        }
    }

    let ts_raw = segments[..pos_idx].join(" ");
    let ts_clean = ts_raw.replace('[', " ").replace(']', "");
    let ts_norm = ts_clean.split_whitespace().collect::<Vec<_>>().join(" ");
    let timestamp = if ts_norm.is_empty() {
        None
    } else {
        Some(ts_norm)
    };

    Some(ParsedScreenshotLocation {
        filename: filename.to_string(),
        timestamp,
        x,
        y,
        z,
        qx,
        qy,
        qz,
        qw,
        world_yaw_deg,
        detected_at_ms,
    })
}

fn resolve_user_path(app: &AppHandle, raw: &str) -> PathBuf {
    let mut s = raw.trim().trim_matches(|c| c == '"' || c == '\'').trim().to_string();
    if s.starts_with("\\\\?\\") {
        s = s.trim_start_matches("\\\\?\\").to_string();
    }
    let home = app
        .path()
        .home_dir()
        .ok()
        .or_else(|| std::env::var_os("HOME").map(PathBuf::from))
        .or_else(|| std::env::var_os("USERPROFILE").map(PathBuf::from));

    if let Some(home_dir) = &home {
        if s == "~" {
            return home_dir.clone();
        }
        if let Some(rest) = s.strip_prefix("~/").or_else(|| s.strip_prefix("~\\")) {
            return home_dir.join(rest);
        }
        let lower = s.to_ascii_lowercase();
        if let Some(rest_start) = lower.strip_prefix("%userprofile%") {
            let trimmed_rest = &s[s.len() - rest_start.len()..];
            let clean_rest = trimmed_rest.trim_start_matches(['/', '\\']);
            return if clean_rest.is_empty() {
                home_dir.clone()
            } else {
                home_dir.join(clean_rest)
            };
        }
    }
    PathBuf::from(s)
}

fn scan_directory_screenshots(
    dir: &Path,
) -> Result<(HashSet<String>, usize, Option<ParsedScreenshotLocation>), String> {
    let entries = fs::read_dir(dir).map_err(|e| format!("폴더를 읽을 수 없습니다: {e}"))?;
    let mut seen_files = HashSet::new();
    let mut count = 0usize;
    let mut best: Option<(u64, String, ParsedScreenshotLocation)> = None;

    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if !ft.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let mod_ms = entry
            .metadata()
            .and_then(|m| m.modified())
            .map(system_time_to_ms)
            .unwrap_or_else(|_| now_ms());

        seen_files.insert(name.clone());
        if let Some(parsed) = parse_tarkov_screenshot_filename(&name, mod_ms) {
            count += 1;
            let is_newer = match &best {
                None => true,
                Some((best_ms, best_name, _)) => {
                    mod_ms > *best_ms || (mod_ms == *best_ms && name > *best_name)
                }
            };
            if is_newer {
                best = Some((mod_ms, name, parsed));
            }
        }
    }

    Ok((seen_files, count, best.map(|(_, _, loc)| loc)))
}

fn state_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Failed to resolve app config dir: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create config dir: {e}"))?;
    Ok(dir.join("user_state.json"))
}

#[tauri::command]
fn load_user_state(app: AppHandle) -> Result<UserState, String> {
    let path = state_file_path(&app)?;
    if !path.exists() {
        return Ok(UserState::default());
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("Failed to read state: {e}"))?;
    let parsed: UserState =
        serde_json::from_str(&raw).map_err(|e| format!("Failed to parse state: {e}"))?;
    Ok(parsed)
}

#[tauri::command]
fn save_user_state(app: AppHandle, state: UserState) -> Result<(), String> {
    let path = state_file_path(&app)?;
    let serialized = serde_json::to_string_pretty(&state)
        .map_err(|e| format!("Failed to serialize state: {e}"))?;
    fs::write(&path, serialized).map_err(|e| format!("Failed to write state: {e}"))?;
    Ok(())
}

#[tauri::command]
fn get_app_info(app: AppHandle) -> Result<AppInfo, String> {
    let path = state_file_path(&app)?;
    Ok(AppInfo {
        app_name: "Tarkov Quest Map".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        runtime: "tauri-v2-rust".to_string(),
        state_path: path.to_string_lossy().to_string(),
    })
}

#[tauri::command]
fn get_default_screenshot_dir(app: AppHandle) -> String {
    let doc_base = app
        .path()
        .document_dir()
        .or_else(|_| app.path().home_dir().map(|h| h.join("Documents")))
        .unwrap_or_else(|_| PathBuf::from("Documents"));

    let candidates = [
        doc_base.join("Escape from Tarkov").join("Screenshots"),
        doc_base.join("Escape From Tarkov").join("Screenshots"),
    ];
    for c in &candidates {
        if c.is_dir() {
            return c.to_string_lossy().to_string();
        }
    }
    candidates[0].to_string_lossy().to_string()
}

#[tauri::command]
fn scan_latest_screenshot(
    app: AppHandle,
    path: String,
) -> Result<Option<ParsedScreenshotLocation>, String> {
    if path.trim().is_empty() {
        return Err("스크린샷 폴더 경로를 입력해주세요.".to_string());
    }
    let resolved = resolve_user_path(&app, &path);
    if !resolved.is_dir() {
        return Err(format!(
            "폴더를 찾을 수 없습니다: {}",
            resolved.to_string_lossy()
        ));
    }
    let (_, _, latest) = scan_directory_screenshots(&resolved)?;
    Ok(latest)
}

#[tauri::command]
fn stop_screenshot_watcher(state: tauri::State<'_, WatcherManager>) -> Result<WatcherStatus, String> {
    let mut guard = state
        .0
        .lock()
        .map_err(|_| "Watcher lock poisoned".to_string())?;
    if let Some(flag) = guard.stop_flag.take() {
        flag.store(true, Ordering::SeqCst);
    }
    guard.status.watching = false;
    Ok(guard.status.clone())
}

#[tauri::command]
fn get_watcher_status(state: tauri::State<'_, WatcherManager>) -> Result<WatcherStatus, String> {
    let guard = state
        .0
        .lock()
        .map_err(|_| "Watcher lock poisoned".to_string())?;
    Ok(guard.status.clone())
}

#[tauri::command]
fn start_screenshot_watcher(
    app: AppHandle,
    state: tauri::State<'_, WatcherManager>,
    path: String,
) -> Result<WatcherStatus, String> {
    let resolved = resolve_user_path(&app, &path);
    let resolved_str = resolved.to_string_lossy().to_string();

    {
        let mut guard = state
            .0
            .lock()
            .map_err(|_| "Watcher lock poisoned".to_string())?;
        if let Some(flag) = guard.stop_flag.take() {
            flag.store(true, Ordering::SeqCst);
        }
        guard.status.watching = false;
    }

    if path.trim().is_empty() || !resolved.is_dir() {
        let err_msg = if path.trim().is_empty() {
            "스크린샷 저장 경로를 입력해주세요.".to_string()
        } else {
            format!("폴더를 찾을 수 없습니다: {resolved_str}")
        };
        let mut guard = state
            .0
            .lock()
            .map_err(|_| "Watcher lock poisoned".to_string())?;
        guard.status = WatcherStatus {
            watching: false,
            path,
            resolved_path: resolved_str,
            screenshot_count: 0,
            last_error: Some(err_msg.clone()),
            latest_location: None,
        };
        return Err(err_msg);
    }

    let (mut seen_files, initial_count, latest_location) = scan_directory_screenshots(&resolved)?;

    let stop_flag = Arc::new(AtomicBool::new(false));
    let thread_stop = Arc::clone(&stop_flag);
    let thread_dir = resolved.clone();
    let app_clone = app.clone();

    let status_snapshot = WatcherStatus {
        watching: true,
        path,
        resolved_path: resolved_str,
        screenshot_count: initial_count,
        last_error: None,
        latest_location,
    };

    {
        let mut guard = state
            .0
            .lock()
            .map_err(|_| "Watcher lock poisoned".to_string())?;
        guard.stop_flag = Some(stop_flag);
        guard.status = status_snapshot.clone();
    }

    std::thread::spawn(move || {
        while !thread_stop.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_millis(400));
            if thread_stop.load(Ordering::SeqCst) {
                break;
            }

            let Ok(entries) = fs::read_dir(&thread_dir) else {
                if let Some(mgr) = app_clone.try_state::<WatcherManager>() {
                    if let Ok(mut guard) = mgr.0.lock() {
                        guard.status.last_error =
                            Some("스크린샷 폴더 접근에 실패했습니다.".to_string());
                    }
                }
                continue;
            };

            let mut current_files = HashSet::new();
            let mut new_parsed: Vec<(u64, String, ParsedScreenshotLocation)> = Vec::new();
            let mut valid_count = 0usize;

            for entry in entries.flatten() {
                let Ok(ft) = entry.file_type() else {
                    continue;
                };
                if !ft.is_file() {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().to_string();
                current_files.insert(name.clone());

                let mod_ms = entry
                    .metadata()
                    .and_then(|m| m.modified())
                    .map(system_time_to_ms)
                    .unwrap_or_else(|_| now_ms());

                if let Some(parsed) = parse_tarkov_screenshot_filename(&name, mod_ms) {
                    valid_count += 1;
                    if !seen_files.contains(&name) {
                        new_parsed.push((mod_ms, name, parsed));
                    }
                }
            }

            seen_files = current_files;

            if !new_parsed.is_empty() {
                new_parsed.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
                if let Some((_, _, newest)) = new_parsed.pop() {
                    if let Some(mgr) = app_clone.try_state::<WatcherManager>() {
                        if let Ok(mut guard) = mgr.0.lock() {
                            guard.status.screenshot_count = valid_count;
                            guard.status.last_error = None;
                            guard.status.latest_location = Some(newest.clone());
                        }
                    }
                    let _ = app_clone.emit("player-location-updated", &newest);
                }
            } else if let Some(mgr) = app_clone.try_state::<WatcherManager>() {
                if let Ok(mut guard) = mgr.0.lock() {
                    guard.status.screenshot_count = valid_count;
                    guard.status.last_error = None;
                }
            }
        }
    });

    Ok(status_snapshot)
}

fn is_hex24(s: &str) -> bool {
    s.len() == 24
        && s.bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn is_push_notifications_log_file(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    let lower = name.to_ascii_lowercase();
    lower.contains("push-notifications") && lower.ends_with(".log")
}

fn collect_push_notification_files(root: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    if root.is_file() {
        if is_push_notifications_log_file(root) {
            files.push(root.to_path_buf());
        }
        return files;
    }
    let Ok(entries) = fs::read_dir(root) else {
        return files;
    };
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        let path = entry.path();
        if ft.is_file() {
            if is_push_notifications_log_file(&path) {
                files.push(path);
            }
        } else if ft.is_dir() {
            if let Ok(sub_entries) = fs::read_dir(&path) {
                for sub in sub_entries.flatten() {
                    let Ok(sft) = sub.file_type() else {
                        continue;
                    };
                    let sp = sub.path();
                    if sft.is_file() && is_push_notifications_log_file(&sp) {
                        files.push(sp);
                    }
                }
            }
        }
    }
    files.sort();
    files
}

fn detect_session_game_mode(dir: &Path) -> String {
    let Ok(entries) = fs::read_dir(dir) else {
        return "unknown".to_string();
    };
    let mut pve_count = 0usize;
    let mut pvp_count = 0usize;
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if !ft.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if !name.contains("backend_") || !name.ends_with(".log") {
            continue;
        }
        if let Ok(text) = fs::read_to_string(entry.path()) {
            pve_count += text.matches("gw-pve.escapefromtarkov.com").count();
            pvp_count += text.matches("gw-pvp.escapefromtarkov.com").count();
        }
    }
    if pve_count > 0 && pve_count >= pvp_count {
        "pve".to_string()
    } else if pvp_count > 0 {
        "pvp".to_string()
    } else {
        "unknown".to_string()
    }
}

fn advance_json_depth(
    line: &str,
    depth: &mut i32,
    in_string: &mut bool,
    escaped: &mut bool,
) {
    for ch in line.chars() {
        if *escaped {
            *escaped = false;
            continue;
        }
        if ch == '\\' && *in_string {
            *escaped = true;
            continue;
        }
        if ch == '"' {
            *in_string = !*in_string;
            continue;
        }
        if !*in_string {
            if ch == '{' {
                *depth += 1;
            } else if ch == '}' {
                *depth -= 1;
            }
        }
    }
}

fn classify_quest_notification(msg_type: u64, suffix: &str) -> Option<&'static str> {
    if msg_type == 12 || suffix.starts_with("successMessageText") {
        Some("completed")
    } else if msg_type == 11 || suffix.contains("failMessageText") {
        Some("failed")
    } else if msg_type == 10 || suffix == "description" || suffix.contains("startedMessageText") {
        Some("started")
    } else {
        None
    }
}

fn split_lines_with_byte_ranges(content: &str) -> Vec<(&str, usize, usize, bool)> {
    let mut out = Vec::new();
    let bytes = content.as_bytes();
    let mut start = 0usize;
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'\n' {
            let line = content[start..i].trim_end_matches('\r');
            out.push((line, start, i + 1, true));
            start = i + 1;
        }
        i += 1;
    }
    if start < bytes.len() {
        let line = content[start..].trim_end_matches('\r');
        out.push((line, start, bytes.len(), false));
    }
    out
}

fn parse_push_notifications_with_consumed(
    content: &str,
    game_mode: &str,
    source_file: &str,
) -> (Vec<QuestLogEvent>, usize) {
    const MARKER: &str = "|push-notifications|Got notification |";
    let lines = split_lines_with_byte_ranges(content);
    let mut events = Vec::new();
    let mut consumed_bytes = 0usize;
    let mut i = 0usize;

    while i < lines.len() {
        let (line, line_start, line_end, has_newline) = lines[i];
        let Some(marker_idx) = line.find(MARKER) else {
            if has_newline {
                consumed_bytes = line_end;
            }
            i += 1;
            continue;
        };

        let log_timestamp = line
            .find('|')
            .map(|p| line[..p].trim().to_string())
            .unwrap_or_default();
        let trailing = line[marker_idx + MARKER.len()..].trim();

        let (first_json_line, first_line_has_nl, first_line_end, mut j) =
            if trailing.starts_with('{') {
                (trailing, has_newline, line_end, i + 1)
            } else if i + 1 < lines.len() {
                let (nl, _, n_end, n_nl) = lines[i + 1];
                if nl.trim_start().starts_with('{') {
                    (nl, n_nl, n_end, i + 2)
                } else {
                    if has_newline {
                        consumed_bytes = line_end;
                    }
                    i += 1;
                    continue;
                }
            } else {
                // Header right at EOF without following line yet: wait for next write
                break;
            };

        let mut depth = 0i32;
        let mut in_string = false;
        let mut escaped = false;
        let mut json_buf = String::from(first_json_line);
        advance_json_depth(first_json_line, &mut depth, &mut in_string, &mut escaped);
        let mut last_end = first_line_end;
        let mut last_has_nl = first_line_has_nl;

        while j < lines.len() && depth > 0 {
            let (jl, _, j_end, j_nl) = lines[j];
            json_buf.push('\n');
            json_buf.push_str(jl);
            advance_json_depth(jl, &mut depth, &mut in_string, &mut escaped);
            last_end = j_end;
            last_has_nl = j_nl;
            j += 1;
        }

        if depth > 0 {
            // Incomplete JSON at EOF: keep offset before this block
            let _ = line_start;
            break;
        }

        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&json_buf) {
            let is_new_message = val.get("type").and_then(|v| v.as_str()) == Some("new_message");
            if is_new_message {
                if let Some(msg) = val.get("message").and_then(|v| v.as_object()) {
                    let msg_type = msg.get("type").and_then(|v| v.as_u64());
                    let tpl = msg.get("templateId").and_then(|v| v.as_str());
                    if let (Some(mtype), Some(tpl_str)) = (msg_type, tpl) {
                        if matches!(mtype, 10 | 11 | 12) {
                            let trimmed_tpl = tpl_str.trim();
                            let mut parts = trimmed_tpl.splitn(2, char::is_whitespace);
                            let task_id = parts.next().unwrap_or("");
                            let suffix = parts.next().unwrap_or("").trim();
                            if is_hex24(task_id) {
                                if let Some(kind) = classify_quest_notification(mtype, suffix) {
                                    let dt = msg.get("dt").and_then(|v| v.as_u64()).unwrap_or(0);
                                    events.push(QuestLogEvent {
                                        task_id: task_id.to_string(),
                                        kind: kind.to_string(),
                                        dt,
                                        log_timestamp,
                                        game_mode: game_mode.to_string(),
                                        source_file: source_file.to_string(),
                                        template_id: trimmed_tpl.to_string(),
                                    });
                                }
                            }
                        }
                    }
                }
            }
        }

        if last_has_nl {
            consumed_bytes = last_end;
        } else {
            consumed_bytes = last_end;
        }
        i = j;
    }

    (events, consumed_bytes)
}

fn parse_push_notifications_str(
    content: &str,
    game_mode: &str,
    source_file: &str,
) -> Vec<QuestLogEvent> {
    parse_push_notifications_with_consumed(content, game_mode, source_file).0
}

fn mode_matches_filter(mode: &str, filter: &str) -> bool {
    match filter {
        "pve" => mode == "pve",
        "pvp" => mode == "pvp",
        _ => true,
    }
}

fn format_source_label(path: &Path) -> String {
    let fname = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    if let Some(parent_name) = path
        .parent()
        .and_then(|p| p.file_name())
        .map(|n| n.to_string_lossy().to_string())
    {
        if parent_name.starts_with("log_") {
            return format!("{parent_name}/{fname}");
        }
    }
    fname
}

fn scan_quest_logs_path(root: &Path, mode_filter: &str) -> Result<QuestLogScanResult, String> {
    if !root.exists() {
        return Err(format!(
            "로그 경로를 찾을 수 없습니다: {}",
            root.to_string_lossy()
        ));
    }

    let push_files = collect_push_notification_files(root);
    let mut mode_cache: HashMap<PathBuf, String> = HashMap::new();
    let mut sessions = HashSet::new();
    let mut detected_modes = HashSet::new();
    let mut events = Vec::new();
    let mut files_scanned = 0usize;

    for pf in push_files {
        let parent = pf.parent().unwrap_or(root).to_path_buf();
        let game_mode = mode_cache
            .entry(parent.clone())
            .or_insert_with(|| detect_session_game_mode(&parent))
            .clone();

        if !mode_matches_filter(&game_mode, mode_filter) {
            continue;
        }

        sessions.insert(parent);
        detected_modes.insert(game_mode.clone());
        files_scanned += 1;

        let Ok(bytes) = fs::read(&pf) else {
            continue;
        };
        let text = String::from_utf8_lossy(&bytes);
        let label = format_source_label(&pf);
        events.extend(parse_push_notifications_str(&text, &game_mode, &label));
    }

    events.sort_by(|a, b| {
        a.dt.cmp(&b.dt)
            .then_with(|| a.log_timestamp.cmp(&b.log_timestamp))
            .then_with(|| a.source_file.cmp(&b.source_file))
    });

    let mut final_state: HashMap<String, String> = HashMap::new();
    for ev in &events {
        final_state.insert(ev.task_id.clone(), ev.kind.clone());
    }

    let mut started_task_ids = Vec::new();
    let mut completed_task_ids = Vec::new();
    let mut failed_task_ids = Vec::new();
    for (tid, kind) in final_state {
        match kind.as_str() {
            "completed" => completed_task_ids.push(tid),
            "started" => started_task_ids.push(tid),
            "failed" => failed_task_ids.push(tid),
            _ => {}
        }
    }
    started_task_ids.sort();
    completed_task_ids.sort();
    failed_task_ids.sort();

    let mut modes_vec: Vec<String> = detected_modes.into_iter().collect();
    modes_vec.sort();

    let latest_event_at = events.last().map(|e| e.log_timestamp.clone());

    Ok(QuestLogScanResult {
        resolved_path: root.to_string_lossy().to_string(),
        sessions_scanned: sessions.len(),
        files_scanned,
        total_events: events.len(),
        started_task_ids,
        completed_task_ids,
        failed_task_ids,
        events,
        detected_modes: modes_vec,
        latest_event_at,
    })
}

#[tauri::command]
fn get_default_eft_logs_dir(app: AppHandle) -> String {
    let _ = &app;
    #[cfg(target_os = "windows")]
    {
        let candidates = [
            r"C:\Battlestate Games\Escape from Tarkov\Logs",
            r"C:\Program Files (x86)\Steam\steamapps\common\Escape from Tarkov\Logs",
            r"D:\Battlestate Games\Escape from Tarkov\Logs",
            r"D:\Escape from Tarkov\Logs",
            r"E:\Battlestate Games\Escape from Tarkov\Logs",
        ];
        for c in candidates {
            if Path::new(c).is_dir() {
                return c.to_string();
            }
        }
        return candidates[0].to_string();
    }
    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(home) = app.path().home_dir() {
            let downloads_logs = home.join("Downloads").join("Logs");
            if downloads_logs.is_dir() {
                return downloads_logs.to_string_lossy().to_string();
            }
        }
        String::new()
    }
}

#[tauri::command]
fn scan_quest_logs(
    app: AppHandle,
    path: String,
    game_mode_filter: Option<String>,
) -> Result<QuestLogScanResult, String> {
    if path.trim().is_empty() {
        return Err("EFT Logs 폴더 경로를 입력해주세요.".to_string());
    }
    let resolved = resolve_user_path(&app, &path);
    let filter = game_mode_filter.as_deref().unwrap_or("all");
    scan_quest_logs_path(&resolved, filter)
}

#[tauri::command]
fn stop_quest_log_watcher(
    state: tauri::State<'_, QuestLogWatcherManager>,
) -> Result<QuestLogWatcherStatus, String> {
    let mut guard = state
        .0
        .lock()
        .map_err(|_| "Quest log watcher lock poisoned".to_string())?;
    if let Some(flag) = guard.stop_flag.take() {
        flag.store(true, Ordering::SeqCst);
    }
    guard.status.watching = false;
    Ok(guard.status.clone())
}

#[tauri::command]
fn get_quest_log_watcher_status(
    state: tauri::State<'_, QuestLogWatcherManager>,
) -> Result<QuestLogWatcherStatus, String> {
    let guard = state
        .0
        .lock()
        .map_err(|_| "Quest log watcher lock poisoned".to_string())?;
    Ok(guard.status.clone())
}

#[tauri::command]
fn start_quest_log_watcher(
    app: AppHandle,
    state: tauri::State<'_, QuestLogWatcherManager>,
    path: String,
    game_mode_filter: Option<String>,
) -> Result<QuestLogWatcherStatus, String> {
    let resolved = resolve_user_path(&app, &path);
    let resolved_str = resolved.to_string_lossy().to_string();
    let mode_filter = game_mode_filter.unwrap_or_else(|| "all".to_string());

    {
        let mut guard = state
            .0
            .lock()
            .map_err(|_| "Quest log watcher lock poisoned".to_string())?;
        if let Some(flag) = guard.stop_flag.take() {
            flag.store(true, Ordering::SeqCst);
        }
        guard.status.watching = false;
    }

    if path.trim().is_empty() || (!resolved.is_dir() && !resolved.is_file()) {
        let err_msg = if path.trim().is_empty() {
            "EFT Logs 폴더 경로를 입력해주세요.".to_string()
        } else {
            format!("로그 폴더를 찾을 수 없습니다: {resolved_str}")
        };
        let mut guard = state
            .0
            .lock()
            .map_err(|_| "Quest log watcher lock poisoned".to_string())?;
        guard.status = QuestLogWatcherStatus {
            watching: false,
            path,
            resolved_path: resolved_str,
            files_tracked: 0,
            last_error: Some(err_msg.clone()),
            latest_event: None,
        };
        return Err(err_msg);
    }

    let initial_files = collect_push_notification_files(&resolved);
    let mut file_offsets: HashMap<PathBuf, u64> = HashMap::new();
    for pf in &initial_files {
        let len = fs::metadata(pf).map(|m| m.len()).unwrap_or(0);
        file_offsets.insert(pf.clone(), len);
    }

    let stop_flag = Arc::new(AtomicBool::new(false));
    let thread_stop = Arc::clone(&stop_flag);
    let thread_root = resolved.clone();
    let app_clone = app.clone();

    let status_snapshot = QuestLogWatcherStatus {
        watching: true,
        path,
        resolved_path: resolved_str,
        files_tracked: initial_files.len(),
        last_error: None,
        latest_event: None,
    };

    {
        let mut guard = state
            .0
            .lock()
            .map_err(|_| "Quest log watcher lock poisoned".to_string())?;
        guard.stop_flag = Some(stop_flag);
        guard.status = status_snapshot.clone();
    }

    std::thread::spawn(move || {
        while !thread_stop.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_millis(1500));
            if thread_stop.load(Ordering::SeqCst) {
                break;
            }

            if !thread_root.exists() {
                if let Some(mgr) = app_clone.try_state::<QuestLogWatcherManager>() {
                    if let Ok(mut guard) = mgr.0.lock() {
                        guard.status.last_error =
                            Some("EFT 로그 경로 접근에 실패했습니다.".to_string());
                    }
                }
                continue;
            }

            let files = collect_push_notification_files(&thread_root);
            let tracked_count = files.len();
            let mut new_events: Vec<QuestLogEvent> = Vec::new();

            for pf in files {
                let Ok(meta) = fs::metadata(&pf) else {
                    continue;
                };
                let len = meta.len();
                let prev_offset = match file_offsets.get(&pf).copied() {
                    Some(off) if len < off => 0,
                    Some(off) => off,
                    None => 0,
                };
                if len <= prev_offset {
                    file_offsets.entry(pf).or_insert(len);
                    continue;
                }

                let Ok(mut file) = fs::File::open(&pf) else {
                    continue;
                };
                if file.seek(SeekFrom::Start(prev_offset)).is_err() {
                    continue;
                }
                let mut buf = Vec::new();
                if file.read_to_end(&mut buf).is_err() {
                    continue;
                }
                let chunk = String::from_utf8_lossy(&buf);
                let parent = pf.parent().unwrap_or(&thread_root);
                let game_mode = detect_session_game_mode(parent);
                let label = format_source_label(&pf);
                let (mut parsed, consumed) =
                    parse_push_notifications_with_consumed(&chunk, &game_mode, &label);

                file_offsets.insert(pf, prev_offset + consumed as u64);

                if mode_matches_filter(&game_mode, &mode_filter) && !parsed.is_empty() {
                    new_events.append(&mut parsed);
                }
            }

            if !new_events.is_empty() {
                new_events.sort_by(|a, b| {
                    a.dt.cmp(&b.dt)
                        .then_with(|| a.log_timestamp.cmp(&b.log_timestamp))
                        .then_with(|| a.source_file.cmp(&b.source_file))
                });
                let latest = new_events.last().cloned();
                if let Some(mgr) = app_clone.try_state::<QuestLogWatcherManager>() {
                    if let Ok(mut guard) = mgr.0.lock() {
                        guard.status.files_tracked = tracked_count;
                        guard.status.last_error = None;
                        if latest.is_some() {
                            guard.status.latest_event = latest;
                        }
                    }
                }
                let _ = app_clone.emit("quest-log-events", &new_events);
            } else if let Some(mgr) = app_clone.try_state::<QuestLogWatcherManager>() {
                if let Ok(mut guard) = mgr.0.lock() {
                    guard.status.files_tracked = tracked_count;
                    guard.status.last_error = None;
                }
            }
        }
    });

    Ok(status_snapshot)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(desktop)]
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build());
    #[cfg(not(desktop))]
    let builder = tauri::Builder::default();

    builder
        .manage(WatcherManager::default())
        .manage(QuestLogWatcherManager::default())
        .invoke_handler(tauri::generate_handler![
            load_user_state,
            save_user_state,
            get_app_info,
            get_default_screenshot_dir,
            start_screenshot_watcher,
            stop_screenshot_watcher,
            get_watcher_status,
            scan_latest_screenshot,
            get_default_eft_logs_dir,
            scan_quest_logs,
            start_quest_log_watcher,
            stop_quest_log_watcher,
            get_quest_log_watcher_status
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_user_state_defaults_pin_labels_and_tracker() {
        let legacy_json = r#"{
            "activeQuestIds": ["task-1"],
            "completedQuestIds": [],
            "gameMode": "regular",
            "overlays": {
                "quests": true,
                "pmcExtracts": true,
                "scavExtracts": false,
                "transits": false,
                "locks": false,
                "labels": true,
                "hazards": false
            }
        }"#;

        let parsed: UserState =
            serde_json::from_str(legacy_json).expect("legacy JSON should deserialize cleanly");
        assert_eq!(parsed.active_quest_ids, vec!["task-1"]);
        assert!(parsed.overlays.pin_labels);
        assert!(!parsed.overlays.pmc_spawns);
        assert!(!parsed.overlays.scav_spawns);
        assert!(!parsed.overlays.sniper_scav_spawns);
        assert!(!parsed.overlays.boss_spawns);
        assert!(!parsed.location_tracker.enabled);
        assert!(parsed.location_tracker.auto_switch_floor);
        assert!(parsed.location_tracker.auto_center);
        assert!(parsed.location_tracker.show_trail);
        assert!(parsed.location_tracker.screenshot_dir.is_empty());
        assert!(parsed.hideout_levels.is_empty());
        assert!(parsed.completed_objective_ids.is_empty());
    }

    #[test]
    fn completed_quests_and_hideout_levels_round_trip() {
        let mut state = UserState::default();
        state.completed_quest_ids = vec!["task-a".to_string(), "task-b".to_string()];
        state.completed_objective_ids = vec!["obj-1".to_string(), "obj-2".to_string()];
        state.hideout_levels.insert("station-stash".to_string(), 4);
        state.hideout_levels.insert("station-gen".to_string(), 2);

        let serialized = serde_json::to_string(&state).expect("serialize state");
        assert!(serialized.contains("\"hideoutLevels\""));
        assert!(serialized.contains("\"completedQuestIds\""));
        assert!(serialized.contains("\"completedObjectiveIds\""));

        let deserialized: UserState =
            serde_json::from_str(&serialized).expect("deserialize round-trip");
        assert_eq!(deserialized.completed_quest_ids, vec!["task-a", "task-b"]);
        assert_eq!(deserialized.completed_objective_ids, vec!["obj-1", "obj-2"]);
        assert_eq!(deserialized.hideout_levels.get("station-stash"), Some(&4));
        assert_eq!(deserialized.hideout_levels.get("station-gen"), Some(&2));
    }

    #[test]
    fn location_tracker_round_trips() {
        let mut state = UserState::default();
        state.overlays.pin_labels = false;
        state.location_tracker.enabled = true;
        state.location_tracker.screenshot_dir = r"C:\Users\PMC\Documents\Escape from Tarkov\Screenshots".to_string();
        state.location_tracker.auto_switch_floor = false;
        let serialized = serde_json::to_string(&state).expect("serialize state");
        assert!(serialized.contains("\"pinLabels\":false"));
        assert!(serialized.contains("\"locationTracker\""));
        let deserialized: UserState =
            serde_json::from_str(&serialized).expect("deserialize round-trip");
        assert!(!deserialized.overlays.pin_labels);
        assert!(deserialized.location_tracker.enabled);
        assert!(!deserialized.location_tracker.auto_switch_floor);
        assert_eq!(
            deserialized.location_tracker.screenshot_dir,
            state.location_tracker.screenshot_dir
        );
    }

    #[test]
    fn parses_standard_eft_screenshot_filename() {
        let name = "2025-11-20[14-32]_180.60, 6.80, 149.30_0.00000, 0.38268, 0.00000, 0.92388_16.50 (0).png";
        let parsed = parse_tarkov_screenshot_filename(name, 1234).expect("should parse");
        assert!((parsed.x - 180.60).abs() < 1e-6);
        assert!((parsed.y - 6.80).abs() < 1e-6);
        assert!((parsed.z - 149.30).abs() < 1e-6);
        let yaw = parsed.world_yaw_deg.expect("should compute yaw");
        assert!((yaw - 45.0).abs() < 0.05, "expected ~45 deg, got {yaw}");
        assert_eq!(parsed.timestamp.as_deref(), Some("2025-11-20 14-32"));
    }

    #[test]
    fn parses_compact_and_missing_underscore_variants() {
        let compact = "2024-12-31_23-59-59_-123.45,45.67,-12.34_0.00000,1.00000,0.00000,0.00000_0 (12).png";
        let p1 = parse_tarkov_screenshot_filename(compact, 5).expect("should parse compact");
        assert!((p1.x - -123.45).abs() < 1e-6);
        assert!((p1.y - 45.67).abs() < 1e-6);
        assert!((p1.z - -12.34).abs() < 1e-6);
        assert!((p1.world_yaw_deg.unwrap() - 180.0).abs() < 0.05);

        let no_underscore = "2025-05-01[09-12]-33.20, 28.60, 25.80_0.00000, -0.70711, 0.00000, 0.70711.PNG";
        let p2 = parse_tarkov_screenshot_filename(no_underscore, 6).expect("should parse no_underscore");
        assert!((p2.x - -33.20).abs() < 1e-6);
        assert!((p2.world_yaw_deg.unwrap() - 270.0).abs() < 0.05);
    }

    #[test]
    fn parses_coords_without_quaternion_and_rejects_regular_images() {
        let coords_only = "2023-08-10[12-00]_10.50, 1.25, -40.00 (0).png";
        let parsed = parse_tarkov_screenshot_filename(coords_only, 99).expect("should parse coords only");
        assert!((parsed.x - 10.50).abs() < 1e-6);
        assert!(parsed.world_yaw_deg.is_none());

        assert!(parse_tarkov_screenshot_filename("Screenshot 2025-12-15.png", 99).is_none());
        assert!(parse_tarkov_screenshot_filename("customs-2d.jpg", 99).is_none());
    }

    #[test]
    fn pitch_invariant_quaternion_yaw() {
        // Yaw = +45 deg around world Y, followed by Pitch = +60 deg around local X
        let yaw_half = 45.0_f64.to_radians() / 2.0;
        let pitch_half = 60.0_f64.to_radians() / 2.0;
        let (qy_y, qy_w) = (yaw_half.sin(), yaw_half.cos());
        let (qx_x, qx_w) = (pitch_half.sin(), pitch_half.cos());
        // q = qy * qx
        let rx = qy_w * qx_x;
        let ry = qy_y * qx_w;
        let rz = -qy_y * qx_x;
        let rw = qy_w * qx_w;

        let yaw = quaternion_to_world_yaw_deg(rx, ry, rz, rw).expect("valid quat");
        assert!((yaw - 45.0).abs() < 0.05, "expected ~45 deg under 60deg pitch, got {yaw}");
    }

    #[test]
    fn scans_temp_directory_screenshots() {
        let dir = std::env::temp_dir().join(format!("tarkov_scan_test_{}", now_ms()));
        fs::create_dir_all(&dir).expect("create temp dir");
        fs::write(dir.join("normal_pic.png"), b"").expect("write normal");
        fs::write(
            dir.join("2026-12-15[14-30]_180.60, 6.80, 149.30_0.00000, 0.38268, 0.00000, 0.92388_14.30 (0).png"),
            b"",
        )
        .expect("write older tarkov screenshot");
        std::thread::sleep(Duration::from_millis(20));
        fs::write(
            dir.join("2026-12-15[14-31]_311.00, -1.20, -178.00_0.00000, -0.70711, 0.00000, 0.70711_14.31 (0).png"),
            b"",
        )
        .expect("write newer tarkov screenshot");

        let (seen, count, latest) = scan_directory_screenshots(&dir).expect("scan succeeds");
        assert_eq!(seen.len(), 3);
        assert_eq!(count, 2);
        let newest = latest.expect("latest present");
        assert!((newest.x - 311.0).abs() < 1e-6);
        assert!((newest.y - -1.2).abs() < 1e-6);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn quest_log_sync_defaults_for_legacy_user_state() {
        let legacy_json = r#"{
            "activeQuestIds": ["5936d90786f7742b1420ba5b"],
            "completedQuestIds": [],
            "gameMode": "regular"
        }"#;
        let parsed: UserState =
            serde_json::from_str(legacy_json).expect("legacy JSON should deserialize");
        assert!(!parsed.quest_log_sync.enabled);
        assert!(parsed.quest_log_sync.logs_dir.is_empty());
        assert!(parsed.quest_log_sync.auto_add_started);
        assert!(parsed.quest_log_sync.auto_complete_finished);
        assert!(!parsed.quest_log_sync.auto_complete_prereqs);
        assert_eq!(parsed.quest_log_sync.game_mode_filter, "all");
    }

    #[test]
    fn parses_eft_push_notification_quest_events() {
        let sample = concat!(
            "2026-11-29 18:44:37.889|1.3.5.1.48982|Info|push-notifications|Got notification | UserNotification\n",
            "{\n",
            "  \"type\": \"new_message\",\n",
            "  \"message\": {\n",
            "    \"type\": 12,\n",
            "    \"dt\": 1795945473,\n",
            "    \"text\": \"quest started\",\n",
            "    \"templateId\": \"657315ddab5a49b71f098853 successMessageText\"\n",
            "  }\n",
            "}\n",
            "2026-11-29 18:45:00.000|1.3.5.1.48982|Info|push-notifications|Got notification | UserNotification\n",
            "{\n",
            "  \"type\": \"new_message\",\n",
            "  \"message\": {\n",
            "    \"type\": 10,\n",
            "    \"dt\": 1795945500,\n",
            "    \"text\": \"note with {braces} inside string\",\n",
            "    \"templateId\": \"5967733e86f774602332fc84 description\"\n",
            "  }\n",
            "}\n",
            "2026-11-29 18:46:00.000|1.3.5.1.48982|Info|push-notifications|Got notification | UserNotification\n",
            "{\n",
            "  \"type\": \"new_message\",\n",
            "  \"message\": {\n",
            "    \"type\": 11,\n",
            "    \"dt\": 1795945560,\n",
            "    \"text\": \"failed\",\n",
            "    \"templateId\": \"59689fbd86f7740d137ebfc4 failMessageText\"\n",
            "  }\n",
            "}\n",
            "2026-11-29 18:47:00.000|1.3.5.1.48982|Info|push-notifications|Got notification | RagfairOfferSold\n",
            "{\n",
            "  \"type\": \"RagfairOfferSold\",\n",
            "  \"message\": {\n",
            "    \"type\": 4,\n",
            "    \"dt\": 1795945620,\n",
            "    \"templateId\": \"616052ea3054fc0e2c24ce6e 0\"\n",
            "  }\n",
            "}\n",
            "2026-11-29 18:48:00.000|1.3.5.1.48982|Info|push-notifications|Got notification | PartialTrailing\n",
            "{\n",
            "  \"type\": \"new_message\""
        );

        let (events, consumed) =
            parse_push_notifications_with_consumed(sample, "pve", "test_push-notifications_000.log");
        assert_eq!(events.len(), 3);
        assert_eq!(events[0].task_id, "657315ddab5a49b71f098853");
        assert_eq!(events[0].kind, "completed");
        assert_eq!(events[1].task_id, "5967733e86f774602332fc84");
        assert_eq!(events[1].kind, "started");
        assert_eq!(events[2].task_id, "59689fbd86f7740d137ebfc4");
        assert_eq!(events[2].kind, "failed");
        assert!(consumed < sample.len());
    }

    #[test]
    fn scans_temp_eft_logs_tree_with_mode_filter() {
        let root = std::env::temp_dir().join(format!("tarkov_quest_logs_test_{}", now_ms()));
        let sess_early = root.join("log_2026.11.29_3-13-04_1.0.0");
        let sess_later = root.join("log_2026.11.29_18-18-05_1.0.0");
        fs::create_dir_all(&sess_early).expect("mkdir early");
        fs::create_dir_all(&sess_later).expect("mkdir later");

        let backend_pve = concat!(
            "Info|backend|URL: https://gw-pvp.escapefromtarkov.com/client/game/start\n",
            "Info|backend|URL: https://gw-pvp.escapefromtarkov.com/client/languages\n",
            "Info|backend|URL: https://gw-pve.escapefromtarkov.com/client/game/keepalive\n",
            "Info|backend|URL: https://gw-pve.escapefromtarkov.com/client/profile/status\n",
            "Info|backend|URL: https://gw-pve.escapefromtarkov.com/client/mail/dialog/view\n"
        );
        fs::write(sess_early.join("2026.11.29_3-13-04 backend_000.log"), backend_pve).unwrap();
        fs::write(sess_later.join("2026.11.29_18-18-05 backend_000.log"), backend_pve).unwrap();

        fs::write(
            sess_early.join("2026.11.29_3-13-04 push-notifications_000.log"),
            concat!(
                "2026-11-29 03:15:00.100|1.0|Info|push-notifications|Got notification | Msg\n",
                "{\"type\":\"new_message\",\"message\":{\"type\":10,\"dt\":1000,\"text\":\"quest started\",\"templateId\":\"657315ddab5a49b71f098853 description\"}}\n",
                "2026-11-29 03:16:00.100|1.0|Info|push-notifications|Got notification | Msg\n",
                "{\"type\":\"new_message\",\"message\":{\"type\":10,\"dt\":1010,\"text\":\"quest started\",\"templateId\":\"5936d90786f7742b1420ba5b description\"}}\n"
            ),
        )
        .unwrap();

        fs::write(
            sess_later.join("2026.11.29_18-18-05 push-notifications_000.log"),
            concat!(
                "2026-11-29 18:44:37.889|1.0|Info|push-notifications|Got notification | Msg\n",
                "{\"type\":\"new_message\",\"message\":{\"type\":12,\"dt\":2000,\"text\":\"quest started\",\"templateId\":\"657315ddab5a49b71f098853 successMessageText\"}}\n"
            ),
        )
        .unwrap();

        let scan_pve = scan_quest_logs_path(&root, "pve").expect("scan pve");
        assert_eq!(scan_pve.sessions_scanned, 2);
        assert_eq!(scan_pve.files_scanned, 2);
        assert_eq!(scan_pve.total_events, 3);
        assert_eq!(scan_pve.completed_task_ids, vec!["657315ddab5a49b71f098853"]);
        assert_eq!(scan_pve.started_task_ids, vec!["5936d90786f7742b1420ba5b"]);

        let scan_pvp = scan_quest_logs_path(&root, "pvp").expect("scan pvp");
        assert_eq!(scan_pvp.files_scanned, 0);
        assert_eq!(scan_pvp.total_events, 0);

        let _ = fs::remove_dir_all(&root);
    }
}
