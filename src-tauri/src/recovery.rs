//! SQLite snapshots contain only application state. Recording files and trusted
//! native executable/folder selections never enter the restore path.
use crate::storage::{self, Entries};
use rusqlite::{Connection, OpenFlags, TransactionBehavior};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Mutex,
    },
    time::{SystemTime, UNIX_EPOCH},
};

const DAY: u64 = 86_400_000;
const QUEUE: &str = "roundcut:queue";
const INVALID: &str = "This backup is damaged or incompatible. Choose another snapshot.";
static NEXT: AtomicU64 = AtomicU64::new(0);
static AUTO_FAILED: AtomicBool = AtomicBool::new(false);
static FILES: Mutex<()> = Mutex::new(());
static LOG: Mutex<()> = Mutex::new(());

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
fn message(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn folder() -> Result<PathBuf, String> {
    let dir = storage::directory()?;
    crate::check_directory(&dir).map_err(message)?;
    let path = dir.join("backups");
    fs::create_dir_all(&path).map_err(message)?;
    crate::check_directory(&path).map_err(message)?;
    Ok(path)
}

#[derive(Serialize, Debug)]
pub(crate) struct Backup {
    id: String,
    kind: String,
    created: u64,
}

#[derive(Serialize)]
pub(crate) struct Catalog {
    items: Vec<Backup>,
    warning: bool,
}

// Never take a source path from the webview. Resolve an opaque ID against
// regular, non-redirected files inside the local recovery directory.
fn catalog(dir: &Path) -> Result<Vec<Backup>, String> {
    let mut items = Vec::new();
    for entry in fs::read_dir(dir).map_err(message)? {
        let entry = entry.map_err(message)?;
        let Some(id) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        let Some((kind, stamp)) = id
            .strip_prefix("roundcut-")
            .and_then(|s| s.strip_suffix(".sqlite"))
            .and_then(|s| s.split_once('-'))
        else {
            continue;
        };
        if !matches!(kind, "auto" | "manual" | "safety" | "relink")
            || stamp.len() != 13
            || !stamp.bytes().all(|b| b.is_ascii_digit())
        {
            continue;
        }
        let info = fs::symlink_metadata(entry.path()).map_err(message)?;
        if info.is_file() && !crate::redirected(&info) {
            items.push(Backup {
                kind: kind.to_string(),
                created: stamp.parse().map_err(message)?,
                id,
            });
        }
    }
    items.sort_by_key(|item| std::cmp::Reverse(item.created));
    Ok(items)
}

fn checksum(rows: &Entries) -> Vec<u8> {
    let mut keys = rows.keys().collect::<Vec<_>>();
    keys.sort_unstable();
    let mut hash = Sha256::new();
    for key in keys {
        for field in [key, &rows[key]] {
            hash.update((field.len() as u64).to_le_bytes());
            hash.update(field.as_bytes());
        }
    }
    hash.finalize().to_vec()
}

fn write_snapshot(path: &Path, rows: &Entries) -> Result<(), String> {
    let mut db = Connection::open(path).map_err(message)?;
    storage::setup(&db).map_err(message)?;
    let tx = db.transaction().map_err(message)?;
    tx.execute_batch("CREATE TABLE snapshot(version INTEGER PRIMARY KEY, checksum BLOB NOT NULL)")
        .map_err(message)?;
    for (key, value) in rows {
        storage::put(&tx, key, value).map_err(message)?;
    }
    tx.execute("INSERT INTO snapshot VALUES (1,?1)", [checksum(rows)])
        .map_err(message)?;
    tx.commit().map_err(message)
}

fn read_snapshot(path: &Path) -> Result<Entries, String> {
    let db = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )
    .map_err(|_| INVALID)?;
    db.execute_batch("PRAGMA trusted_schema=OFF")
        .map_err(|_| INVALID)?;
    let status: String = db
        .query_row("PRAGMA quick_check", [], |r| r.get(0))
        .map_err(|_| INVALID)?;
    if status != "ok" {
        return Err(INVALID.into());
    }
    let expected: Vec<u8> = db
        .query_row("SELECT checksum FROM snapshot WHERE version=1", [], |r| {
            r.get(0)
        })
        .map_err(|_| INVALID)?;
    let rows = storage::read_all(&db).map_err(|_| INVALID)?;
    if checksum(&rows) != expected || rows.keys().any(|k| !storage::allowed(k)) {
        return Err(INVALID.into());
    }
    Ok(rows)
}

