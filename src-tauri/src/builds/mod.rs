//! Local builds share one system package. Only build:release embeds an identity.
mod catalog;
mod supervisor;

use catalog::{Build, Catalog, CatalogView, INSTALLED};
use std::{
    env,
    fs::File,
    io::{Error, Result},
    path::Path,
    process::{self, Command},
};
use tokio::sync::{RwLock, RwLockReadGuard};

static ACCOUNT_WRITES: RwLock<()> = RwLock::const_new(());

pub(crate) fn account_operation() -> std::result::Result<RwLockReadGuard<'static, ()>, String> {
    ACCOUNT_WRITES
        .try_read()
        .map_err(|_| "Quota is switching builds.".to_owned())
}

pub(crate) fn switching() -> bool {
    ACCOUNT_WRITES.try_read().is_err()
}

fn installed() -> Result<Build> {
    if env::current_exe()? != Path::new(INSTALLED) {
        return Err(Error::other(
            "Open the installed Quota from your applications menu.",
        ));
    }
    Build::embedded()
        .ok_or_else(|| Error::other("Install a build made with npm run build:release first."))
}

fn register(path: &str, id: &str) -> Result<()> {
    let build = Build::embedded()
        .filter(|b| b.id == id && b.version == env!("CARGO_PKG_VERSION"))
        .ok_or_else(|| Error::other("The package does not contain the expected build ID."))?;
    let mut catalog = Catalog::open()?;
    catalog.detect_installed(Path::new(INSTALLED))?;
    catalog.publish(build, Path::new(path), &env::current_exe()?)
}

// These modes must run before GTK and the single-instance plugin.
pub(crate) fn handle_cli() -> bool {
    let args: Vec<_> = env::args_os()
        .skip(1)
        .map(|a| a.to_string_lossy().into_owned())
        .collect();
    let result = match args.as_slice() {
        [cmd, file, id] if cmd == "--register-build" => register(file, id),
        [cmd, parent, from, to] if cmd == "--watch-build" => supervisor::watch(parent, from, to),
        _ => return false,
    };
    if let Err(e) = result {
        eprintln!("Quota: {e}");
        process::exit(1);
    }
    true
}

#[tauri::command]
pub fn running_build() -> Option<Build> {
    Build::embedded()
}

fn with_catalog<T>(f: impl FnOnce(&mut Catalog, &Build) -> Result<T>) -> Result<T> {
    let current = installed()?;
    let mut catalog = Catalog::open()?;
    if catalog.package(&current.id).is_ok() {
        catalog.activate(&current.id)?;
    }
    f(&mut catalog, &current)
}

#[tauri::command(async)]
pub fn build_catalog() -> std::result::Result<CatalogView, String> {
    with_catalog(|catalog, current| catalog.view(current)).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn delete_build(id: String) -> std::result::Result<(), String> {
    with_catalog(|catalog, _| catalog.delete(&id)).map_err(|e| e.to_string())
}

fn switch(id: &str, downgrade: bool) -> Result<()> {
    with_catalog(|catalog, current| {
        let target = catalog.select(current, id, downgrade)?;
        if catalog::digest(File::open(INSTALLED)?)? != catalog.package(&current.id)?.executable {
            return Err(Error::other(
                "The installed application changed. Restart Quota first.",
            ));
        }
        supervisor::install(catalog, target, downgrade)?;
        catalog.activate(id)?;
        // /proc/self/exe still points at this exact, working executable after APT replaces it.
        Command::new("/proc/self/exe")
            .args(["--watch-build", &process::id().to_string(), &current.id, id])
            .spawn()?;
        Ok(())
    })
}

#[tauri::command]
pub async fn switch_build(
    app: tauri::AppHandle,
    id: String,
    downgrade: bool,
) -> std::result::Result<(), String> {
    let _exclusive = ACCOUNT_WRITES
        .try_write()
        .map_err(|_| "Wait for account operations to finish.".to_string())?;
    if crate::codex::login_pending() || crate::cursor::login_pending() {
        return Err("Finish or cancel the sign-in before switching builds.".into());
    }
    tauri::async_runtime::spawn_blocking(move || switch(&id, downgrade))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
}

pub(crate) use supervisor::report_ready;
