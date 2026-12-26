//! This test changes PATH, so it runs in its own test binary.
use quota_lib::external_open::open_external_url;

/// Writes an executable stub that records its arguments.
fn write_stub_launcher(dir: &std::path::Path, name: &str, exit_code: i32) -> std::path::PathBuf {
    use std::io::Write;
    use std::os::unix::fs::PermissionsExt;

    let log = dir.join(format!("{name}.log"));
    let script = dir.join(name);

    let mut file = std::fs::File::create(&script).expect("failed to create stub launcher");
    writeln!(file, "#!/bin/sh").unwrap();
    writeln!(file, "echo \"args:$*\" >> \"{}\"", log.display()).unwrap();
    writeln!(file, "exit {exit_code}").unwrap();
    drop(file);

    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755))
        .expect("failed to mark stub launcher executable");

    log
}

#[test]
fn falls_back_to_gio_when_xdg_open_fails() {
    let dir = std::env::temp_dir().join(format!("quota-launcher-test-{}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("failed to create the test directory");

    // `xdg-open` fails so the fallback to `gio` is exercised too.
    let xdg_log = write_stub_launcher(&dir, "xdg-open", 1);
    let gio_log = write_stub_launcher(&dir, "gio", 0);

    let host_path = std::env::var_os("PATH").unwrap_or_default();
    std::env::set_var("PATH", &dir);
    let url = "https://cursor.com/loginDeepControl?state=test&uuid=123";
    tauri::async_runtime::block_on(open_external_url(url.to_string(), None))
        .expect("a launcher should have handled the URL");
    std::env::set_var("PATH", host_path);

    let xdg_output = std::fs::read_to_string(&xdg_log).expect("xdg-open stub did not run");
    let gio_output = std::fs::read_to_string(&gio_log).expect("gio stub did not run");

    assert!(
        xdg_output.contains(&format!("args:{url}")),
        "xdg-open should be tried first with the URL, got: {xdg_output}"
    );
    assert!(
        gio_output.contains(&format!("args:open {url}")),
        "gio should be the fallback, got: {gio_output}"
    );

    std::fs::remove_dir_all(&dir).ok();
}