// Manual copies are never pruned. Rotation is confined to files matching
// the precise naming convention and is performed after a verified write.
fn snapshot(dir: &Path, rows: &Entries, kind: &str, stamp: u64) -> Result<(), String> {
    let _lock = FILES.lock().map_err(|_| "Backup operation interrupted.")?;
    let existing = catalog(dir)?;
    if kind == "auto"
        && existing
            .iter()
            .any(|b| b.kind == "auto" && b.created <= stamp && stamp - b.created < DAY)
    {
        return Ok(());
    }
    let mut time = stamp;
    while existing.iter().any(|b| b.created == time) {
        time += 1
    }
    let path = dir.join(format!("roundcut-{kind}-{time}.sqlite"));
    let temp = dir.join(format!(".snapshot-{}-{time}.tmp", std::process::id()));
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .map_err(message)?;
    let result = write_snapshot(&temp, rows)
        .and_then(|_| read_snapshot(&temp))
        .and_then(|_| fs::rename(&temp, &path).map_err(message));
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result?;
    if kind != "manual" {
        let keep = if kind == "auto" { 7 } else { 3 };
        for old in existing.iter().filter(|b| b.kind == kind).skip(keep - 1) {
            let _ = fs::remove_file(dir.join(&old.id));
        }
    }
    Ok(())
}

fn capture(db: &Connection, dir: &Path, kind: &str) -> Result<(), String> {
    let rows = storage::read_all(db).map_err(message)?;
    snapshot(dir, &rows, kind, now())
}

pub(crate) fn before_relink(db: &Connection) -> Result<(), String> {
    capture(db, &folder()?, "relink")
}

// Failure to back up must not prevent playback or a normal marker save.
pub(crate) fn automatic(rows: &Entries) {
    let stamp = now();
    if rows.is_empty() || stamp < NEXT.load(Ordering::Relaxed) {
        return;
    }
    let failed = folder()
        .and_then(|dir| snapshot(&dir, rows, "auto", stamp))
        .is_err();
    AUTO_FAILED.store(failed, Ordering::Relaxed);
    NEXT.store(
        stamp + if failed { 60_000 } else { 3_600_000 },
        Ordering::Relaxed,
    );
}

pub(crate) fn after_write(db: &Connection) {
    if now() >= NEXT.load(Ordering::Relaxed) {
        if let Ok(rows) = storage::read_all(db) {
            automatic(&rows)
        }
    }
}

fn replace(db: &mut Connection, dir: &Path, rows: &Entries, safety: bool) -> Result<(), String> {
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(message)?;
    if safety {
        capture(&tx, dir, "safety")?
    }
    tx.execute("DELETE FROM state", []).map_err(message)?;
    for (key, value) in rows {
        if key != QUEUE {
            storage::put(&tx, key, value).map_err(message)?
        }
    }
    tx.execute_batch("CREATE TABLE IF NOT EXISTS roundcut_restored (id INTEGER PRIMARY KEY)")
        .map_err(message)?;
    tx.commit().map_err(message)
}

// Startup only. Quarantine the original instead of deleting it, and refuse
// replacement if a journal may be live or SQLite reported an access error.
fn rebuild(dir: &Path, rows: &Entries) -> Result<(), String> {
    let path = dir.join("roundcut.sqlite");
    let info = fs::symlink_metadata(&path).map_err(message)?;
    if !info.is_file() || crate::redirected(&info) {
        return Err("Unexpected library location.".into());
    }
    for suffix in ["-wal", "-shm", "-journal"] {
        if dir
            .join(format!("roundcut.sqlite{suffix}"))
            .try_exists()
            .map_err(message)?
        {
            return Err(
                "A database journal is present. Close other Roundcut windows and retry.".into(),
            );
        }
    }
    let stamp = now();
    let fresh = dir.join(format!(".rebuild-{stamp}.tmp"));
    let old = dir.join(format!("roundcut-unreadable-{stamp}.sqlite"));
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&fresh)
        .map_err(message)?;
    let mut db = Connection::open(&fresh).map_err(message)?;
    storage::setup(&db).map_err(message)?;
    replace(&mut db, dir, rows, false)?;
    drop(db);
    fs::rename(&path, &old).map_err(message)?;
    if let Err(error) = fs::rename(&fresh, &path) {
        fs::rename(&old, &path).map_err(message)?;
        return Err(error.to_string());
    }
    Ok(())
}

