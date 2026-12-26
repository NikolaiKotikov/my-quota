use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs::{self, DirBuilder, File},
    io::{self, Error, ErrorKind, Result, Write},
    os::unix::fs::DirBuilderExt,
    path::{Path, PathBuf},
    process::Command,
};

pub(super) const INSTALLED: &str = "/usr/bin/quota-desktop";
const NO_ROLLBACK: &str = "The running build has no verified recovery package. Rebuild and reinstall Quota from Orca first.";

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Build {
    pub id: String,
    pub branch: Option<String>,
    pub commit: String,
    pub dirty: bool,
    pub version: String,
    pub arch: String,
    pub built_at: String,
    pub tests_skipped: bool,
    pub data_format: u32,
}

impl Build {
    pub fn embedded() -> Option<Self> {
        option_env!("QUOTA_BUILD_INFO").and_then(|json| serde_json::from_str(json).ok())
    }

    fn issue(&self, current: &Self) -> Option<&'static str> {
        if self.arch != current.arch {
            Some("Different CPU architecture")
        } else if self.data_format != current.data_format {
            Some("Incompatible account or settings format")
        } else {
            None
        }
    }

    pub fn downgrade_from(&self, current: &Self) -> Result<bool> {
        if self.version == current.version {
            return Ok(false);
        }
        let status = Command::new("/usr/bin/dpkg")
            .args(["--compare-versions", &self.version, "lt", &current.version])
            .status()?;
        match status.code() {
            Some(0) => Ok(true),
            Some(1) => Ok(false),
            _ => Err(Error::other("Could not compare package versions.")),
        }
    }
}

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Package {
    pub build: Build,
    pub sha256: String,
    pub executable: String,
}

#[derive(Default, Deserialize, Serialize)]
struct Index {
    // Newest publication first. IDs, never branch names, are used as filenames.
    packages: Vec<Package>,
    current: Option<String>,
    previous: Option<String>,
}

#[derive(Serialize)]
pub struct CatalogView {
    entries: Vec<Entry>,
    previous: Option<String>,
    blocked: Option<&'static str>,
}

#[derive(Serialize)]
struct Entry {
    build: Build,
    downgrade: bool,
    issue: Option<&'static str>,
}

pub(super) fn root() -> Result<PathBuf> {
    Ok(dirs::data_dir()
        .ok_or_else(|| Error::other("No application data directory."))?
        .join("quota-desktop/builds/v1"))
}

pub(super) fn digest(mut input: impl io::Read) -> Result<String> {
    let mut sha = Sha256::new();
    io::copy(&mut input, &mut sha)?;
    Ok(format!("{:x}", sha.finalize()))
}

fn valid_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|c| c.is_ascii_hexdigit())
}

pub(super) struct Catalog {
    dir: PathBuf,
    index: Index,
    _lock: File,
}

impl Catalog {
    pub fn open() -> Result<Self> {
        Self::at(root()?)
    }

    fn at(dir: PathBuf) -> Result<Self> {
        DirBuilder::new().recursive(true).mode(0o700).create(&dir)?;
        let lock = File::options()
            .create(true)
            .append(true)
            .open(dir.join("catalog.lock"))?;
        lock.lock()?;
        let index: Index = match fs::read(dir.join("catalog.json")) {
            Ok(json) => serde_json::from_slice(&json)?,
            Err(e) if e.kind() == ErrorKind::NotFound => Index::default(),
            Err(e) => return Err(e),
        };
        let mut ids = HashSet::new();
        if index
            .packages
            .iter()
            .any(|p| !valid_id(&p.build.id) || !ids.insert(&p.build.id))
        {
            return Err(Error::other("Invalid local build catalog."));
        }
        Ok(Self {
            dir,
            index,
            _lock: lock,
        })
    }

    fn path(&self, id: &str) -> PathBuf {
        debug_assert!(valid_id(id));
        self.dir.join(format!("{id}.deb"))
    }

    fn save(&self) -> Result<()> {
        let temp = self
            .dir
            .join(format!(".{:032x}.tmp", rand::random::<u128>()));
        let mut file = File::create_new(&temp)?;
        file.write_all(&serde_json::to_vec_pretty(&self.index)?)?;
        file.sync_all()?;
        fs::rename(temp, self.dir.join("catalog.json"))
    }

    fn protected(&self, id: &str) -> bool {
        self.index.current.as_deref() == Some(id) || self.index.previous.as_deref() == Some(id)
    }

