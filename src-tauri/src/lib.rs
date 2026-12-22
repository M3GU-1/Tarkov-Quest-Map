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
    pub btr_stops: bool,
    pub switches: bool,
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
            btr_stops: true,
            switches: true,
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
    pub auto_switch_map: bool,
    pub expiry_alerts_enabled: bool,
    pub auto_switch_profile_by_log: bool,
    pub raid_timer_enabled: bool,
    pub live_trade_alerts_enabled: bool,
    pub audio_alerts_enabled: bool,
    pub audio_volume: u8,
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
            auto_switch_map: true,
            expiry_alerts_enabled: true,
            auto_switch_profile_by_log: true,
            raid_timer_enabled: true,
            live_trade_alerts_enabled: true,
            audio_alerts_enabled: true,
            audio_volume: 70,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ModeProfileState {
    pub active_quest_ids: Vec<String>,
    pub completed_quest_ids: Vec<String>,
    pub completed_objective_ids: Vec<String>,
    pub hideout_levels: HashMap<String, u32>,
    pub dismissed_mail_ids: Vec<String>,
    pub used_cultist_recipe_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ModeProfiles {
    pub regular: ModeProfileState,
    pub pve: ModeProfileState,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HideoutTimerEntry {
    pub id: String,
    pub kind: String,
    pub label: String,
    pub station_name_ko: Option<String>,
    pub icon_link: Option<String>,
    pub started_at_ms: u64,
    pub ends_at_ms: u64,
    pub game_mode: String,
    pub notified: bool,
}

impl Default for HideoutTimerEntry {
    fn default() -> Self {
        Self {
            id: String::new(),
            kind: "custom".to_string(),
            label: String::new(),
            station_name_ko: None,
            icon_link: None,
            started_at_ms: 0,
            ends_at_ms: 0,
            game_mode: "regular".to_string(),
            notified: false,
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
    pub dismissed_mail_ids: Vec<String>,
    pub used_cultist_recipe_ids: Vec<String>,
    pub profiles: Option<ModeProfiles>,
    pub hideout_timers: Vec<HideoutTimerEntry>,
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
            dismissed_mail_ids: vec![],
            used_cultist_recipe_ids: vec![],
            profiles: None,
            hideout_timers: vec![],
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RaidMapDetectedEvent {
    pub map_key: String,
    pub raw_location: String,
    pub raid_mode: String,
    pub game_mode: String,
    pub is_transit: bool,
    pub log_timestamp: String,
    pub source_file: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FleaOfferSoldEvent {
    pub id: String,
    pub offer_id: String,
    pub handbook_id: String,
    pub count: u64,
    pub log_timestamp: String,
    pub game_mode: String,
    pub source_file: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RaidLifecycleEvent {
    pub phase: String,
    pub map_key: Option<String>,
    pub raw_location: Option<String>,
    pub raid_mode: Option<String>,
    pub game_mode: String,
    pub is_transit: bool,
    pub time_variant: Option<String>,
    pub log_timestamp: String,
    pub source_file: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionModeDetectedEvent {
    pub game_mode: String,
    pub log_timestamp: String,
    pub source_file: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RaidHistoryEntry {
    pub id: String,
    pub map_key: String,
    pub raw_location: String,
    pub game_mode: String,
    pub raid_mode: String,
    pub is_group: bool,
    pub started_at: String,
    pub ended_at: Option<String>,
    pub duration_sec: Option<i64>,
    pub loading_sec: Option<i64>,
    pub server_host: Option<String>,
    pub server_region: Option<String>,
    pub short_id: Option<String>,
    pub rtt_ms: Option<f64>,
    pub packet_loss: Option<f64>,
    pub transit_chain: Vec<String>,
    pub session_folder: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MailExpiryAttachment {
    pub tpl: String,
    pub count: u64,
    pub found_in_raid: bool,
    pub durability: Option<f64>,
    pub max_durability: Option<f64>,
    pub slot_id: Option<String>,
    pub parent_id: Option<String>,
    pub item_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MailExpiryItem {
    pub id: String,
    pub message_type: u64,
    pub category: String,
    pub trader_id: String,
    pub dt: u64,
    pub max_storage_time: u64,
    pub expires_at_ms: u64,
    pub log_timestamp: String,
    pub game_mode: String,
    pub source_file: String,
    pub task_id: Option<String>,
    pub buyer_nickname: Option<String>,
    pub sold_item_tpl: Option<String>,
    pub sold_item_count: Option<u64>,
    pub location_raw: Option<String>,
    pub items: Vec<MailExpiryAttachment>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FleaRatingEvent {
    pub id: String,
    pub rating: f64,
    pub is_rating_growing: bool,
    pub log_timestamp: String,
    pub game_mode: String,
    pub source_file: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EftLogInsightsResult {
    pub resolved_path: String,
    pub sessions_scanned: usize,
    pub raids: Vec<RaidHistoryEntry>,
    pub mails: Vec<MailExpiryItem>,
    pub flea_ratings: Vec<FleaRatingEvent>,
    pub detected_modes: Vec<String>,
    pub latest_raid_at: Option<String>,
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

fn is_application_log_file(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    let lower = name.to_ascii_lowercase();
    lower.contains("application") && lower.ends_with(".log")
}

fn collect_log_files_by_predicate(root: &Path, pred: fn(&Path) -> bool) -> Vec<PathBuf> {
    let mut files = Vec::new();
    if root.is_file() {
        if pred(root) {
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
            if pred(&path) {
                files.push(path);
            }
        } else if ft.is_dir() {
            if let Ok(sub_entries) = fs::read_dir(&path) {
                for sub in sub_entries.flatten() {
                    let Ok(sft) = sub.file_type() else {
                        continue;
                    };
                    let sp = sub.path();
                    if sft.is_file() && pred(&sp) {
                        files.push(sp);
                    }
                }
            }
        }
    }
    files.sort();
    files
}

fn collect_push_notification_files(root: &Path) -> Vec<PathBuf> {
    collect_log_files_by_predicate(root, is_push_notifications_log_file)
}

fn collect_application_log_files(root: &Path) -> Vec<PathBuf> {
    collect_log_files_by_predicate(root, is_application_log_file)
}

#[derive(Default)]
struct SessionLogFiles {
    application: Vec<PathBuf>,
    backend: Vec<PathBuf>,
    network_connection: Vec<PathBuf>,
    push_notifications: Vec<PathBuf>,
}

fn collect_session_log_files(root: &Path) -> Vec<(PathBuf, SessionLogFiles)> {
    let mut by_dir: HashMap<PathBuf, SessionLogFiles> = HashMap::new();

    let mut add_file = |path: PathBuf| {
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            return;
        };
        let lower = name.to_ascii_lowercase();
        if !lower.ends_with(".log") {
            return;
        }
        let Some(parent) = path.parent() else {
            return;
        };
        let entry = by_dir.entry(parent.to_path_buf()).or_default();
        if lower.contains("application") {
            entry.application.push(path);
        } else if lower.contains("backend_") {
            entry.backend.push(path);
        } else if lower.contains("network-connection") {
            entry.network_connection.push(path);
        } else if lower.contains("push-notifications") {
            entry.push_notifications.push(path);
        }
    };

    if root.is_file() {
        add_file(root.to_path_buf());
    } else if let Ok(entries) = fs::read_dir(root) {
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            let path = entry.path();
            if ft.is_file() {
                add_file(path);
            } else if ft.is_dir() {
                if let Ok(sub_entries) = fs::read_dir(&path) {
                    for sub in sub_entries.flatten() {
                        if sub.file_type().map(|t| t.is_file()).unwrap_or(false) {
                            add_file(sub.path());
                        }
                    }
                }
            }
        }
    }

    let mut list: Vec<(PathBuf, SessionLogFiles)> = by_dir.into_iter().collect();
    list.sort_by(|a, b| a.0.cmp(&b.0));
    for (_, files) in &mut list {
        files.application.sort();
        files.backend.sort();
        files.network_connection.sort();
        files.push_notifications.sort();
    }
    list
}

fn detect_session_game_mode(dir: &Path) -> String {
    let Ok(entries) = fs::read_dir(dir) else {
        return "unknown".to_string();
    };
    let mut app_paths = Vec::new();
    let mut backend_paths = Vec::new();
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if !ft.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if !name.ends_with(".log") {
            continue;
        }
        if name.contains("application") {
            app_paths.push(entry.path());
        } else if name.contains("backend_") {
            backend_paths.push(entry.path());
        }
    }

    app_paths.sort();
    for ap in app_paths {
        if let Ok(text) = fs::read_to_string(ap) {
            for line in text.lines() {
                if let Some(idx) = line.find("Session mode:") {
                    let mode_val = line[idx + "Session mode:".len()..].trim().to_ascii_lowercase();
                    if mode_val == "pve" {
                        return "pve".to_string();
                    }
                    if mode_val == "regular" || mode_val == "pvp" {
                        return "pvp".to_string();
                    }
                }
            }
        }
    }

    let mut pve_count = 0usize;
    let mut pvp_count = 0usize;
    for bp in backend_paths {
        if let Ok(text) = fs::read_to_string(bp) {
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

pub fn normalize_eft_map_key(raw: &str) -> Option<&'static str> {
    let mut s = raw.trim().to_ascii_lowercase();
    if let Some(idx) = s.rfind('/') {
        s = s[idx + 1..].to_string();
    }
    if let Some(idx) = s.rfind('\\') {
        s = s[idx + 1..].to_string();
    }
    for suffix in [".scenespreset.asset", ".bundle"] {
        if let Some(stripped) = s.strip_suffix(suffix) {
            s = stripped.to_string();
        }
    }
    if let Some(stripped) = s.strip_suffix("_preset") {
        s = stripped.to_string();
    }
    let clean = s.trim();
    match clean {
        "factory4_day" | "factory4_night" | "factory_day" | "factory_night" | "factory" => {
            Some("factory")
        }
        "bigmap" | "customs" => Some("customs"),
        "woods" => Some("woods"),
        "lighthouse" => Some("lighthouse"),
        "shoreline" => Some("shoreline"),
        "rezervbase" | "rezerv_base" | "reserve" | "reserve_base" | "rezerv" => Some("reserve"),
        "interchange" | "shopping_mall" => Some("interchange"),
        "tarkovstreets" | "streets" | "city" | "streets-of-tarkov" => Some("streets-of-tarkov"),
        "laboratory" | "lab" | "labs" | "the-lab" => Some("the-lab"),
        "sandbox" | "sandbox_high" | "sandbox_start" | "sandbox_sl" | "ground-zero"
        | "groundzero" => Some("ground-zero"),
        "terminal" => Some("terminal"),
        "labyrinth" | "the-labyrinth" => Some("the-labyrinth"),
        "icebreaker" => Some("icebreaker"),
        _ => None,
    }
}

fn parse_server_region(sid: &str) -> (Option<String>, Option<String>) {
    let trimmed = sid.trim();
    if trimmed.is_empty() {
        return (None, None);
    }
    let host = trimmed.split('_').next().unwrap_or("").trim();
    if host.is_empty() {
        return (None, None);
    }
    let lower = host.to_ascii_lowercase();
    let region = if lower.starts_with("jp-tk") {
        "JP Tokyo".to_string()
    } else if lower.starts_with("jp-") {
        "JP".to_string()
    } else if lower.starts_with("kr-") {
        "KR Seoul".to_string()
    } else if lower.starts_with("sg-") {
        "SG Singapore".to_string()
    } else if lower.starts_with("hk-") {
        "HK Hong Kong".to_string()
    } else if lower.starts_with("us-") {
        "US".to_string()
    } else if lower.starts_with("eu-") {
        "EU".to_string()
    } else if lower.starts_with("ru-") {
        "RU".to_string()
    } else if lower.starts_with("au-") {
        "AU".to_string()
    } else if let Some(prefix) = lower.split('-').next() {
        if !prefix.is_empty() && prefix.len() <= 4 {
            prefix.to_ascii_uppercase()
        } else {
            host.to_string()
        }
    } else {
        host.to_string()
    };
    (Some(host.to_string()), Some(region))
}

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = y - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

fn parse_log_ts_secs(ts: &str) -> Option<i64> {
    let trimmed = ts.trim();
    if trimmed.len() < 19 {
        return None;
    }
    let y: i64 = trimmed.get(0..4)?.parse().ok()?;
    let m: i64 = trimmed.get(5..7)?.parse().ok()?;
    let d: i64 = trimmed.get(8..10)?.parse().ok()?;
    let hh: i64 = trimmed.get(11..13)?.parse().ok()?;
    let mm: i64 = trimmed.get(14..16)?.parse().ok()?;
    let ss: i64 = trimmed.get(17..19)?.parse().ok()?;
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) || hh > 23 || mm > 59 || ss > 59 {
        return None;
    }
    Some(days_from_civil(y, m, d) * 86_400 + hh * 3600 + mm * 60 + ss)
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

fn parse_mail_expiry_item(
    val: &serde_json::Value,
    msg: &serde_json::Map<String, serde_json::Value>,
    log_timestamp: &str,
    game_mode: &str,
    source_file: &str,
) -> Option<MailExpiryItem> {
    let has_rewards = msg.get("hasRewards").and_then(|v| v.as_bool()).unwrap_or(false);
    let dt = msg.get("dt").and_then(|v| v.as_u64()).unwrap_or(0);
    let max_storage = msg.get("maxStorageTime").and_then(|v| v.as_u64()).unwrap_or(0);
    let msg_type = msg.get("type").and_then(|v| v.as_u64()).unwrap_or(0);

    // Ignore type == 2 (insurance dispatch / MIA-KIA proxy) and mails without rewards or expiry.
    if !has_rewards || dt == 0 || max_storage == 0 || msg_type == 2 {
        return None;
    }

    let tpl_str = msg
        .get("templateId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    let sys_data = msg.get("systemData").and_then(|v| v.as_object());

    let category = match msg_type {
        8 => "insurance",
        4 => {
            let has_sold_item = sys_data.and_then(|s| s.get("soldItem")).is_some();
            if has_sold_item || tpl_str.starts_with("5bdabfb886f7743e152e867e") {
                "flea_sale"
            } else {
                "flea_return"
            }
        }
        10 | 12 => "quest_reward",
        15 => "btr_delivery",
        _ => {
            let sender_id = msg
                .get("uid")
                .and_then(|v| v.as_str())
                .or_else(|| val.get("dialogId").and_then(|v| v.as_str()))
                .unwrap_or("");
            if sender_id == "656f0f98d80a697f855d34b1" {
                "btr_delivery"
            } else {
                "system"
            }
        }
    };

    let task_id = if category == "quest_reward" {
        let first_tok = tpl_str.split_whitespace().next().unwrap_or("");
        if is_hex24(first_tok) {
            Some(first_tok.to_string())
        } else {
            None
        }
    } else {
        None
    };

    let mut items = Vec::new();
    if let Some(arr) = msg
        .get("items")
        .and_then(|i| i.get("data"))
        .and_then(|d| d.as_array())
    {
        for raw_item in arr {
            let Some(obj) = raw_item.as_object() else {
                continue;
            };
            let Some(tpl) = obj.get("_tpl").and_then(|v| v.as_str()) else {
                continue;
            };
            if tpl.is_empty() {
                continue;
            }
            let upd = obj.get("upd").and_then(|v| v.as_object());
            let count = upd
                .and_then(|u| u.get("StackObjectsCount"))
                .and_then(|v| v.as_u64())
                .unwrap_or(1);
            let found_in_raid = upd
                .and_then(|u| u.get("SpawnedInSession"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let rep = upd
                .and_then(|u| u.get("Repairable"))
                .and_then(|v| v.as_object());
            let durability = rep.and_then(|r| r.get("Durability")).and_then(|v| v.as_f64());
            let max_durability = rep
                .and_then(|r| r.get("MaxDurability"))
                .and_then(|v| v.as_f64());
            let slot_id = obj
                .get("slotId")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let parent_id = obj
                .get("parentId")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let item_id = obj
                .get("_id")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());

            items.push(MailExpiryAttachment {
                tpl: tpl.to_string(),
                count,
                found_in_raid,
                durability,
                max_durability,
                slot_id,
                parent_id,
                item_id,
            });
        }
    }

    let id = msg
        .get("_id")
        .and_then(|v| v.as_str())
        .or_else(|| val.get("eventId").and_then(|v| v.as_str()))
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("{source_file}:{dt}:{msg_type}"));

    let trader_id = msg
        .get("uid")
        .and_then(|v| v.as_str())
        .or_else(|| val.get("dialogId").and_then(|v| v.as_str()))
        .unwrap_or("")
        .to_string();

    let buyer_nickname = sys_data
        .and_then(|s| s.get("buyerNickname"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let sold_item_tpl = sys_data
        .and_then(|s| s.get("soldItem"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let sold_item_count = sys_data
        .and_then(|s| s.get("itemCount"))
        .and_then(|v| v.as_u64());
    let location_raw = sys_data
        .and_then(|s| s.get("location"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let expires_at_ms = dt.saturating_add(max_storage).saturating_mul(1000);

    Some(MailExpiryItem {
        id,
        message_type: msg_type,
        category: category.to_string(),
        trader_id,
        dt,
        max_storage_time: max_storage,
        expires_at_ms,
        log_timestamp: log_timestamp.to_string(),
        game_mode: game_mode.to_string(),
        source_file: source_file.to_string(),
        task_id,
        buyer_nickname,
        sold_item_tpl,
        sold_item_count,
        location_raw,
        items,
    })
}

struct ParsedPushNotifications {
    quests: Vec<QuestLogEvent>,
    mails: Vec<MailExpiryItem>,
    match_overs: Vec<(String, String)>,
    flea_ratings: Vec<FleaRatingEvent>,
    flea_sales: Vec<FleaOfferSoldEvent>,
    raid_events: Vec<RaidLifecycleEvent>,
    consumed_bytes: usize,
}

fn parse_push_notifications_extended_with_consumed(
    content: &str,
    game_mode: &str,
    source_file: &str,
) -> ParsedPushNotifications {
    const MARKER: &str = "|push-notifications|Got notification |";
    let lines = split_lines_with_byte_ranges(content);
    let mut events = Vec::new();
    let mut mails = Vec::new();
    let mut match_overs = Vec::new();
    let mut flea_ratings = Vec::new();
    let mut flea_sales = Vec::new();
    let mut raid_events = Vec::new();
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
            let top_type = val.get("type").and_then(|v| v.as_str());
            if top_type == Some("userMatchOver") {
                if let Some(sid) = val.get("sid").and_then(|v| v.as_str()) {
                    let sid_trimmed = sid.trim();
                    if !sid_trimmed.is_empty() && !log_timestamp.is_empty() {
                        match_overs.push((sid_trimmed.to_string(), log_timestamp.clone()));
                    }
                }
                let raw_loc = val
                    .get("location")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
                let map_key = raw_loc
                    .as_deref()
                    .and_then(normalize_eft_map_key)
                    .map(|s| s.to_string());
                let raid_mode = val
                    .get("raidMode")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                raid_events.push(RaidLifecycleEvent {
                    phase: "ended".to_string(),
                    map_key,
                    raw_location: raw_loc,
                    raid_mode,
                    game_mode: game_mode.to_string(),
                    is_transit: false,
                    time_variant: None,
                    log_timestamp: log_timestamp.clone(),
                    source_file: source_file.to_string(),
                });
            } else if top_type == Some("userConfirmed") {
                let raw_loc = val
                    .get("location")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
                let map_key = raw_loc
                    .as_deref()
                    .and_then(normalize_eft_map_key)
                    .map(|s| s.to_string());
                let raid_mode = val
                    .get("raidMode")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                raid_events.push(RaidLifecycleEvent {
                    phase: "matched".to_string(),
                    map_key,
                    raw_location: raw_loc,
                    raid_mode,
                    game_mode: game_mode.to_string(),
                    is_transit: false,
                    time_variant: None,
                    log_timestamp: log_timestamp.clone(),
                    source_file: source_file.to_string(),
                });
            } else if top_type == Some("groupMatchRaidSettings") {
                if let Some(rs) = val.get("raidSettings").and_then(|v| v.as_object()) {
                    let raw_loc = rs
                        .get("location")
                        .and_then(|v| v.as_str())
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty());
                    let map_key = raw_loc
                        .as_deref()
                        .and_then(normalize_eft_map_key)
                        .map(|s| s.to_string());
                    let raid_mode = rs
                        .get("raidMode")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    let time_variant = rs
                        .get("timeVariant")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    raid_events.push(RaidLifecycleEvent {
                        phase: "matching".to_string(),
                        map_key,
                        raw_location: raw_loc,
                        raid_mode,
                        game_mode: game_mode.to_string(),
                        is_transit: false,
                        time_variant,
                        log_timestamp: log_timestamp.clone(),
                        source_file: source_file.to_string(),
                    });
                }
            } else if top_type == Some("RagfairOfferSold") {
                if let Some(handbook_id) = val.get("handbookId").and_then(|v| v.as_str()) {
                    let count = val.get("count").and_then(|v| v.as_u64()).unwrap_or(1);
                    let offer_id = val
                        .get("offerId")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    let id = val
                        .get("eventId")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string())
                        .unwrap_or_else(|| format!("{source_file}:{log_timestamp}:{offer_id}:{handbook_id}"));
                    flea_sales.push(FleaOfferSoldEvent {
                        id,
                        offer_id,
                        handbook_id: handbook_id.to_string(),
                        count,
                        log_timestamp: log_timestamp.clone(),
                        game_mode: game_mode.to_string(),
                        source_file: source_file.to_string(),
                    });
                }
            } else if top_type == Some("RagfairNewRating") {
                if let Some(rating) = val.get("rating").and_then(|v| v.as_f64()) {
                    let is_rating_growing = val
                        .get("isRatingGrowing")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(true);
                    let id = val
                        .get("eventId")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string())
                        .unwrap_or_else(|| format!("{source_file}:{log_timestamp}:{rating}"));
                    flea_ratings.push(FleaRatingEvent {
                        id,
                        rating,
                        is_rating_growing,
                        log_timestamp: log_timestamp.clone(),
                        game_mode: game_mode.to_string(),
                        source_file: source_file.to_string(),
                    });
                }
            } else if top_type == Some("new_message") {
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
                                        log_timestamp: log_timestamp.clone(),
                                        game_mode: game_mode.to_string(),
                                        source_file: source_file.to_string(),
                                        template_id: trimmed_tpl.to_string(),
                                    });
                                }
                            }
                        }
                    }
                    if let Some(mail) =
                        parse_mail_expiry_item(&val, msg, &log_timestamp, game_mode, source_file)
                    {
                        mails.push(mail);
                    }
                }
            }
        }

        let _ = last_has_nl;
        consumed_bytes = last_end;
        i = j;
    }

    ParsedPushNotifications {
        quests: events,
        mails,
        match_overs,
        flea_ratings,
        flea_sales,
        raid_events,
        consumed_bytes,
    }
}

fn parse_push_notifications_with_consumed(
    content: &str,
    game_mode: &str,
    source_file: &str,
) -> (Vec<QuestLogEvent>, usize) {
    let parsed = parse_push_notifications_extended_with_consumed(content, game_mode, source_file);
    (parsed.quests, parsed.consumed_bytes)
}

fn extract_after_key<'a>(s: &'a str, key: &str, delims: &[char]) -> Option<&'a str> {
    let start = s.find(key)? + key.len();
    let rest = s[start..].trim_start();
    let end = rest
        .find(|c: char| delims.contains(&c))
        .unwrap_or(rest.len());
    let val = rest[..end].trim();
    if val.is_empty() {
        None
    } else {
        Some(val)
    }
}

fn split_log_body(line: &str) -> (&str, &str) {
    let mut pipe_count = 0usize;
    let mut first_pipe = None;
    for (idx, ch) in line.char_indices() {
        if ch == '|' {
            if first_pipe.is_none() {
                first_pipe = Some(idx);
            }
            pipe_count += 1;
            if pipe_count == 4 {
                let ts = first_pipe.map(|p| line[..p].trim()).unwrap_or("");
                return (ts, line[idx + 1..].trim());
            }
        }
    }
    let ts = first_pipe.map(|p| line[..p].trim()).unwrap_or("");
    (ts, line.trim())
}

fn parse_transit_locations(body: &str) -> Vec<String> {
    let Some(idx) = body.find("Locations:") else {
        return vec![];
    };
    let rest = body[idx + "Locations:".len()..].trim();
    rest.split("->")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .collect()
}

struct ParsedApplicationEvents {
    maps: Vec<RaidMapDetectedEvent>,
    raid_events: Vec<RaidLifecycleEvent>,
    session_modes: Vec<SessionModeDetectedEvent>,
    consumed_bytes: usize,
}

fn parse_application_events_with_consumed(
    content: &str,
    game_mode: &str,
    source_file: &str,
) -> ParsedApplicationEvents {
    let lines = split_lines_with_byte_ranges(content);
    let mut maps = Vec::new();
    let mut raid_events = Vec::new();
    let mut session_modes = Vec::new();
    let mut consumed = 0usize;

    for (line, _, line_end, has_newline) in lines {
        if !has_newline {
            break;
        }
        consumed = line_end;
        let (ts_raw, body) = split_log_body(line);
        let log_timestamp = ts_raw.to_string();

        if let Some(idx) = body.find("Session mode:") {
            let mode_val = body[idx + "Session mode:".len()..].trim().to_ascii_lowercase();
            let normalized = if mode_val == "pve" {
                Some("pve")
            } else if mode_val == "regular" || mode_val == "pvp" {
                Some("regular")
            } else {
                None
            };
            if let Some(nm) = normalized {
                session_modes.push(SessionModeDetectedEvent {
                    game_mode: nm.to_string(),
                    log_timestamp: log_timestamp.clone(),
                    source_file: source_file.to_string(),
                });
            }
        } else if body.starts_with("Matching with group id:") {
            raid_events.push(RaidLifecycleEvent {
                phase: "matching".to_string(),
                map_key: None,
                raw_location: None,
                raid_mode: None,
                game_mode: game_mode.to_string(),
                is_transit: false,
                time_variant: None,
                log_timestamp,
                source_file: source_file.to_string(),
            });
        } else if body.contains("scene preset path:") {
            let rcid = extract_after_key(body, "rcid:", &[' ', '\t']);
            let bundle = extract_after_key(body, "scene preset path:", &[' ', '\t']);
            let raw_loc = rcid.or(bundle).unwrap_or("");
            if let Some(mk) = rcid
                .and_then(normalize_eft_map_key)
                .or_else(|| bundle.and_then(normalize_eft_map_key))
            {
                maps.push(RaidMapDetectedEvent {
                    map_key: mk.to_string(),
                    raw_location: raw_loc.to_string(),
                    raid_mode: "Local".to_string(),
                    game_mode: game_mode.to_string(),
                    is_transit: false,
                    log_timestamp: log_timestamp.clone(),
                    source_file: source_file.to_string(),
                });
                raid_events.push(RaidLifecycleEvent {
                    phase: "loading".to_string(),
                    map_key: Some(mk.to_string()),
                    raw_location: Some(raw_loc.to_string()),
                    raid_mode: Some("Local".to_string()),
                    game_mode: game_mode.to_string(),
                    is_transit: false,
                    time_variant: None,
                    log_timestamp,
                    source_file: source_file.to_string(),
                });
            }
        } else if body.contains("TRACE-NetworkGameCreate profileStatus:") {
            if let Some(loc) = extract_after_key(body, "Location:", &[',', '\'']) {
                if let Some(mk) = normalize_eft_map_key(loc) {
                    maps.push(RaidMapDetectedEvent {
                        map_key: mk.to_string(),
                        raw_location: loc.to_string(),
                        raid_mode: "Online".to_string(),
                        game_mode: game_mode.to_string(),
                        is_transit: false,
                        log_timestamp: log_timestamp.clone(),
                        source_file: source_file.to_string(),
                    });
                    raid_events.push(RaidLifecycleEvent {
                        phase: "matched".to_string(),
                        map_key: Some(mk.to_string()),
                        raw_location: Some(loc.to_string()),
                        raid_mode: Some("Online".to_string()),
                        game_mode: game_mode.to_string(),
                        is_transit: false,
                        time_variant: None,
                        log_timestamp,
                        source_file: source_file.to_string(),
                    });
                }
            }
        } else if body.starts_with("MatchingCompleted:") {
            raid_events.push(RaidLifecycleEvent {
                phase: "matched".to_string(),
                map_key: None,
                raw_location: None,
                raid_mode: None,
                game_mode: game_mode.to_string(),
                is_transit: false,
                time_variant: None,
                log_timestamp,
                source_file: source_file.to_string(),
            });
        } else if body.contains("[Transit] Flag:") && body.contains("Locations:") {
            let count = extract_after_key(body, "Count:", &[',', ' '])
                .and_then(|v| v.parse::<u32>().ok())
                .unwrap_or(0);
            let locs = parse_transit_locations(body);
            if let Some(last_loc) = locs.last() {
                if let Some(mk) = normalize_eft_map_key(last_loc) {
                    let is_transit = count > 0 || locs.len() > 1;
                    maps.push(RaidMapDetectedEvent {
                        map_key: mk.to_string(),
                        raw_location: last_loc.clone(),
                        raid_mode: "Local".to_string(),
                        game_mode: game_mode.to_string(),
                        is_transit,
                        log_timestamp: log_timestamp.clone(),
                        source_file: source_file.to_string(),
                    });
                    raid_events.push(RaidLifecycleEvent {
                        phase: "loading".to_string(),
                        map_key: Some(mk.to_string()),
                        raw_location: Some(last_loc.clone()),
                        raid_mode: Some("Local".to_string()),
                        game_mode: game_mode.to_string(),
                        is_transit,
                        time_variant: None,
                        log_timestamp,
                        source_file: source_file.to_string(),
                    });
                }
            }
        } else if body.starts_with("GameStarted:") {
            raid_events.push(RaidLifecycleEvent {
                phase: "deployed".to_string(),
                map_key: None,
                raw_location: None,
                raid_mode: None,
                game_mode: game_mode.to_string(),
                is_transit: false,
                time_variant: None,
                log_timestamp,
                source_file: source_file.to_string(),
            });
        } else if body.contains("Network game matching cancelled")
            || body.contains("Local game matching cancelled")
            || body.contains("Network game matching aborted")
        {
            raid_events.push(RaidLifecycleEvent {
                phase: "cancelled".to_string(),
                map_key: None,
                raw_location: None,
                raid_mode: None,
                game_mode: game_mode.to_string(),
                is_transit: false,
                time_variant: None,
                log_timestamp,
                source_file: source_file.to_string(),
            });
        } else if body.starts_with("PrepareSelectedProfileLocally") {
            raid_events.push(RaidLifecycleEvent {
                phase: "ended".to_string(),
                map_key: None,
                raw_location: None,
                raid_mode: None,
                game_mode: game_mode.to_string(),
                is_transit: false,
                time_variant: None,
                log_timestamp,
                source_file: source_file.to_string(),
            });
        }
    }

    ParsedApplicationEvents {
        maps,
        raid_events,
        session_modes,
        consumed_bytes: consumed,
    }
}

#[cfg(test)]
fn parse_application_map_events_with_consumed(
    content: &str,
    game_mode: &str,
    source_file: &str,
) -> (Vec<RaidMapDetectedEvent>, usize) {
    let parsed = parse_application_events_with_consumed(content, game_mode, source_file);
    (parsed.maps, parsed.consumed_bytes)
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

struct PendingRaidParse {
    load_epoch: Option<i64>,
    map_key: Option<String>,
    raw_location: String,
    raid_mode: String,
    is_group: bool,
    addr: Option<String>,
    sid: Option<String>,
    short_id: Option<String>,
    transit_chain: Vec<String>,
}

struct ParsedRaidRaw {
    entry: RaidHistoryEntry,
    started_epoch: i64,
    fallback_end_epoch: Option<i64>,
    fallback_end_str: Option<String>,
    addr: Option<String>,
    sid: Option<String>,
}

fn scan_eft_log_insights_path(
    root: &Path,
    mode_filter: &str,
) -> Result<EftLogInsightsResult, String> {
    if !root.exists() {
        return Err(format!(
            "로그 경로를 찾을 수 없습니다: {}",
            root.to_string_lossy()
        ));
    }

    let sessions = collect_session_log_files(root);
    let mut sessions_scanned = 0usize;
    let mut detected_modes = HashSet::new();
    let mut all_raids: Vec<RaidHistoryEntry> = Vec::new();
    let mut mails_by_id: HashMap<String, MailExpiryItem> = HashMap::new();
    let mut ratings_by_id: HashMap<String, FleaRatingEvent> = HashMap::new();

    for (dir_path, files) in sessions {
        if files.application.is_empty() && files.push_notifications.is_empty() {
            continue;
        }
        let game_mode = detect_session_game_mode(&dir_path);
        if !mode_matches_filter(&game_mode, mode_filter) {
            continue;
        }
        sessions_scanned += 1;
        detected_modes.insert(game_mode.clone());
        let session_folder = dir_path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "Logs".to_string());

        // 1. Collect /client/match/local/end timestamps from backend logs
        let mut local_ends: Vec<(i64, String)> = Vec::new();
        for bp in &files.backend {
            let Ok(bytes) = fs::read(bp) else {
                continue;
            };
            let text = String::from_utf8_lossy(&bytes);
            for line in text.lines() {
                if line.contains("---> Request HTTPS") && line.contains("/client/match/local/end") {
                    let ts_str = line.split('|').next().unwrap_or("").trim();
                    if let Some(ep) = parse_log_ts_secs(ts_str) {
                        local_ends.push((ep, ts_str.to_string()));
                    }
                }
            }
        }
        local_ends.sort_by_key(|x| x.0);

        // 2. Collect network-connection disconnect and RTT statistics per server addr
        let mut nc_disconnects: HashMap<String, Vec<(i64, String)>> = HashMap::new();
        let mut nc_stats: HashMap<String, Vec<(i64, f64, f64)>> = HashMap::new();
        for np in &files.network_connection {
            let Ok(bytes) = fs::read(np) else {
                continue;
            };
            let text = String::from_utf8_lossy(&bytes);
            for line in text.lines() {
                let (ts_str, body) = split_log_body(line);
                let Some(ep) = parse_log_ts_secs(ts_str) else {
                    continue;
                };
                if body.starts_with("Statistics (") {
                    if let Some(addr) = extract_after_key(body, "address:", &[',', ')']) {
                        let rtt = extract_after_key(body, "rtt:", &[',', ')'])
                            .and_then(|v| v.parse::<f64>().ok())
                            .unwrap_or(0.0);
                        let lose = extract_after_key(body, "lose:", &[',', ')'])
                            .and_then(|v| v.parse::<f64>().ok())
                            .map(|v| v.max(0.0))
                            .unwrap_or(0.0);
                        nc_stats
                            .entry(addr.to_string())
                            .or_default()
                            .push((ep, rtt, lose));
                    }
                } else if body.starts_with("Disconnect (") {
                    if let Some(addr) = extract_after_key(body, "address:", &[',', ')']) {
                        nc_disconnects
                            .entry(addr.to_string())
                            .or_default()
                            .push((ep, ts_str.to_string()));
                    }
                }
            }
        }
        for v in nc_disconnects.values_mut() {
            v.sort_by_key(|x| x.0);
        }
        for v in nc_stats.values_mut() {
            v.sort_by_key(|x| x.0);
        }

        // 3. Collect push-notification mail expiry items, flea ratings, and userMatchOver timestamps
        let mut match_overs: HashMap<String, Vec<(i64, String)>> = HashMap::new();
        for pf in &files.push_notifications {
            let Ok(bytes) = fs::read(pf) else {
                continue;
            };
            let text = String::from_utf8_lossy(&bytes);
            let label = format_source_label(pf);
            let parsed_pn =
                parse_push_notifications_extended_with_consumed(&text, &game_mode, &label);
            for mail in parsed_pn.mails {
                mails_by_id.insert(mail.id.clone(), mail);
            }
            for rating in parsed_pn.flea_ratings {
                ratings_by_id.insert(rating.id.clone(), rating);
            }
            for (sid, ts_str) in parsed_pn.match_overs {
                if let Some(ep) = parse_log_ts_secs(&ts_str) {
                    match_overs.entry(sid).or_default().push((ep, ts_str));
                }
            }
        }

        // 4. Parse application logs sequentially for raids
        let mut session_raids: Vec<ParsedRaidRaw> = Vec::new();
        let mut pending: Option<PendingRaidParse> = None;
        let mut group_active = false;

        for ap in &files.application {
            let Ok(bytes) = fs::read(ap) else {
                continue;
            };
            let text = String::from_utf8_lossy(&bytes);
            for line in text.lines() {
                let (ts_str, body) = split_log_body(line);
                let ts_ep = parse_log_ts_secs(ts_str);

                if let Some(grp_val) = body.strip_prefix("Matching with group id:") {
                    group_active = !grp_val.trim().is_empty();
                    continue;
                }

                if body.contains("scene preset path:") {
                    let rcid = extract_after_key(body, "rcid:", &[' ', '\t']);
                    let bundle = extract_after_key(body, "scene preset path:", &[' ', '\t']);
                    let map_key = rcid
                        .and_then(normalize_eft_map_key)
                        .or_else(|| bundle.and_then(normalize_eft_map_key))
                        .map(|s| s.to_string());
                    let raw_location = rcid.or(bundle).unwrap_or("").to_string();
                    pending = Some(PendingRaidParse {
                        load_epoch: ts_ep,
                        map_key,
                        raw_location,
                        raid_mode: "Local".to_string(),
                        is_group: group_active,
                        addr: None,
                        sid: None,
                        short_id: None,
                        transit_chain: Vec::new(),
                    });
                } else if let Some(ref mut cur) = pending {
                    if body.contains("Network game matching cancelled")
                        || body.contains("Local game matching cancelled")
                        || body.contains("Network game matching aborted")
                    {
                        pending = None;
                        group_active = false;
                    } else if body.contains("TRACE-NetworkGameCreate profileStatus:") {
                        cur.raid_mode = "Online".to_string();
                        if let Some(loc) = extract_after_key(body, "Location:", &[',', '\'']) {
                            cur.raw_location = loc.to_string();
                            if let Some(mk) = normalize_eft_map_key(loc) {
                                cur.map_key = Some(mk.to_string());
                            }
                        }
                        if let (Some(ip), Some(port)) = (
                            extract_after_key(body, "Ip:", &[',', '\'']),
                            extract_after_key(body, "Port:", &[',', '\'']),
                        ) {
                            cur.addr = Some(format!("{ip}:{port}"));
                        }
                        if let Some(sid) = extract_after_key(body, "Sid:", &[',', '\'']) {
                            cur.sid = Some(sid.to_string());
                        }
                        if let Some(sh) = extract_after_key(body, "shortId:", &[',', '\'']) {
                            cur.short_id = Some(sh.to_string());
                        }
                    } else if body.contains("[Transit] Flag:") && body.contains("Locations:") {
                        let locs = parse_transit_locations(body);
                        let mut chain = Vec::new();
                        for l in &locs {
                            let mk = normalize_eft_map_key(l)
                                .map(|s| s.to_string())
                                .unwrap_or_else(|| l.clone());
                            chain.push(mk);
                        }
                        if let Some(last_loc) = locs.last() {
                            cur.raw_location = last_loc.clone();
                            if let Some(mk) = normalize_eft_map_key(last_loc) {
                                cur.map_key = Some(mk.to_string());
                            }
                        }
                        if cur.raid_mode != "Online" {
                            cur.raid_mode = "Local".to_string();
                        }
                        cur.transit_chain = chain;
                    } else if body.starts_with("GameStarted:") {
                        let cur = pending.take().unwrap();
                        group_active = false;
                        if let (Some(map_key), Some(start_ep)) = (cur.map_key, ts_ep) {
                            let loading_sec = cur.load_epoch.and_then(|le| {
                                let d = start_ep - le;
                                if (0..=1800).contains(&d) {
                                    Some(d)
                                } else {
                                    None
                                }
                            });
                            let (server_host, server_region) = cur
                                .sid
                                .as_deref()
                                .map(parse_server_region)
                                .unwrap_or((None, None));
                            let id = cur.sid.clone().unwrap_or_else(|| {
                                format!("{session_folder}:{ts_str}:{map_key}")
                            });
                            session_raids.push(ParsedRaidRaw {
                                entry: RaidHistoryEntry {
                                    id,
                                    map_key,
                                    raw_location: cur.raw_location,
                                    game_mode: game_mode.clone(),
                                    raid_mode: cur.raid_mode,
                                    is_group: cur.is_group,
                                    started_at: ts_str.to_string(),
                                    ended_at: None,
                                    duration_sec: None,
                                    loading_sec,
                                    server_host,
                                    server_region,
                                    short_id: cur.short_id,
                                    rtt_ms: None,
                                    packet_loss: None,
                                    transit_chain: cur.transit_chain,
                                    session_folder: session_folder.clone(),
                                },
                                started_epoch: start_ep,
                                fallback_end_epoch: None,
                                fallback_end_str: None,
                                addr: cur.addr,
                                sid: cur.sid,
                            });
                        }
                    }
                }

                if body.starts_with("PrepareSelectedProfileLocally") {
                    if let (Some(last), Some(ep)) = (session_raids.last_mut(), ts_ep) {
                        if last.fallback_end_epoch.is_none() && ep > last.started_epoch + 5 {
                            last.fallback_end_epoch = Some(ep);
                            last.fallback_end_str = Some(ts_str.to_string());
                        }
                    }
                }
            }
        }

        // 5. Refine end times and network stats cleanly bounded per raid
        let mut used_local_end_idx = 0usize;
        let len = session_raids.len();
        for idx in 0..len {
            let next_start = if idx + 1 < len {
                Some(session_raids[idx + 1].started_epoch)
            } else {
                None
            };
            let r = &mut session_raids[idx];
            let upper = next_start
                .unwrap_or(r.started_epoch + 10_800)
                .min(r.started_epoch + 10_800);

            let mut resolved_end: Option<(i64, String)> = None;
            if r.entry.raid_mode == "Local" {
                while used_local_end_idx < local_ends.len()
                    && local_ends[used_local_end_idx].0 < r.started_epoch
                {
                    used_local_end_idx += 1;
                }
                if used_local_end_idx < local_ends.len()
                    && local_ends[used_local_end_idx].0 <= upper
                {
                    resolved_end = Some(local_ends[used_local_end_idx].clone());
                    used_local_end_idx += 1;
                }
            } else {
                if let Some(ref addr) = r.addr {
                    if let Some(dcs) = nc_disconnects.get(addr) {
                        resolved_end = dcs
                            .iter()
                            .find(|(ep, _)| *ep >= r.started_epoch && *ep <= upper)
                            .cloned();
                    }
                    if let Some(stats) = nc_stats.get(addr) {
                        if let Some((_, rtt, lose)) = stats
                            .iter()
                            .find(|(ep, _, _)| *ep >= r.started_epoch && *ep <= upper)
                        {
                            r.entry.rtt_ms = Some(*rtt);
                            r.entry.packet_loss = Some(*lose);
                        }
                    }
                }
                if resolved_end.is_none() {
                    if let Some(ref sid) = r.sid {
                        if let Some(overs) = match_overs.get(sid) {
                            resolved_end = overs
                                .iter()
                                .find(|(ep, _)| *ep >= r.started_epoch && *ep <= upper)
                                .cloned();
                        }
                    }
                }
            }

            if resolved_end.is_none() {
                if let (Some(fe), Some(fs_str)) = (r.fallback_end_epoch, r.fallback_end_str.take())
                {
                    if fe >= r.started_epoch && fe <= upper {
                        resolved_end = Some((fe, fs_str));
                    }
                }
            }

            if let Some((end_ep, end_str)) = resolved_end {
                let dur = end_ep - r.started_epoch;
                if dur > 0 && dur <= 10_800 {
                    r.entry.ended_at = Some(end_str);
                    r.entry.duration_sec = Some(dur);
                }
            }

            all_raids.push(r.entry.clone());
        }
    }

    all_raids.sort_by(|a, b| b.started_at.cmp(&a.started_at));
    let mut mails: Vec<MailExpiryItem> = mails_by_id.into_values().collect();
    mails.sort_by(|a, b| {
        a.expires_at_ms
            .cmp(&b.expires_at_ms)
            .then_with(|| a.id.cmp(&b.id))
    });
    let mut flea_ratings: Vec<FleaRatingEvent> = ratings_by_id.into_values().collect();
    flea_ratings.sort_by(|a, b| {
        a.log_timestamp
            .cmp(&b.log_timestamp)
            .then_with(|| a.id.cmp(&b.id))
    });

    let mut modes_vec: Vec<String> = detected_modes.into_iter().collect();
    modes_vec.sort();
    let latest_raid_at = all_raids.first().map(|r| r.started_at.clone());

    Ok(EftLogInsightsResult {
        resolved_path: root.to_string_lossy().to_string(),
        sessions_scanned,
        raids: all_raids,
        mails,
        flea_ratings,
        detected_modes: modes_vec,
        latest_raid_at,
    })
}

#[tauri::command]
fn scan_eft_log_insights(
    app: AppHandle,
    path: String,
    game_mode_filter: Option<String>,
) -> Result<EftLogInsightsResult, String> {
    if path.trim().is_empty() {
        return Err("EFT Logs 폴더 경로를 입력해주세요.".to_string());
    }
    let resolved = resolve_user_path(&app, &path);
    let filter = game_mode_filter.as_deref().unwrap_or("all");
    scan_eft_log_insights_path(&resolved, filter)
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

    let initial_push_files = collect_push_notification_files(&resolved);
    let initial_app_files = collect_application_log_files(&resolved);
    let mut file_offsets: HashMap<PathBuf, u64> = HashMap::new();
    for pf in initial_push_files.iter().chain(initial_app_files.iter()) {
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
        files_tracked: initial_push_files.len() + initial_app_files.len(),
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
        let mut last_map_emit: Option<(String, std::time::Instant)> = None;
        let mut last_session_mode: Option<String> = None;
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

            let push_files = collect_push_notification_files(&thread_root);
            let app_files = collect_application_log_files(&thread_root);
            let tracked_count = push_files.len() + app_files.len();
            let mut new_events: Vec<QuestLogEvent> = Vec::new();
            let mut new_mails: Vec<MailExpiryItem> = Vec::new();
            let mut new_flea_ratings: Vec<FleaRatingEvent> = Vec::new();
            let mut new_flea_sales: Vec<FleaOfferSoldEvent> = Vec::new();
            let mut new_raid_events: Vec<RaidLifecycleEvent> = Vec::new();
            let mut new_session_modes: Vec<SessionModeDetectedEvent> = Vec::new();
            let mut new_map_events: Vec<RaidMapDetectedEvent> = Vec::new();
            let mut mode_cache: HashMap<PathBuf, String> = HashMap::new();

            for pf in push_files {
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
                let parent = pf.parent().unwrap_or(&thread_root).to_path_buf();
                let game_mode = mode_cache
                    .entry(parent.clone())
                    .or_insert_with(|| detect_session_game_mode(&parent))
                    .clone();
                let label = format_source_label(&pf);
                let mut parsed_pn =
                    parse_push_notifications_extended_with_consumed(&chunk, &game_mode, &label);

                file_offsets.insert(pf, prev_offset + parsed_pn.consumed_bytes as u64);

                if mode_matches_filter(&game_mode, &mode_filter) {
                    if !parsed_pn.quests.is_empty() {
                        new_events.append(&mut parsed_pn.quests);
                    }
                    if !parsed_pn.mails.is_empty() {
                        new_mails.append(&mut parsed_pn.mails);
                    }
                    if !parsed_pn.flea_ratings.is_empty() {
                        new_flea_ratings.append(&mut parsed_pn.flea_ratings);
                    }
                    if !parsed_pn.flea_sales.is_empty() {
                        new_flea_sales.append(&mut parsed_pn.flea_sales);
                    }
                    if !parsed_pn.raid_events.is_empty() {
                        new_raid_events.append(&mut parsed_pn.raid_events);
                    }
                }
            }

            for af in app_files {
                let Ok(meta) = fs::metadata(&af) else {
                    continue;
                };
                let len = meta.len();
                let prev_offset = match file_offsets.get(&af).copied() {
                    Some(off) if len < off => 0,
                    Some(off) => off,
                    None => 0,
                };
                if len <= prev_offset {
                    file_offsets.entry(af).or_insert(len);
                    continue;
                }

                let Ok(mut file) = fs::File::open(&af) else {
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
                let parent = af.parent().unwrap_or(&thread_root).to_path_buf();
                let game_mode = mode_cache
                    .entry(parent.clone())
                    .or_insert_with(|| detect_session_game_mode(&parent))
                    .clone();
                let label = format_source_label(&af);
                let mut parsed_app =
                    parse_application_events_with_consumed(&chunk, &game_mode, &label);

                file_offsets.insert(af, prev_offset + parsed_app.consumed_bytes as u64);

                if !parsed_app.session_modes.is_empty() {
                    new_session_modes.append(&mut parsed_app.session_modes);
                }
                if mode_matches_filter(&game_mode, &mode_filter) {
                    if !parsed_app.maps.is_empty() {
                        new_map_events.append(&mut parsed_app.maps);
                    }
                    if !parsed_app.raid_events.is_empty() {
                        new_raid_events.append(&mut parsed_app.raid_events);
                    }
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

            if !new_mails.is_empty() {
                let _ = app_clone.emit("mail-expiry-events", &new_mails);
            }

            if !new_flea_ratings.is_empty() {
                let _ = app_clone.emit("flea-rating-events", &new_flea_ratings);
            }

            if !new_flea_sales.is_empty() {
                let _ = app_clone.emit("flea-offer-sold-events", &new_flea_sales);
            }

            if let Some(latest_mode) = new_session_modes.pop() {
                if last_session_mode.as_deref() != Some(latest_mode.game_mode.as_str()) {
                    last_session_mode = Some(latest_mode.game_mode.clone());
                    let _ = app_clone.emit("session-mode-detected", &latest_mode);
                }
            }

            if !new_raid_events.is_empty() {
                new_raid_events.sort_by(|a, b| a.log_timestamp.cmp(&b.log_timestamp));
                let _ = app_clone.emit("raid-lifecycle-events", &new_raid_events);
            }

            if let Some(latest_map) = new_map_events.pop() {
                let now_inst = std::time::Instant::now();
                let is_dup = match &last_map_emit {
                    Some((prev_mk, prev_t)) => {
                        *prev_mk == latest_map.map_key
                            && !latest_map.is_transit
                            && now_inst.duration_since(*prev_t) < Duration::from_secs(90)
                    }
                    None => false,
                };
                if !is_dup {
                    last_map_emit = Some((latest_map.map_key.clone(), now_inst));
                    let _ = app_clone.emit("raid-map-detected", &latest_map);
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
            scan_eft_log_insights,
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
        assert!(parsed.overlays.btr_stops);
        assert!(parsed.overlays.switches);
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
        assert!(parsed.quest_log_sync.auto_switch_map);
        assert!(parsed.quest_log_sync.expiry_alerts_enabled);
        assert!(parsed.quest_log_sync.auto_switch_profile_by_log);
        assert!(parsed.quest_log_sync.raid_timer_enabled);
        assert!(parsed.quest_log_sync.live_trade_alerts_enabled);
        assert!(parsed.quest_log_sync.audio_alerts_enabled);
        assert_eq!(parsed.quest_log_sync.audio_volume, 70);
        assert!(parsed.profiles.is_none());
        assert!(parsed.hideout_timers.is_empty());
        assert!(parsed.dismissed_mail_ids.is_empty());
    }

    #[test]
    fn user_state_profiles_and_hideout_timers_round_trip() {
        let mut state = UserState::default();
        let mut pve = ModeProfileState::default();
        pve.active_quest_ids = vec!["pve-q1".to_string()];
        pve.completed_quest_ids = vec!["pve-q0".to_string()];
        pve.hideout_levels.insert("station-cultist".to_string(), 1);
        pve.used_cultist_recipe_ids = vec!["u_pointy_guy".to_string()];
        let mut regular = ModeProfileState::default();
        regular.active_quest_ids = vec!["pvp-q1".to_string()];
        regular.used_cultist_recipe_ids = vec!["u_killa".to_string()];
        state.profiles = Some(ModeProfiles { regular, pve });
        state.hideout_timers.push(HideoutTimerEntry {
            id: "t-1".to_string(),
            kind: "cultist".to_string(),
            label: "컬티스트 서클 6시간".to_string(),
            station_name_ko: Some("컬티스트 서클".to_string()),
            icon_link: None,
            started_at_ms: 1000,
            ends_at_ms: 21_601_000,
            game_mode: "pve".to_string(),
            notified: false,
        });

        let json = serde_json::to_string(&state).expect("serialize");
        assert!(json.contains("\"profiles\""));
        assert!(json.contains("\"hideoutTimers\""));
        assert!(json.contains("\"usedCultistRecipeIds\""));
        let decoded: UserState = serde_json::from_str(&json).expect("deserialize");
        let profs = decoded.profiles.expect("profiles present");
        assert_eq!(profs.pve.active_quest_ids, vec!["pve-q1"]);
        assert_eq!(profs.pve.used_cultist_recipe_ids, vec!["u_pointy_guy"]);
        assert_eq!(profs.regular.active_quest_ids, vec!["pvp-q1"]);
        assert_eq!(profs.regular.used_cultist_recipe_ids, vec!["u_killa"]);
        assert_eq!(decoded.hideout_timers.len(), 1);
        assert_eq!(decoded.hideout_timers[0].kind, "cultist");

        // Legacy JSON without usedCultistRecipeIds must deserialize cleanly
        let legacy: UserState = serde_json::from_str("{\"gameMode\":\"pve\"}").expect("legacy deserialize");
        assert!(legacy.used_cultist_recipe_ids.is_empty());
    }

    #[test]
    fn parses_btr_delivery_flea_sales_and_raid_lifecycle_push_events() {
        let sample = concat!(
            "2026-12-09 21:00:00.000|1.3.5.1|Info|push-notifications|Got notification | Msg\n",
            "{\"type\":\"new_message\",\"eventId\":\"ev15\",\"dialogId\":\"656f0f98d80a697f855d34b1\",\"message\":{\"_id\":\"m15\",\"uid\":\"656f0f98d80a697f855d34b1\",\"type\":15,\"dt\":1797474486,\"templateId\":\"657399489b19e826a721d75c 2\",\"items\":{\"data\":[{\"_id\":\"b1\",\"_tpl\":\"5733279d245977289b77ec24\",\"upd\":{\"SpawnedInSession\":true}}]},\"maxStorageTime\":864000,\"hasRewards\":true}}\n",
            "2026-12-09 21:01:00.000|1.3.5.1|Info|push-notifications|Got notification | Msg\n",
            "{\"type\":\"RagfairOfferSold\",\"eventId\":\"evs1\",\"offerId\":\"off1\",\"handbookId\":\"59e7708286f7742cbd762753\",\"count\":3}\n",
            "2026-12-09 21:02:00.000|1.3.5.1|Info|push-notifications|Got notification | Msg\n",
            "{\"type\":\"groupMatchRaidSettings\",\"eventId\":\"evg1\",\"raidSettings\":{\"location\":\"Woods\",\"timeVariant\":\"PAST\",\"raidMode\":\"Online\"}}\n",
            "2026-12-09 21:03:00.000|1.3.5.1|Info|push-notifications|Got notification | Msg\n",
            "{\"type\":\"userConfirmed\",\"eventId\":\"evc1\",\"location\":\"Woods\",\"raidMode\":\"Online\"}\n",
            "2026-12-09 21:20:00.000|1.3.5.1|Info|push-notifications|Got notification | Msg\n",
            "{\"type\":\"userMatchOver\",\"eventId\":\"evo1\",\"sid\":\"jp-tk03_s1\",\"location\":\"Woods\",\"raidMode\":\"Online\"}\n"
        );

        let parsed = parse_push_notifications_extended_with_consumed(sample, "pve", "pn.log");
        assert_eq!(parsed.mails.len(), 1);
        assert_eq!(parsed.mails[0].category, "btr_delivery");
        assert_eq!(parsed.flea_sales.len(), 1);
        assert_eq!(parsed.flea_sales[0].handbook_id, "59e7708286f7742cbd762753");
        assert_eq!(parsed.flea_sales[0].count, 3);
        assert_eq!(parsed.raid_events.len(), 3);
        assert_eq!(parsed.raid_events[0].phase, "matching");
        assert_eq!(parsed.raid_events[0].time_variant.as_deref(), Some("PAST"));
        assert_eq!(parsed.raid_events[0].map_key.as_deref(), Some("woods"));
        assert_eq!(parsed.raid_events[1].phase, "matched");
        assert_eq!(parsed.raid_events[2].phase, "ended");
    }

    #[test]
    fn parses_application_session_mode_and_raid_lifecycle() {
        let sample = concat!(
            "2026-12-01 17:00:05.000|1.3.5.1|Info|application|Session mode: Pve\n",
            "2026-12-01 17:01:00.000|1.3.5.1|Info|application|Matching with group id: 1112506\n",
            "2026-12-01 17:01:05.000|1.3.5.1|Info|application|scene preset path:maps/woods_preset.bundle rcid:woods.scenespreset.asset\n",
            "2026-12-01 17:01:20.000|1.3.5.1|Info|application|MatchingCompleted:0 real:0 diff:0\n",
            "2026-12-01 17:02:00.000|1.3.5.1|Info|application|GameStarted:56.6(0) real:84.29(0) diff:27.69\n",
            "2026-12-01 17:15:00.000|1.3.5.1|Info|application|PrepareSelectedProfileLocally ProfileId:p1 AccountId:1\n",
            "2026-12-01 17:16:00.000|1.3.5.1|Info|application|Network game matching cancelled.\n"
        );
        let parsed = parse_application_events_with_consumed(sample, "pve", "app.log");
        assert_eq!(parsed.session_modes.len(), 1);
        assert_eq!(parsed.session_modes[0].game_mode, "pve");
        let phases: Vec<&str> = parsed.raid_events.iter().map(|e| e.phase.as_str()).collect();
        assert_eq!(
            phases,
            vec!["matching", "loading", "matched", "deployed", "ended", "cancelled"]
        );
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

    #[test]
    fn normalizes_eft_map_keys_and_parses_application_map_events() {
        assert_eq!(normalize_eft_map_key("bigmap"), Some("customs"));
        assert_eq!(
            normalize_eft_map_key("maps/customs_preset.bundle"),
            Some("customs")
        );
        assert_eq!(
            normalize_eft_map_key("Shopping_Mall.ScenesPreset.asset"),
            Some("interchange")
        );
        assert_eq!(normalize_eft_map_key("factory4_day"), Some("factory"));
        assert_eq!(normalize_eft_map_key("Sandbox_SL.ScenesPreset.asset"), Some("ground-zero"));
        assert_eq!(normalize_eft_map_key("TarkovStreets"), Some("streets-of-tarkov"));
        assert_eq!(normalize_eft_map_key("RezervBase"), Some("reserve"));
        assert_eq!(normalize_eft_map_key("laboratory"), Some("the-lab"));

        let sample = concat!(
            "2026-12-01 17:15:10.000|1.3.5.1|Info|application|scene preset path:maps/customs_preset.bundle rcid:bigmap.scenespreset.asset\n",
            "2026-12-01 17:15:30.000|1.3.5.1|Debug|application|TRACE-NetworkGameCreate profileStatus: 'Profileid: abc, Status: Busy, RaidMode: Online, Ip: 1.2.3.4, Port: 17000, Location: TarkovStreets, Sid: jp-tk03_sid1, shortId: ABCD'\n",
            "2026-12-01 17:25:00.000|1.3.5.1|Info|application|[Transit] Flag:Common, RaidId:r1, Count:1, Locations:TarkovStreets -> Interchange\n",
            "2026-12-01 17:26:00.000|1.3.5.1|Info|application|incomplete trailing"
        );
        let (evs, consumed) =
            parse_application_map_events_with_consumed(sample, "pve", "app_000.log");
        assert_eq!(evs.len(), 3);
        assert_eq!(evs[0].map_key, "customs");
        assert!(!evs[0].is_transit);
        assert_eq!(evs[1].map_key, "streets-of-tarkov");
        assert_eq!(evs[1].raid_mode, "Online");
        assert_eq!(evs[2].map_key, "interchange");
        assert!(evs[2].is_transit);
        assert!(consumed < sample.len());
    }

    #[test]
    fn parses_mail_expiry_and_excludes_insurance_dispatch_type2() {
        let sample = concat!(
            "2026-12-04 19:27:40.429|1.3.5.1|Info|push-notifications|Got notification | Msg\n",
            "{\"type\":\"new_message\",\"eventId\":\"ev2\",\"dialogId\":\"54cb50c76803fa8b248b4571\",\"message\":{\"_id\":\"m2\",\"uid\":\"54cb50c76803fa8b248b4571\",\"type\":2,\"dt\":1796380051,\"templateId\":\"5914450f86f7744bb83be8a2 1\",\"systemData\":{\"location\":\"Woods\"},\"hasRewards\":true,\"maxStorageTime\":604800}}\n",
            "2026-12-09 21:16:19.675|1.3.5.1|Info|push-notifications|Got notification | Msg\n",
            "{\"type\":\"new_message\",\"eventId\":\"ev4\",\"dialogId\":\"5ac3b934156ae10c4430e83c\",\"message\":{\"_id\":\"m4\",\"uid\":\"5ac3b934156ae10c4430e83c\",\"type\":4,\"dt\":1796818569,\"templateId\":\"5bdabfb886f7743e152e867e 0\",\"systemData\":{\"buyerNickname\":\"Buyer1\",\"soldItem\":\"59e7708286f7742cbd762753\",\"itemCount\":1},\"items\":{\"data\":[{\"_id\":\"i1\",\"_tpl\":\"5449016a4bdc2d6f028b456f\",\"upd\":{\"StackObjectsCount\":38000}}]},\"maxStorageTime\":604800,\"hasRewards\":true}}\n",
            "2026-11-29 19:20:09.512|1.3.5.1|Info|push-notifications|Got notification | Msg\n",
            "{\"type\":\"new_message\",\"eventId\":\"ev8\",\"dialogId\":\"54cb57776803fa99248b456e\",\"message\":{\"_id\":\"m8\",\"uid\":\"54cb57776803fa99248b456e\",\"type\":8,\"dt\":1795947605,\"templateId\":\"58fe0e3486f77471f772c3f2 4\",\"systemData\":{\"location\":\"bigmap\"},\"items\":{\"data\":[{\"_id\":\"h1\",\"_tpl\":\"5b432d215acfc4771e1c6624\",\"parentId\":\"stash1\",\"slotId\":\"main\",\"upd\":{\"Repairable\":{\"Durability\":18,\"MaxDurability\":18}}}]},\"maxStorageTime\":864000,\"hasRewards\":true}}\n",
            "2026-11-29 18:44:37.889|1.3.5.1|Info|push-notifications|Got notification | Msg\n",
            "{\"type\":\"new_message\",\"eventId\":\"ev12\",\"dialogId\":\"54cb57776803fa99248b456e\",\"message\":{\"_id\":\"m12\",\"uid\":\"54cb57776803fa99248b456e\",\"type\":12,\"dt\":1795945473,\"templateId\":\"657315ddab5a49b71f098853 successMessageText\",\"items\":{\"data\":[{\"_id\":\"r1\",\"_tpl\":\"5449016a4bdc2d6f028b456f\",\"upd\":{\"StackObjectsCount\":80000,\"SpawnedInSession\":true}}]},\"maxStorageTime\":172800,\"hasRewards\":true}}\n",
            "2026-12-13 23:16:12.218|1.3.5.1|Info|push-notifications|Got notification | Msg\n",
            "{\"type\":\"RagfairNewRating\",\"eventId\":\"evr1\",\"rating\":0.16,\"isRatingGrowing\":true}\n"
        );

        let parsed =
            parse_push_notifications_extended_with_consumed(sample, "pve", "pn_000.log");
        assert_eq!(parsed.quests.len(), 1);
        assert_eq!(parsed.mails.len(), 3);
        assert!(parsed.mails.iter().all(|m| m.message_type != 2));
        assert_eq!(parsed.flea_ratings.len(), 1);
        assert!((parsed.flea_ratings[0].rating - 0.16).abs() < 1e-6);
        assert!(parsed.flea_ratings[0].is_rating_growing);

        let flea = parsed.mails.iter().find(|m| m.id == "m4").expect("flea sale");
        assert_eq!(flea.category, "flea_sale");
        assert_eq!(flea.buyer_nickname.as_deref(), Some("Buyer1"));
        assert_eq!(flea.items[0].count, 38000);
        assert_eq!(flea.expires_at_ms, (1796818569 + 604800) * 1000);

        let ins = parsed.mails.iter().find(|m| m.id == "m8").expect("insurance");
        assert_eq!(ins.category, "insurance");
        assert_eq!(ins.location_raw.as_deref(), Some("bigmap"));
        assert_eq!(ins.items[0].durability, Some(18.0));

        let q = parsed.mails.iter().find(|m| m.id == "m12").expect("quest reward");
        assert_eq!(q.category, "quest_reward");
        assert_eq!(q.task_id.as_deref(), Some("657315ddab5a49b71f098853"));
        assert!(q.items[0].found_in_raid);
    }

    #[test]
    fn scans_raid_history_with_local_and_online_durations_and_ignores_cancelled() {
        let root = std::env::temp_dir().join(format!("tarkov_insights_test_{}", now_ms()));
        let sess = root.join("log_2026.12.01_17-00-00_1.3.5.1");
        fs::create_dir_all(&sess).expect("mkdir");

        fs::write(
            sess.join("2026.12.01_17-00-00 application_000.log"),
            concat!(
                "2026-12-01 17:00:05.000|1.3.5.1|Info|application|Session mode: Pve\n",
                // Cancelled match should be ignored
                "2026-12-01 17:01:00.000|1.3.5.1|Info|application|scene preset path:maps/woods_preset.bundle rcid:woods.scenespreset.asset\n",
                "2026-12-01 17:01:20.000|1.3.5.1|Info|application|Network game matching cancelled.\n",
                // Local raid on Customs
                "2026-12-01 17:02:00.000|1.3.5.1|Info|application|scene preset path:maps/customs_preset.bundle rcid:bigmap.scenespreset.asset\n",
                "2026-12-01 17:02:20.000|1.3.5.1|Info|application|[Transit] Flag:Common, RaidId:r_local, Count:0, Locations:bigmap -> \n",
                "2026-12-01 17:02:45.000|1.3.5.1|Info|application|GameStarted:20.0 real:45.0 diff:25.0\n",
                "2026-12-01 17:12:45.000|1.3.5.1|Info|application|PrepareSelectedProfileLocally ProfileId:p1 AccountId:1\n",
                // Online group raid on Woods
                "2026-12-01 17:15:00.000|1.3.5.1|Debug|application|Matching with group id: 1112506\n",
                "2026-12-01 17:15:02.000|1.3.5.1|Info|application|scene preset path:maps/woods_preset.bundle rcid:woods.scenespreset.asset\n",
                "2026-12-01 17:15:25.000|1.3.5.1|Debug|application|TRACE-NetworkGameCreate profileStatus: 'Profileid: p1, Status: Busy, RaidMode: Online, Ip: 178.249.213.225, Port: 17005, Location: Woods, Sid: jp-tk03lgs046_sid99_01.12.26, GameMode: deathmatch, shortId: MZWGH4'\n",
                "2026-12-01 17:16:00.000|1.3.5.1|Info|application|GameStarted:40.0 real:58.0 diff:18.0\n"
            ),
        )
        .unwrap();

        fs::write(
            sess.join("2026.12.01_17-00-00 backend_000.log"),
            "2026-12-01 17:12:43.000|1.3.5.1|Info|backend|---> Request HTTPS, id [10]: URL: https://gw-pve.escapefromtarkov.com/client/match/local/end.\n",
        )
        .unwrap();

        fs::write(
            sess.join("2026.12.01_17-00-00 network-connection_000.log"),
            concat!(
                "2026-12-01 17:36:00.000|1.3.5.1|Info|network-connection|Statistics (address: 178.249.213.225:17005, rtt: 43.875, lose: -4.68E-08, sent: 100, received: 100)\n",
                "2026-12-01 17:36:00.010|1.3.5.1|Info|network-connection|Disconnect (address: 178.249.213.225:17005)\n"
            ),
        )
        .unwrap();

        let insights = scan_eft_log_insights_path(&root, "all").expect("scan insights");
        assert_eq!(insights.sessions_scanned, 1);
        assert_eq!(insights.raids.len(), 2);

        // Newest first (Online Woods)
        let online = &insights.raids[0];
        assert_eq!(online.map_key, "woods");
        assert_eq!(online.raid_mode, "Online");
        assert_eq!(online.game_mode, "pve");
        assert!(online.is_group);
        assert_eq!(online.duration_sec, Some(1200));
        assert_eq!(online.loading_sec, Some(58));
        assert_eq!(online.rtt_ms, Some(43.875));
        assert_eq!(online.packet_loss, Some(0.0));
        assert_eq!(online.server_region.as_deref(), Some("JP Tokyo"));
        assert_eq!(online.short_id.as_deref(), Some("MZWGH4"));

        // Older (Local Customs)
        let local = &insights.raids[1];
        assert_eq!(local.map_key, "customs");
        assert_eq!(local.raid_mode, "Local");
        assert!(!local.is_group);
        assert_eq!(local.duration_sec, Some(598));
        assert_eq!(local.loading_sec, Some(45));

        let _ = fs::remove_dir_all(&root);
    }
}
