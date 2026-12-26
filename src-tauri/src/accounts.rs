//! Both providers keep their existing index formats and account directories in ~/.quota.

use serde::{de::DeserializeOwned, Serialize};
use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
};

pub fn quota_storage_dir() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "Could not locate home directory".to_string())?;
    let dir = home.join(".quota");
    fs::create_dir_all(&dir).map_err(|err| format!("Could not create data directory: {}", err))?;
    Ok(dir)
}

pub fn write_atomic(path: &Path, content: &str) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Could not locate parent directory".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|err| format!("Could not create parent directory: {}", err))?;
    let temp_path = parent.join(format!(
        ".{}.{}.tmp",
        path.file_name()
            .and_then(|item| item.to_str())
            .unwrap_or("quota"),
        std::process::id()
    ));
    fs::write(&temp_path, content).map_err(|err| format!("Could not write temp file: {}", err))?;
    fs::rename(&temp_path, path).map_err(|err| format!("Could not replace file: {}", err))?;
    Ok(())
}

/// Only a missing index means a provider has never been configured.
pub fn read_index<T: DeserializeOwned>(path: &Path, empty: fn() -> T) -> Result<T, String> {
    let content = match fs::read(path) {
        Ok(content) => content,
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(empty()),
        Err(err) => return Err(format!("Could not read account index: {err}")),
    };
    serde_json::from_slice(&content).map_err(|err| {
        format!(
            "Could not parse account index (line {}, column {}).",
            err.line(),
            err.column()
        )
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountList<T> {
    pub accounts: Vec<T>,
    pub unreadable_count: usize,
}

impl<T> AccountList<T> {
    pub fn read(ids: &[String], summary: impl Fn(&str) -> Result<T, String>) -> Self {
        // Account parse errors may quote secrets. Only report the number of failures.
        let accounts: Vec<_> = ids.iter().filter_map(|id| summary(id).ok()).collect();
        Self {
            unreadable_count: ids.len() - accounts.len(),
            accounts,
        }
    }
}