    fn prune(&mut self) -> Result<()> {
        let mut branches = HashSet::new();
        let mut obsolete = Vec::new();
        let index = &mut self.index;
        index.packages.retain(|p| {
            let id = &p.build.id;
            let keep = branches.insert(p.build.branch.clone())
                || index.current.as_ref() == Some(id)
                || index.previous.as_ref() == Some(id);
            if !keep {
                obsolete.push(id.clone());
            }
            keep
        });
        self.save()?;
        for id in obsolete {
            let _ = fs::remove_file(self.path(&id));
        }
        Ok(())
    }

    pub fn package(&self, id: &str) -> Result<&Package> {
        self.index
            .packages
            .iter()
            .find(|p| p.build.id == id)
            .ok_or_else(|| Error::other("This build is no longer available. Refresh the list."))
    }

    pub fn activate(&mut self, id: &str) -> Result<()> {
        self.package(id)?;
        if self.index.current.as_deref() != Some(id) {
            self.index.previous = self.index.current.replace(id.into());
            self.prune()?;
        }
        Ok(())
    }

    // Also recognize packages installed outside Quota, e.g. by the Orca command.
    pub fn detect_installed(&mut self, path: &Path) -> Result<()> {
        if !self.index.packages.is_empty() && path.is_file() {
            let hash = digest(File::open(path)?)?;
            if let Some(installed) = self.index.packages.iter().find(|p| p.executable == hash) {
                self.activate(&installed.build.id.clone())?;
            }
        }
        Ok(())
    }

    pub fn publish(&mut self, build: Build, deb: &Path, binary: &Path) -> Result<()> {
        if !valid_id(&build.id) || self.package(&build.id).is_ok() {
            return Err(Error::other("Invalid or duplicate build ID."));
        }
        let executable = digest(File::open(binary)?)?;
        let path = self.path(&build.id);
        let mut output = File::create_new(&path)?;
        io::copy(&mut File::open(deb)?, &mut output)?;
        output.sync_all()?;
        let sha256 = digest(File::open(&path)?)?;
        self.index.packages.insert(
            0,
            Package {
                build,
                sha256,
                executable,
            },
        );
        self.prune()
    }

    pub fn delete(&mut self, id: &str) -> Result<()> {
        self.package(id)?;
        if self.protected(id) {
            return Err(Error::other(
                "The installed and previous packages are protected.",
            ));
        }
        self.index.packages.retain(|p| p.build.id != id);
        self.save()?;
        match fs::remove_file(self.path(id)) {
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            result => result,
        }
    }

    pub fn verified(&self, pkg: &Package) -> Result<File> {
        let mut file = File::open(self.path(&pkg.build.id))?;
        if digest(&file)? != pkg.sha256 {
            return Err(Error::other(
                "Package checksum mismatch. Rebuild this branch.",
            ));
        }
        io::Seek::rewind(&mut file)?;
        Ok(file)
    }

    fn recovery(&self, current: &Build) -> Result<()> {
        let pkg = self.package(&current.id)?;
        if self.index.current.as_deref() != Some(&current.id) || pkg.build != *current {
            return Err(Error::other(NO_ROLLBACK));
        }
        self.verified(pkg).map(|_| ())
    }

    pub fn select(&self, current: &Build, id: &str, allow_downgrade: bool) -> Result<&Package> {
        self.recovery(current)
            .map_err(|_| Error::other(NO_ROLLBACK))?;
        let pkg = self.package(id)?;
        if current.id == id {
            return Err(Error::other("This build is already running."));
        }
        if let Some(issue) = pkg.build.issue(current) {
            return Err(Error::other(issue));
        }
        if pkg.build.downgrade_from(current)? && !allow_downgrade {
            return Err(Error::other("Please confirm the downgrade."));
        }
        Ok(pkg)
    }

    pub fn view(&self, current: &Build) -> Result<CatalogView> {
        let blocked = self.recovery(current).err().map(|_| NO_ROLLBACK);
        let mut entries = Vec::new();
        for p in &self.index.packages {
            if p.build.id == current.id {
                continue;
            }
            let issue = if !self.path(&p.build.id).is_file() {
                Some("Package file missing")
            } else {
                p.build.issue(current)
            };
            entries.push(Entry {
                build: p.build.clone(),
                downgrade: p.build.downgrade_from(current)?,
                issue,
            });
        }
        Ok(CatalogView {
            entries,
            previous: self.index.previous.clone(),
            blocked,
        })
    }
}

#[cfg(test)]
#[path = "catalog_tests.rs"]
mod tests;
