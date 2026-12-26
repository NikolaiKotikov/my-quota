use super::catalog::{digest, root, Build, Catalog, Package, INSTALLED};
use gtk::prelude::*;
use gtk::{ButtonsType, DialogFlags, MessageDialog, MessageType, ResponseType};
use std::{
    env,
    fs::{self, File},
    io::{Error, Result, Write},
    path::Path,
    process::{Child, Command},
    thread,
    time::{Duration, Instant},
};

const INSTALLER: &str = "/usr/lib/quota-desktop/install-build";
const LAUNCH: &str = "QUOTA_LAUNCH_TOKEN";

pub(super) fn install(catalog: &Catalog, pkg: &Package, downgrade: bool) -> Result<()> {
    let output = Command::new("/usr/bin/pkexec")
        .args([
            "--disable-internal-agent",
            INSTALLER,
            &pkg.sha256,
            &pkg.build.version,
            if downgrade { "downgrade" } else { "install" },
        ])
        .stdin(catalog.verified(pkg)?)
        .output()?;
    match output.status.code() {
        Some(0) => (),
        Some(126) => return Err(Error::other("Installation cancelled.")),
        Some(127) => {
            return Err(Error::other(
                "Administrator authorization is unavailable or was denied.",
            ))
        }
        _ => {
            return Err(Error::other(format!(
                "Installation failed. {}",
                String::from_utf8_lossy(&output.stderr).trim()
            )))
        }
    }
    if digest(File::open(INSTALLED)?)? != pkg.executable {
        return Err(Error::other(
            "The installed executable does not match the selected build. Reinstall from Orca.",
        ));
    }
    Ok(())
}

// The first rendered frame acknowledges this particular launch. Nothing here
// depends on network access, account loading or the Debian version number.
pub(crate) fn report_ready() {
    let (Ok(token), Some(build), Ok(dir)) = (env::var(LAUNCH), Build::embedded(), root()) else {
        return;
    };
    if token.parse::<u128>().is_ok() {
        if let Ok(mut file) = File::create_new(dir.join(format!("ready-{token}"))) {
            let _ = file.write_all(build.id.as_bytes());
        }
    }
}

#[derive(Debug, PartialEq)]
enum Startup {
    Ready,
    Failed,
    Timeout,
}

fn wait_for_window(child: &mut Child, signal: &Path, id: &str, timeout: Duration) -> Startup {
    let start = Instant::now();
    loop {
        if !matches!(child.try_wait(), Ok(None)) {
            return Startup::Failed;
        }
        if let Ok(actual) = fs::read_to_string(signal) {
            if actual == id {
                return Startup::Ready;
            }
            if !actual.is_empty() {
                return Startup::Failed;
            }
        }
        if start.elapsed() >= timeout {
            return Startup::Timeout;
        }
        thread::sleep(Duration::from_millis(100));
    }
}

fn prompt(message: &str, waiting: bool, rollback: Option<&str>) -> Result<ResponseType> {
    gtk::init().map_err(|e| Error::other(e.to_string()))?;
    let dialog = MessageDialog::new(
        None::<&gtk::Window>,
        DialogFlags::MODAL,
        MessageType::Warning,
        ButtonsType::None,
        message,
    );
    dialog.set_title("Quota · Build recovery");
    dialog.add_button("Close", ResponseType::Close);
    if let Some(label) = rollback {
        dialog.add_button(label, ResponseType::Reject);
    }
    dialog.add_button("Retry launch", ResponseType::Apply);
    if waiting {
        dialog.add_button("Keep waiting", ResponseType::Yes);
    }
    let choice = dialog.run();
    dialog.close();
    while gtk::events_pending() {
        gtk::main_iteration_do(false);
    }
    Ok(choice)
}

fn restore(current: &Build, previous: &Build) -> Result<()> {
    let mut catalog = Catalog::open()?;
    let pkg = catalog.select(current, &previous.id, true)?;
    install(&catalog, pkg, true)?;
    catalog.activate(&previous.id)
}

