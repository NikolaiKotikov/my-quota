use super::*;

struct Fixture(PathBuf);

impl Fixture {
    fn new() -> Self {
        Self(std::env::temp_dir().join(format!("quota-builds-{:x}", rand::random::<u128>())))
    }

    fn open(&self) -> Catalog {
        Catalog::at(self.0.clone()).unwrap()
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn build(n: u32, branch: Option<&str>) -> Build {
    Build {
        id: format!("{n:032x}"),
        branch: branch.map(str::to_owned),
        commit: "a".repeat(40),
        dirty: true,
        version: "1.7.1".into(),
        arch: "amd64".into(),
        built_at: "2026-01-01T10:00:00Z".into(),
        tests_skipped: true,
        data_format: 1,
    }
}

fn publish(catalog: &mut Catalog, build: &Build) {
    let source = catalog.dir.join(format!("{}.source", build.id));
    fs::write(&source, &build.id).unwrap();
    catalog.publish(build.clone(), &source, &source).unwrap();
    fs::remove_file(source).unwrap();
}

#[test]
fn same_version_and_commit_keep_exact_running_previous_and_newest() {
    let fixture = Fixture::new();
    let mut c = fixture.open();
    let [a, b, d, e] = [1, 2, 3, 4].map(|n| build(n, Some("feature/one")));
    publish(&mut c, &a);
    let installed = c.path(&a.id);
    c.detect_installed(&installed).unwrap();
    publish(&mut c, &b);
    c.activate(&b.id).unwrap();
    publish(&mut c, &d);
    publish(&mut c, &e);
    drop(c);

    let mut c = fixture.open();
    let view = c.view(&b).unwrap();
    assert_eq!(view.previous, Some(a.id.clone()));
    assert_eq!(view.entries.len(), 2);
    assert_eq!(view.entries[0].build, e);
    assert!(view.blocked.is_none());
    assert!(c.select(&b, &d.id, false).is_err());
    assert!(!c.path(&d.id).exists());
    assert!(c.delete(&b.id).is_err());
    assert!(c.delete(&a.id).is_err());
    assert!(c.select(&b, &b.id, false).is_err());
    assert_eq!(c.select(&b, &a.id, false).unwrap().build, a);
    c.activate(&a.id).unwrap();
    assert_eq!(c.view(&a).unwrap().previous, Some(b.id.clone()));
    c.activate(&e.id).unwrap();
    assert!(!c.path(&b.id).exists());
    assert!(c.path(&a.id).exists());
}

#[test]
fn detached_and_named_branches_are_independent_and_deletion_is_local() {
    let fixture = Fixture::new();
    let mut c = fixture.open();
    let a = build(1, Some("main"));
    let b = build(2, None);
    let d = build(3, None);
    let e = build(4, Some("feature/x"));
    for item in [&a, &b, &d, &e] {
        publish(&mut c, item);
    }
    assert!(c.path(&a.id).is_file() && c.path(&d.id).is_file());
    assert!(!c.path(&b.id).exists());
    c.delete(&e.id).unwrap();
    assert!(!c.path(&e.id).exists());
    assert!(c.delete("../../catalog.json").is_err());
    assert!(c.dir.join("catalog.json").exists());
    assert_eq!(c.index.packages.len(), 2);
}

#[test]
fn incompatible_and_older_versions_are_checked_again_at_selection() {
    let fixture = Fixture::new();
    let mut c = fixture.open();
    let a = build(1, Some("main"));
    let mut older = build(2, Some("older"));
    older.version = "1.6.10".into();
    let mut incompatible = build(3, Some("format"));
    incompatible.data_format = 2;
    let mut foreign = build(4, Some("other"));
    foreign.arch = "arm64".into();
    for item in [&a, &older, &incompatible, &foreign] {
        publish(&mut c, item);
    }
    c.activate(&a.id).unwrap();
    let view = c.view(&a).unwrap();
    assert!(view.entries[2].downgrade);
    assert!(c.select(&a, &older.id, false).is_err());
    assert!(c.select(&a, &older.id, true).is_ok());
    assert!(c.select(&a, &incompatible.id, true).is_err());
    assert!(c.select(&a, &foreign.id, true).is_err());
    c.activate(&incompatible.id).unwrap();
    assert!(c.select(&incompatible, &a.id, false).is_err());
}

#[test]
fn invalid_package_or_missing_recovery_cannot_be_installed() {
    let fixture = Fixture::new();
    let mut c = fixture.open();
    let a = build(1, Some("main"));
    let b = build(2, Some("test"));
    publish(&mut c, &a);
    publish(&mut c, &b);
    c.activate(&a.id).unwrap();
    fs::write(c.path(&b.id), "changed").unwrap();
    assert!(c.verified(c.package(&b.id).unwrap()).is_err());
    fs::write(c.path(&a.id), "changed").unwrap();
    assert!(c.view(&a).unwrap().blocked.is_some());
    fs::remove_file(c.path(&a.id)).unwrap();
    assert!(c.select(&a, &b.id, true).is_err());
    assert_eq!(c.view(&a).unwrap().blocked, Some(NO_ROLLBACK));
}

#[test]
fn simultaneous_publications_do_not_lose_branches() {
    let fixture = Fixture::new();
    std::thread::scope(|scope| {
        for n in 1..=5 {
            let f = &fixture;
            scope.spawn(move || publish(&mut f.open(), &build(n, Some(&format!("branch-{n}")))));
        }
    });
    let c = fixture.open();
    assert_eq!(c.index.packages.len(), 5);
    for pkg in &c.index.packages {
        assert!(c.verified(pkg).is_ok());
    }
}

#[test]
fn invalid_id_or_unreadable_catalog_does_not_replace_a_good_package() {
    let fixture = Fixture::new();
    let mut c = fixture.open();
    let a = build(1, Some("main"));
    publish(&mut c, &a);
    let file = c.path(&a.id);
    let mut bogus = a.clone();
    bogus.id = "../bad".into();
    assert!(c.publish(bogus, &file, &file).is_err());
    assert!(c.publish(a.clone(), &file, &file).is_err());
    fs::write(c.dir.join("catalog.json"), b"{").unwrap();
    drop(c);
    assert!(Catalog::at(fixture.0.clone()).is_err());
    assert_eq!(fs::read_to_string(file).unwrap(), a.id);
}