fn restore(dir: &Path, id: &str, startup: bool) -> Result<(), String> {
    let backup = dir.join("backups");
    crate::check_directory(&backup).map_err(message)?;
    let rows = {
        let _lock = FILES.lock().map_err(|_| "Backup operation interrupted.")?;
        let item = catalog(&backup)?
            .into_iter()
            .find(|b| b.id == id)
            .ok_or("Backup unavailable. Refresh and try again.")?;
        read_snapshot(&backup.join(item.id))?
    };
    let path = dir.join("roundcut.sqlite");
    let mut db = Connection::open_with_flags(
        &path,
        OpenFlags::SQLITE_OPEN_READ_WRITE
            | OpenFlags::SQLITE_OPEN_CREATE
            | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )
    .map_err(message)?;
    let status = storage::setup(&db)
        .and_then(|_| db.query_row("PRAGMA quick_check", [], |r| r.get::<_, String>(0)));
    match status {
        Ok(s) if s == "ok" => replace(&mut db, &backup, &rows, true),
        Err(ref e)
            if !matches!(
                e.sqlite_error_code(),
                Some(rusqlite::ErrorCode::DatabaseCorrupt | rusqlite::ErrorCode::NotADatabase)
            ) =>
        {
            Err(e.to_string())
        }
        _ if startup => {
            drop(db);
            rebuild(dir, &rows)
        }
        _ => Err("Restart Roundcut to recover an unreadable database.".into()),
    }
}

#[tauri::command]
pub(crate) fn list_backups() -> Result<Catalog, String> {
    Ok(Catalog {
        items: catalog(&folder()?)?,
        warning: AUTO_FAILED.load(Ordering::Relaxed),
    })
}

#[tauri::command]
pub(crate) async fn create_backup() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| capture(&storage::open()?, &folder()?, "manual"))
        .await
        .map_err(message)?
}

#[tauri::command]
pub(crate) async fn restore_backup(id: String, startup: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = storage::directory()?;
        crate::check_directory(&dir).map_err(message)?;
        restore(&dir, &id, startup)
    })
    .await
    .map_err(message)?
}

fn record(path: &Path, kind: &str) -> Result<(), String> {
    let Ok(_lock) = LOG.try_lock() else {
        return Ok(());
    };
    if !matches!(kind, "panic" | "error" | "rejection") {
        return Err("Unsupported diagnostic category.".into());
    }
    if let Ok(info) = fs::symlink_metadata(path) {
        if !info.is_file() || crate::redirected(&info) {
            return Err("Unexpected diagnostic location.".into());
        }
    }
    let mut file = OpenOptions::new()
        .append(true)
        .create(true)
        .open(path)
        .map_err(message)?;
    if file.metadata().map_err(message)?.len() > 64 * 1024 {
        file.set_len(0).map_err(message)?;
    }
    writeln!(file, "{} {} {kind}", now(), env!("CARGO_PKG_VERSION")).map_err(message)
}

#[tauri::command]
pub(crate) fn log_fault(kind: String) {
    if let Ok(dir) = storage::directory() {
        let _ = record(&dir.join("crash.log"), &kind);
    }
}