fn description(build: &Build) -> String {
    format!(
        "{} · {} · {}",
        build.branch.as_deref().unwrap_or("Detached HEAD"),
        build.version,
        &build.id[..8]
    )
}

pub(super) fn watch(parent: &str, from: &str, to: &str) -> Result<()> {
    let pid = parent.parse::<u32>().map_err(Error::other)?;
    let (mut current, previous) = {
        let catalog = Catalog::open()?;
        (
            catalog.package(to)?.build.clone(),
            catalog.package(from)?.build.clone(),
        )
    };
    let rollback = if previous.downgrade_from(&current)? {
        format!("Downgrade to {}", previous.version)
    } else {
        format!("Restore previous ({})", previous.version)
    };
    // A zombie has already released its single-instance endpoint. The desktop
    // launcher may keep its PID around until it reaps the old process.
    let old = Path::new("/proc").join(pid.to_string()).join("exe");
    let mut start = Instant::now();
    while old.read_link().is_ok() {
        if start.elapsed() >= Duration::from_secs(30) {
            let choice = prompt(
                "The previous Quota process is still running. Quit it before retrying.",
                false,
                None,
            )?;
            if choice != ResponseType::Apply {
                return Ok(());
            }
            start = Instant::now();
        }
        thread::sleep(Duration::from_millis(100));
    }

    let dir = root()?;
    loop {
        let token = rand::random::<u128>().to_string();
        let signal = dir.join(format!("ready-{token}"));
        let mut launch = Command::new(INSTALLED).env(LAUNCH, token).spawn();
        let choice = loop {
            let status = match &mut launch {
                Ok(child) => wait_for_window(child, &signal, &current.id, Duration::from_secs(30)),
                Err(_) => Startup::Failed,
            };
            let message = match status {
                Startup::Ready => {
                    let _ = fs::remove_file(signal);
                    return Ok(());
                }
                Startup::Timeout => "Quota has not confirmed its window in 30 seconds.",
                Startup::Failed => "The selected build did not start correctly.",
            };
            let mut details = format!("{message}\n{}", description(&current));
            let can_restore = current.id != previous.id;
            if can_restore {
                details.push_str(&format!("\nPrevious build · {}", description(&previous)));
            }
            let response = prompt(
                &details,
                status == Startup::Timeout,
                can_restore.then_some(rollback.as_str()),
            )?;
            if response != ResponseType::Yes {
                break response;
            }
        };
        if !matches!(choice, ResponseType::Apply | ResponseType::Reject) {
            let _ = fs::remove_file(signal);
            return Ok(());
        }
        if let Ok(child) = &mut launch {
            // The window may have appeared while the user was reading the dialog.
            if wait_for_window(child, &signal, &current.id, Duration::ZERO) == Startup::Ready {
                let _ = fs::remove_file(signal);
                return Ok(());
            }
            let _ = child.kill();
            let _ = child.wait();
        }
        let _ = fs::remove_file(signal);
        if choice == ResponseType::Reject {
            match restore(&current, &previous) {
                Ok(()) => current = previous.clone(),
                Err(error) => {
                    let result = prompt(&format!("Could not restore Quota. {error}"), false, None)?;
                    if result != ResponseType::Apply {
                        return Ok(());
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_live_process_with_the_selected_id_is_ready() {
        let signal = env::temp_dir().join(format!("quota-{:x}", rand::random::<u128>()));
        let mut child = Command::new("sleep").arg("3").spawn().unwrap();
        let poll = |child: &mut Child| wait_for_window(child, &signal, "target", Duration::ZERO);
        assert_eq!(poll(&mut child), Startup::Timeout);
        fs::write(&signal, "wrong-id").unwrap();
        assert_eq!(poll(&mut child), Startup::Failed);
        fs::write(&signal, "target").unwrap();
        assert_eq!(poll(&mut child), Startup::Ready);
        child.kill().unwrap();
        child.wait().unwrap();
        assert_eq!(poll(&mut child), Startup::Failed);
        fs::remove_file(signal).unwrap();
    }
}
