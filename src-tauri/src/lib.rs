use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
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
pub struct UserState {
    pub active_quest_ids: Vec<String>,
    pub completed_quest_ids: Vec<String>,
    pub game_mode: String,
    pub overlays: OverlaySettings,
    pub location_tracker: LocationTrackerSettings,
}

impl Default for UserState {
    fn default() -> Self {
        Self {
            active_quest_ids: vec![],
            completed_quest_ids: vec![],
            game_mode: "regular".to_string(),
            overlays: OverlaySettings::default(),
            location_tracker: LocationTrackerSettings::default(),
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(WatcherManager::default())
        .invoke_handler(tauri::generate_handler![
            load_user_state,
            save_user_state,
            get_app_info,
            get_default_screenshot_dir,
            start_screenshot_watcher,
            stop_screenshot_watcher,
            get_watcher_status,
            scan_latest_screenshot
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
        assert!(!parsed.location_tracker.enabled);
        assert!(parsed.location_tracker.auto_switch_floor);
        assert!(parsed.location_tracker.auto_center);
        assert!(parsed.location_tracker.show_trail);
        assert!(parsed.location_tracker.screenshot_dir.is_empty());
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
}
