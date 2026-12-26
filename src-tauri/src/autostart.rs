//! The user's XDG autostart entry is the only saved copy of the login mode.
use gtk::glib::{self, KeyFile, KeyFileFlags};
use serde::{Deserialize, Serialize};
use std::{
    ffi::OsStr,
    fs, io,
    path::{Path, PathBuf},
};

const ENTRY: &str = "Desktop Entry";
const TRAY_ARG: &str = "--autostart=tray";
const WINDOW_ARG: &str = "--autostart=window";

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum AutostartMode {
    Off,
    TrayOnly,
    TrayAndWindow,
}

// Only the login entry passes a flag. The regular launcher must still open
// the window, including when a hidden instance is already running.
pub fn launch_mode(args: impl IntoIterator<Item = impl AsRef<OsStr>>) -> Option<AutostartMode> {
    match args.into_iter().nth(1)?.as_ref().to_str()? {
        TRAY_ARG => Some(AutostartMode::TrayOnly),
        WINDOW_ARG => Some(AutostartMode::TrayAndWindow),
        _ => None,
    }
}

fn entry_path() -> Result<PathBuf, String> {
    dirs::config_dir()
        .map(|dir| dir.join("autostart/quota-desktop.desktop"))
        .ok_or_else(|| "Could not locate the user configuration directory.".into())
}

fn read_mode(path: &Path) -> Result<AutostartMode, String> {
    let file = KeyFile::new();
    if let Err(error) = file.load_from_file(path, KeyFileFlags::NONE) {
        return if error.matches(glib::FileError::Noent) {
            Ok(AutostartMode::Off)
        } else {
            Err(error.to_string())
        };
    }

    let disabled = file.boolean(ENTRY, "Hidden").unwrap_or(false)
        || !file
            .boolean(ENTRY, "X-GNOME-Autostart-enabled")
            .unwrap_or(true);
    if disabled && !file.has_key(ENTRY, "Exec").unwrap_or(false) {
        return Ok(AutostartMode::Off);
    }

    // Also recognize a copy of the installed desktop launcher. Leave
    // unrelated or customized commands alone, even if they use our filename.
    let exec = file.string(ENTRY, "Exec").map_err(|e| e.to_string())?;
    let args: Vec<_> = exec.split_whitespace().collect();
    let mode = match args.as_slice() {
        ["quota-desktop" | "/usr/bin/quota-desktop"] => AutostartMode::TrayAndWindow,
        ["quota-desktop" | "/usr/bin/quota-desktop", _] => {
            launch_mode(args).ok_or("Unknown Quota autostart argument.")?
        }
        _ => return Err("Unrecognized autostart entry.".into()),
    };
    Ok(if disabled { AutostartMode::Off } else { mode })
}

fn write_mode(path: &Path, mode: AutostartMode) -> Result<(), String> {
    // Check again in case the entry changed while Settings was open.
    read_mode(path)?;
    let argument = match mode {
        AutostartMode::Off => {
            return match fs::remove_file(path) {
                Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
                result => result.map_err(|e| e.to_string()),
            };
        }
        AutostartMode::TrayOnly => TRAY_ARG,
        AutostartMode::TrayAndWindow => WINDOW_ARG,
    };
    let dir = path.parent().ok_or("Missing autostart directory.")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    // Use the stable installed launcher across package upgrades. TryExec
    // lets the desktop skip this entry if the package is uninstalled.
    let entry = format!(
        "[Desktop Entry]\nType=Application\nName=Quota\nIcon=quota-desktop\n\
         TryExec=quota-desktop\nExec=quota-desktop {argument}\nTerminal=false\n"
    );
    glib::file_set_contents(path, entry.as_bytes()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_autostart_mode() -> Result<AutostartMode, String> {
    read_mode(&entry_path()?)
}

#[tauri::command]
pub fn set_autostart_mode(mode: AutostartMode) -> Result<(), String> {
    write_mode(&entry_path()?, mode)
}

#[cfg(test)]
mod tests {
    use super::*;
    use AutostartMode::*;

    fn with_entry(test: impl FnOnce(&Path)) {
        let dir = std::env::temp_dir().join(format!("quota-login-{}", rand::random::<u64>()));
        fs::create_dir(&dir).unwrap();
        test(&dir.join("autostart/quota-desktop.desktop"));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn login_entries_round_trip_and_off_removes_only_the_entry() {
        with_entry(|path| {
            assert_eq!(read_mode(path).unwrap(), Off);
            assert!(!path.parent().unwrap().exists());
            for mode in [TrayOnly, TrayAndWindow] {
                write_mode(path, mode).unwrap();
                assert_eq!(read_mode(path).unwrap(), mode);
                let file = KeyFile::new();
                file.load_from_file(path, KeyFileFlags::NONE).unwrap();
                assert_eq!(file.string(ENTRY, "TryExec").unwrap(), "quota-desktop");
                let exec = file.string(ENTRY, "Exec").unwrap();
                assert!(exec.starts_with("quota-desktop "));
                assert_eq!(launch_mode(exec.split_whitespace()), Some(mode));
            }
            write_mode(path, Off).unwrap();
            write_mode(path, Off).unwrap();
            assert!(!path.exists());
            assert!(path.parent().unwrap().exists());
            assert_eq!(read_mode(path).unwrap(), Off);
        });
    }

    #[test]
    fn external_disabling_and_deletion_take_effect_on_the_next_read() {
        with_entry(|path| {
            for flag in ["Hidden=true", "X-GNOME-Autostart-enabled=false"] {
                write_mode(path, TrayOnly).unwrap();
                let contents = fs::read_to_string(path).unwrap();
                fs::write(path, format!("{contents}{flag}\n")).unwrap();
                assert_eq!(read_mode(path).unwrap(), Off);
            }
            write_mode(path, TrayAndWindow).unwrap();
            assert_eq!(read_mode(path).unwrap(), TrayAndWindow);
            fs::remove_file(path).unwrap();
            assert_eq!(read_mode(path).unwrap(), Off);
        });
    }

    #[test]
    fn copied_launcher_is_recognized_but_unrelated_commands_are_preserved() {
        with_entry(|path| {
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, "[Desktop Entry]\nExec=quota-desktop\n").unwrap();
            assert_eq!(read_mode(path).unwrap(), TrayAndWindow);
            for data in [
                "broken",
                "[Desktop Entry]\nExec=other --autostart=tray\n",
                "[Desktop Entry]\nExec=quota-desktop --custom\n",
            ] {
                fs::write(path, data).unwrap();
                assert!(read_mode(path).is_err());
                assert!(write_mode(path, TrayOnly).is_err());
                assert!(write_mode(path, Off).is_err());
                assert_eq!(fs::read_to_string(path).unwrap(), data);
            }
        });
    }

    #[test]
    fn only_login_flags_mark_a_launch_as_automatic() {
        assert_eq!(launch_mode(["quota-desktop"]), None);
        assert_eq!(launch_mode(["quota-desktop", "--other"]), None);
        assert_eq!(
            launch_mode(["/usr/bin/quota-desktop", TRAY_ARG]),
            Some(TrayOnly)
        );
        assert_eq!(
            launch_mode(["quota-desktop", WINDOW_ARG]),
            Some(TrayAndWindow)
        );
    }
}