pub(crate) fn install_panic_log() {
    let prior = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        log_fault("panic".into());
        prior(info);
    }));
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;
    static SERIAL: AtomicUsize = AtomicUsize::new(0);

    // Every file under test lives in a fresh, private temp directory.
    struct Scratch(PathBuf);
    impl Scratch {
        fn new() -> Self {
            let name = format!(
                "roundcut-test-{}-{}-{}",
                std::process::id(),
                now(),
                SERIAL.fetch_add(1, Ordering::Relaxed)
            );
            let dir = std::env::temp_dir().join(name);
            fs::create_dir(&dir).unwrap();
            fs::create_dir(dir.join("backups")).unwrap();
            Self(dir)
        }
        fn live(&self) -> Connection {
            let db = Connection::open(self.0.join("roundcut.sqlite")).unwrap();
            storage::setup(&db).unwrap();
            db
        }
        fn backups(&self) -> PathBuf {
            self.0.join("backups")
        }
    }
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn sample() -> Entries {
        Entries::from([
            (
                "review:test:3".into(),
                r#"[{"id":"manual","note":"kept"}]"#.into(),
            ),
            ("roundcut:clips".into(), "[]".into()),
            ("roundcut:gpu".into(), "off".into()),
            (QUEUE.into(), "[]".into()),
        ])
    }
    fn first(dir: &Scratch) -> String {
        catalog(&dir.backups()).unwrap().first().unwrap().id.clone()
    }
    #[test]
    fn restore_saves_current_state_and_keeps_trusted_paths() {
        let dir = Scratch::new();
        let db = dir.live();
        db.execute_batch(
            "CREATE TABLE native_paths(key TEXT,path TEXT);
            INSERT INTO native_paths VALUES ('ffmpeg','trusted');",
        )
        .unwrap();
        storage::put(&db, "roundcut:gpu", "auto").unwrap();
        snapshot(&dir.backups(), &sample(), "manual", now()).unwrap();
        let selected = first(&dir);
        restore(&dir.0, &selected, false).unwrap();
        assert_eq!(
            db.query_row("SELECT path FROM native_paths", [], |r| r
                .get::<_, String>(0))
                .unwrap(),
            "trusted"
        );
        assert!(db.table_exists(None, "roundcut_restored").unwrap());
        let mut expected = sample();
        expected.remove(QUEUE);
        assert_eq!(storage::read_all(&db).unwrap(), expected);
        let safety = first(&dir);
        assert!(safety.starts_with("roundcut-safety-"));
        restore(&dir.0, &safety, false).unwrap();
        assert_eq!(
            storage::read_all(&db).unwrap(),
            Entries::from([("roundcut:gpu".into(), "auto".into())])
        );
    }
    #[test]
    fn damaged_snapshot_and_unknown_id_do_not_change_library() {
        let dir = Scratch::new();
        let db = dir.live();
        storage::put(&db, "roundcut:gpu", "auto").unwrap();
        snapshot(&dir.backups(), &sample(), "manual", now()).unwrap();
        let id = first(&dir);
        let path = dir.backups().join(&id);
        let altered = Connection::open(&path).unwrap();
        altered.execute("DELETE FROM state", []).unwrap();
        drop(altered);
        assert!(restore(&dir.0, &id, false).is_err());
        fs::write(path, b"broken").unwrap();
        assert!(restore(&dir.0, &id, false).is_err());
        assert!(restore(&dir.0, "../roundcut.sqlite", true).is_err());
        assert_eq!(storage::read_all(&db).unwrap()["roundcut:gpu"], "auto");
    }
    #[test]
    fn failed_replace_rolls_back_every_row() {
        let dir = Scratch::new();
        let db = dir.live();
        storage::put(&db, "roundcut:clips", "old").unwrap();
        db.execute_batch(
            "CREATE TRIGGER reject BEFORE INSERT ON state BEGIN SELECT RAISE(ABORT,'fail'); END;",
        )
        .unwrap();
        snapshot(&dir.backups(), &sample(), "manual", now()).unwrap();
        assert!(restore(&dir.0, &first(&dir), false).is_err());
        assert_eq!(storage::read_all(&db).unwrap()["roundcut:clips"], "old");
    }
    #[test]
    fn daily_rotation_is_scoped_and_preserves_manual_snapshots() {
        let dir = Scratch::new();
        let path = dir.backups();
        fs::write(path.join("personal.sqlite"), "untouched").unwrap();
        let time = now();
        snapshot(&path, &sample(), "manual", time - 1).unwrap();
        for i in 0..9 {
            snapshot(&path, &sample(), "auto", time + i * DAY).unwrap();
            snapshot(&path, &sample(), "auto", time + i * DAY + 100).unwrap();
        }
        let items = catalog(&path).unwrap();
        assert_eq!(items.len(), 8);
        assert_eq!(items[6].created, time + 2 * DAY);
        assert_eq!(items[7].kind, "manual");
        assert_eq!(
            fs::read_to_string(path.join("personal.sqlite")).unwrap(),
            "untouched"
        );
    }
    #[test]
    fn startup_rescue_keeps_the_unreadable_database() {
        let dir = Scratch::new();
        snapshot(&dir.backups(), &sample(), "manual", now()).unwrap();
        fs::write(
            dir.0.join("roundcut.sqlite"),
            b"Unreadable database content",
        )
        .unwrap();
        let id = first(&dir);
        assert!(restore(&dir.0, &id, false).is_err());
        restore(&dir.0, &id, true).unwrap();
        assert_eq!(
            storage::read_all(&dir.live()).unwrap()["roundcut:gpu"],
            "off"
        );
        let old = fs::read_dir(&dir.0)
            .unwrap()
            .flatten()
            .find(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with("roundcut-unreadable-")
            })
            .unwrap();
        assert_eq!(
            fs::read(old.path()).unwrap(),
            b"Unreadable database content"
        );
    }
    #[test]
    fn diagnostics_never_persist_arbitrary_messages() {
        let dir = Scratch::new();
        let path = dir.0.join("crash.log");
        assert!(record(&path, "error: confidential video path").is_err());
        assert!(!path.exists());
        record(&path, "rejection").unwrap();
        let log = fs::read_to_string(path).unwrap();
        assert_eq!(log.split_whitespace().count(), 3);
        assert!(log.ends_with(" rejection\n"));
    }
}
