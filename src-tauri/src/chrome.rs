//! Local Google Chrome profile discovery and profile-scoped launching.
//!
//! Only the browser's `Local State` metadata and the standard install locations
//! are read. Cookies, saved passwords, and session stores are never opened.

use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// Prefix the UI uses to offer another Chrome profile when the saved one is gone.
pub const PROFILE_UNAVAILABLE_PREFIX: &str = "CHROME_PROFILE_UNAVAILABLE:";

const LOCAL_STATE_FILE: &str = "Local State";
const MAX_PROFILE_ID_LEN: usize = 128;

/// A Chrome profile the frontend can show and later pass back as `profileId`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ChromeProfile {
    /// Stable profile directory name, for example `Default` or `Profile 1`.
    pub id: String,
    /// Display name from Chrome's local profile cache.
    pub name: String,
}

/// Lists installed Chrome profiles from the same user-data directory Chrome
/// itself would use. Runs off the UI thread.
///
/// Returns an empty list when Chrome is not installed or has no usable
/// profiles. Temporary read failures become a plain error string.
#[tauri::command]
pub async fn list_chrome_profiles() -> Result<Vec<ChromeProfile>, String> {
    tauri::async_runtime::spawn_blocking(list_installed_profiles)
        .await
        .map_err(|error| format!("Chrome profile listing failed: {error}"))?
}

fn list_installed_profiles() -> Result<Vec<ChromeProfile>, String> {
    if find_chrome_executable().is_none() {
        return Ok(Vec::new());
    }

    let Some(user_data_dir) = chrome_user_data_dir() else {
        return Ok(Vec::new());
    };

    list_profiles_from_user_data(&user_data_dir)
}

fn absolute_env_path(name: &str) -> Option<PathBuf> {
    let value = std::env::var_os(name)?;
    if value.is_empty() {
        return None;
    }
    let path = PathBuf::from(value);
    path.is_absolute().then_some(path)
}

/// Chrome user-data directory for the current OS.
///
/// On Linux this follows Chrome: absolute `CHROME_USER_DATA_DIR`, then
/// absolute `CHROME_CONFIG_HOME`/`google-chrome`, then the XDG config home.
fn chrome_user_data_dir() -> Option<PathBuf> {
    #[cfg(target_os = "linux")]
    {
        if let Some(dir) = absolute_env_path("CHROME_USER_DATA_DIR") {
            return Some(dir);
        }
        if let Some(config_home) = absolute_env_path("CHROME_CONFIG_HOME") {
            return Some(config_home.join("google-chrome"));
        }
        dirs::config_dir().map(|dir| dir.join("google-chrome"))
    }

    #[cfg(target_os = "macos")]
    {
        dirs::data_dir().map(|dir| dir.join("Google").join("Chrome"))
    }

    #[cfg(target_os = "windows")]
    {
        dirs::data_local_dir().map(|dir| dir.join("Google").join("Chrome").join("User Data"))
    }

    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

fn find_chrome_executable() -> Option<PathBuf> {
    chrome_executable_candidates()
        .into_iter()
        .find(|path| path.is_file())
}

fn chrome_executable_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();

    #[cfg(target_os = "linux")]
    {
        for name in ["google-chrome", "google-chrome-stable"] {
            if let Some(path) = find_in_absolute_path(name) {
                candidates.push(path);
            }
        }
        candidates.push(PathBuf::from("/usr/bin/google-chrome"));
        candidates.push(PathBuf::from("/usr/bin/google-chrome-stable"));
        candidates.push(PathBuf::from("/opt/google/chrome/google-chrome"));
        candidates.push(PathBuf::from("/opt/google/chrome/chrome"));
    }

    #[cfg(target_os = "macos")]
    {
        candidates.push(PathBuf::from(
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        ));
        if let Some(home) = dirs::home_dir() {
            candidates.push(
                home.join("Applications")
                    .join("Google Chrome.app")
                    .join("Contents")
                    .join("MacOS")
                    .join("Google Chrome"),
            );
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(local) = dirs::data_local_dir() {
            candidates.push(
                local
                    .join("Google")
                    .join("Chrome")
                    .join("Application")
                    .join("chrome.exe"),
            );
        }
        for key in ["PROGRAMFILES", "PROGRAMFILES(X86)"] {
            if let Some(program_files) = absolute_env_path(key) {
                candidates.push(
                    program_files
                        .join("Google")
                        .join("Chrome")
                        .join("Application")
                        .join("chrome.exe"),
                );
            }
        }
    }

    candidates
        .into_iter()
        .filter(|path| path.is_absolute())
        .collect()
}

#[cfg(target_os = "linux")]
fn find_in_absolute_path(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(name))
        .find(|candidate| candidate.is_file())
}

fn list_profiles_from_user_data(user_data_dir: &Path) -> Result<Vec<ChromeProfile>, String> {
    if !user_data_dir.exists() {
        return Ok(Vec::new());
    }

    if !user_data_dir.is_dir() {
        return Err("Chrome user data path is not a directory.".to_string());
    }

    let local_state_path = user_data_dir.join(LOCAL_STATE_FILE);
    let raw = match fs::read_to_string(&local_state_path) {
        Ok(raw) => raw,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(_) => {
            return Err("Could not read Chrome profile list.".to_string());
        }
    };

    parse_profiles_from_local_state(&raw, user_data_dir)
}

