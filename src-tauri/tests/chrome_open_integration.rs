//! Linux command-level checks for Chrome profiles and URL opening.
//!
//! The fixture is a temporary directory with stub launchers. The real Chrome
//! install is never read or started.

#![cfg(target_os = "linux")]

use std::fs;
use std::io::Write;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use quota_lib::chrome::list_chrome_profiles;
use quota_lib::external_open::{open_account_url, open_external_url};

struct Fixture {
    root: PathBuf,
    user_data: PathBuf,
    chrome_log: PathBuf,
    xdg_log: PathBuf,
    saved_env: Vec<(String, Option<String>)>,
}

impl Fixture {
    fn new() -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or_default();
        let root =
            std::env::temp_dir().join(format!("quota-chrome-it-{}-{nanos}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let user_data = root.join("user-data");
        let bin = root.join("bin");
        fs::create_dir_all(user_data.join("Default")).unwrap();
        fs::create_dir_all(user_data.join("Profile 1")).unwrap();
        fs::create_dir_all(&bin).unwrap();
        fs::write(
            user_data.join("Local State"),
            r#"{
                "profile": {
                    "info_cache": {
                        "Default": { "name": "Personal" },
                        "Profile 1": { "name": "Work Profile" }
                    },
                    "profiles_order": ["Default", "Profile 1"]
                }
            }"#,
        )
        .unwrap();

        let chrome_log = root.join("chrome.log");
        let xdg_log = root.join("xdg-open.log");
        write_stub(&bin.join("google-chrome"), &chrome_log, true);
        write_stub(&bin.join("xdg-open"), &xdg_log, false);

        let host_path = std::env::var("PATH").unwrap_or_default();
        let saved_env = ["PATH", "CHROME_USER_DATA_DIR", "CHROME_CONFIG_HOME"]
            .into_iter()
            .map(|name| (name.to_string(), std::env::var(name).ok()))
            .collect();
        std::env::set_var("PATH", format!("{}:{host_path}", bin.display()));
        std::env::set_var("CHROME_USER_DATA_DIR", &user_data);
        std::env::remove_var("CHROME_CONFIG_HOME");

        Self {
            root,
            user_data,
            chrome_log,
            xdg_log,
            saved_env,
        }
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        for (name, value) in self.saved_env.drain(..) {
            match value {
                Some(value) => std::env::set_var(name, value),
                None => std::env::remove_var(name),
            }
        }
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn write_stub(path: &Path, log: &Path, chrome: bool) {
    let mut file = fs::File::create(path).unwrap();
    writeln!(file, "#!/bin/sh").unwrap();
    writeln!(file, "printf 'argc:%s\\n' \"$#\" >> \"{}\"", log.display()).unwrap();
    writeln!(file, "for arg in \"$@\"; do").unwrap();
    writeln!(
        file,
        "  printf 'arg:%s\\n' \"$arg\" >> \"{}\"",
        log.display()
    )
    .unwrap();
    writeln!(file, "done").unwrap();
    if chrome {
        writeln!(
            file,
            "printf 'user_data:%s\\n' \"${{CHROME_USER_DATA_DIR-unset}}\" >> \"{}\"",
            log.display()
        )
        .unwrap();
        writeln!(file, "printf 'done\\n' >> \"{}\"", log.display()).unwrap();
        writeln!(file, "sleep 2").unwrap();
    } else {
        writeln!(file, "printf 'done\\n' >> \"{}\"", log.display()).unwrap();
    }
    writeln!(file, "exit 0").unwrap();
    drop(file);
    fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
}

fn wait_for_done(log: &Path) -> String {
    for _ in 0..100 {
        if let Ok(text) = fs::read_to_string(log) {
            if text.lines().last() == Some("done") {
                return text;
            }
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    panic!("stub log did not reach done: {}", log.display());
}

fn block_on<T>(future: impl std::future::Future<Output = T>) -> T {
    tauri::async_runtime::block_on(future)
}

#[test]
fn chrome_commands_use_the_isolated_fixture_without_fallback() {
    let fixture = Fixture::new();

    let profiles = block_on(list_chrome_profiles()).expect("list fixture profiles");
    assert_eq!(
        profiles
            .iter()
            .map(|profile| (profile.id.as_str(), profile.name.as_str()))
            .collect::<Vec<_>>(),
        vec![("Default", "Personal"), ("Profile 1", "Work Profile")]
    );

    let account_url = "https://example.com/account?tab=plan&ok=1#billing";
    let started = Instant::now();
    block_on(open_account_url(
        account_url.to_string(),
        Some("Profile 1".to_string()),
    ))
    .expect("account URL should open in the selected profile");
    assert!(
        started.elapsed() < Duration::from_secs(1),
        "profile launch waited for the Chrome stub"
    );

    let chrome_log = wait_for_done(&fixture.chrome_log);
    assert!(chrome_log.contains("argc:2"), "{chrome_log}");
    assert!(
        chrome_log.contains("arg:--profile-directory=Profile 1"),
        "{chrome_log}"
    );
    assert!(
        chrome_log.contains(&format!("arg:{account_url}")),
        "{chrome_log}"
    );
    assert!(
        chrome_log.contains(&format!("user_data:{}", fixture.user_data.display())),
        "{chrome_log}"
    );
    assert!(!chrome_log.contains("--new-window"), "{chrome_log}");

    fs::remove_file(&fixture.chrome_log).ok();
    let sign_in = "https://github.com/login/device";
    block_on(open_external_url(
        sign_in.to_string(),
        Some("Default".to_string()),
    ))
    .expect("allow-listed sign-in URL should open in the selected profile");
    let chrome_log = wait_for_done(&fixture.chrome_log);
    assert!(
        chrome_log.contains("arg:--profile-directory=Default"),
        "{chrome_log}"
    );
    assert!(
        chrome_log.contains(&format!("arg:{sign_in}")),
        "{chrome_log}"
    );

    let blocked = block_on(open_external_url(
        "https://evil.example.com/login".to_string(),
        Some("Default".to_string()),
    ))
    .unwrap_err();
    assert!(
        blocked.contains("unexpected sign-in host"),
        "profile open must still enforce the sign-in allow list: {blocked}"
    );

    fs::remove_file(&fixture.chrome_log).ok();
    let missing = block_on(open_account_url(
        "https://example.com/account".to_string(),
        Some("Profile 9".to_string()),
    ))
    .unwrap_err();
    assert!(
        missing.starts_with("CHROME_PROFILE_UNAVAILABLE:"),
        "got {missing}"
    );
    assert!(
        !fixture.chrome_log.exists() && !fixture.xdg_log.exists(),
        "a missing profile must not fall back to Chrome or the system browser"
    );

    block_on(open_account_url(account_url.to_string(), None))
        .expect("account URL without a profile should use the system browser");
    let xdg_log = wait_for_done(&fixture.xdg_log);
    assert!(xdg_log.contains(&format!("arg:{account_url}")), "{xdg_log}");
}
