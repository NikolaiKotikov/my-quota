//! Reading the desktop app's saved account lists without exposing credentials.

use serde::{de::DeserializeOwned, Serialize};
use std::{fs, io::ErrorKind, path::Path};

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