fn parse_profiles_from_local_state(
    raw: &str,
    user_data_dir: &Path,
) -> Result<Vec<ChromeProfile>, String> {
    let value: Value = serde_json::from_str(raw)
        .map_err(|_| "Could not parse Chrome profile list.".to_string())?;

    let Some(info_cache) = value
        .pointer("/profile/info_cache")
        .and_then(Value::as_object)
    else {
        return Ok(Vec::new());
    };

    let mut ordered_ids = Vec::new();
    if let Some(order) = value
        .pointer("/profile/profiles_order")
        .and_then(Value::as_array)
    {
        for entry in order {
            if let Some(id) = entry.as_str() {
                if !ordered_ids.iter().any(|known| known == id) {
                    ordered_ids.push(id.to_string());
                }
            }
        }
    }

    for id in info_cache.keys() {
        if !ordered_ids.iter().any(|known| known == id) {
            ordered_ids.push(id.clone());
        }
    }

    let mut profiles = Vec::new();
    for id in ordered_ids {
        if !is_safe_profile_id(&id) || is_internal_profile_id(&id) {
            continue;
        }

        let Some(entry) = info_cache.get(&id) else {
            continue;
        };

        if !user_data_dir.join(&id).is_dir() {
            continue;
        }

        let name = entry
            .get("name")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .unwrap_or(id.as_str())
            .to_string();

        profiles.push(ChromeProfile { id, name });
    }

    Ok(profiles)
}

fn is_internal_profile_id(id: &str) -> bool {
    matches!(id, "System Profile" | "Guest Profile")
}

/// Profile ids from the frontend must be directory names, never paths or flags.
fn is_safe_profile_id(id: &str) -> bool {
    if id.is_empty() || id.len() > MAX_PROFILE_ID_LEN || id.starts_with('-') {
        return false;
    }
    if id == "." || id == ".." {
        return false;
    }
    id.chars()
        .all(|ch| ch.is_ascii_alphanumeric() || ch == ' ' || ch == '_' || ch == '-')
}

fn profile_unavailable(reason: &str) -> String {
    format!("{PROFILE_UNAVAILABLE_PREFIX} {reason}")
}

/// Confirms Chrome and the requested profile still exist in the same locations
/// that a subsequent launch will use.
pub(crate) fn require_profile(profile_id: &str) -> Result<PathBuf, String> {
    let chrome_exe = find_chrome_executable().ok_or_else(|| {
        profile_unavailable("Google Chrome is not installed or could not be found.")
    })?;
    let user_data_dir = chrome_user_data_dir().ok_or_else(|| {
        profile_unavailable("Google Chrome profile directory could not be located.")
    })?;

    if !is_safe_profile_id(profile_id) {
        return Err(profile_unavailable(
            "The selected Chrome profile is no longer available.",
        ));
    }

    let profiles = list_profiles_from_user_data(&user_data_dir).map_err(|_| {
        profile_unavailable("Chrome profiles could not be read. Try choosing a profile again.")
    })?;

    if profiles.iter().any(|profile| profile.id == profile_id) {
        Ok(chrome_exe)
    } else {
        Err(profile_unavailable(
            "The selected Chrome profile is no longer available.",
        ))
    }
}

fn chrome_launch_args(profile_id: &str, url: &str) -> Vec<String> {
    vec![format!("--profile-directory={profile_id}"), url.to_string()]
}

/// Starts Chrome in the requested profile and returns without waiting for exit.
/// The child inherits the same environment Chrome uses to locate user data.
pub(crate) fn spawn_chrome(chrome_exe: &Path, profile_id: &str, url: &str) -> Result<(), String> {
    let mut command = Command::new(chrome_exe);
    for arg in chrome_launch_args(profile_id, url) {
        command.arg(arg);
    }
    crate::external_open::sanitize_appimage_env(&mut command);
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    let child = command
        .spawn()
        .map_err(|_| "Could not start Google Chrome.".to_string())?;

    std::thread::spawn(move || {
        let mut child = child;
        let _ = child.wait();
    });

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir() -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or_default();
        let dir = std::env::temp_dir().join(format!(
            "quota-chrome-parser-{}-{nanos}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn parses_local_state_profiles_and_skips_internal_missing_and_duplicate_entries() {
        let dir = temp_dir();
        fs::create_dir_all(dir.join("Default")).unwrap();
        fs::create_dir_all(dir.join("Profile 1")).unwrap();
        fs::create_dir_all(dir.join("Guest Profile")).unwrap();
        fs::create_dir_all(dir.join("System Profile")).unwrap();

        let profiles = parse_profiles_from_local_state(
            r#"{
                "profile": {
                    "info_cache": {
                        "Default": { "name": "Personal" },
                        "Profile 1": { "name": "Work" },
                        "Profile 2": { "name": "Gone" },
                        "Guest Profile": { "name": "Guest" },
                        "System Profile": { "name": "System" }
                    },
                    "profiles_order": ["Profile 1", "Default", "Profile 1", "Guest Profile"]
                }
            }"#,
            &dir,
        )
        .unwrap();

        assert_eq!(
            profiles,
            vec![
                ChromeProfile {
                    id: "Profile 1".to_string(),
                    name: "Work".to_string(),
                },
                ChromeProfile {
                    id: "Default".to_string(),
                    name: "Personal".to_string(),
                },
            ]
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_user_data_is_empty_and_invalid_json_is_an_error() {
        let missing = temp_dir().join("absent");
        assert!(list_profiles_from_user_data(&missing).unwrap().is_empty());

        let dir = temp_dir();
        fs::write(dir.join(LOCAL_STATE_FILE), "{broken").unwrap();
        let error = list_profiles_from_user_data(&dir).unwrap_err();
        assert!(error.contains("Could not parse Chrome profile list."));
        let _ = fs::remove_dir_all(&dir);
    }
}
