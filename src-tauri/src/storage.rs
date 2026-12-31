//! A review, its analysis and its position are separate rows keyed by the
//! original file path + modification time. The roundcut: namespace stores
//! library and preference documents. Videos never enter this database.
use rusqlite::{params, Connection, OptionalExtension};
use std::{collections::HashMap, env, fs, path::PathBuf, time::Duration};

pub(crate) type Entries = HashMap<String, String>;

pub(crate) fn allowed(key: &str) -> bool {
    ["review:", "analysis:review:", "position:review:", "roundcut:"]
        .iter()
        .any(|prefix| key.starts_with(*prefix) && key.len() > prefix.len())
}

pub(crate) fn setup(db: &Connection) -> rusqlite::Result<()> {
    db.busy_timeout(Duration::from_secs(5))?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS state (
            key TEXT PRIMARY KEY NOT NULL,
            value TEXT NOT NULL
         ) WITHOUT ROWID;",
    )
}

pub(crate) fn directory() -> Result<PathBuf, String> {
    let local = env::var_os("LOCALAPPDATA")
        .ok_or_else(|| "LOCALAPPDATA is unavailable. Cannot open the Roundcut library.".to_owned())?;
    let dir = PathBuf::from(local).join("local.roundcut.desktop");
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create library folder: {e}"))?;
    Ok(dir)
}

pub(crate) fn open() -> Result<Connection, String> {
    let dir = directory()?;
    let db = Connection::open(dir.join("roundcut.sqlite"))
        .map_err(|e| format!("Cannot open Roundcut database: {e}"))?;
    setup(&db).map_err(|e| format!("Cannot initialize Roundcut database: {e}"))?;
    Ok(db)
}

pub(crate) fn put(db: &Connection, key: &str, value: &str) -> rusqlite::Result<()> {
    db.execute(
        "INSERT INTO state(key,value) VALUES (?1,?2)
         ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub(crate) fn read_all(db: &Connection) -> rusqlite::Result<Entries> {
    let mut statement = db.prepare("SELECT key,value FROM state")?;
    let pairs = statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
    pairs.collect()
}

// An interrupted upgrade must never replace edited data with an older
// WebView copy. The entire batch is committed or rolled back together.
fn migrate(db: &mut Connection, entries: Entries) -> rusqlite::Result<usize> {
    let tx = db.transaction()?;
    let mut added = 0;
    {
        let mut stmt = tx.prepare(
            "INSERT INTO state(key,value) VALUES (?1,?2) ON CONFLICT(key) DO NOTHING",
        )?;
        for (key, value) in entries {
            if allowed(&key) {
                added += stmt.execute(params![key, value])?;
            }
        }
    }
    tx.commit()?;
    Ok(added)
}

#[tauri::command]
pub fn load_state(key: String) -> Result<Option<String>, String> {
    if !allowed(&key) {
        return Err("Invalid Roundcut storage key.".into());
    }
    open()?
        .query_row("SELECT value FROM state WHERE key=?1", [key], |row| row.get(0))
        .optional()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn all_state() -> Result<Entries, String> {
    let rows = read_all(&open()?).map_err(|e| e.to_string())?;
    crate::recovery::automatic(&rows);
    Ok(rows)
}

// A finished scan must never leave markers and round metadata out of sync.
fn save_review(db: &mut Connection, key: &str, marks: &str, analysis: &str) -> rusqlite::Result<()> {
    let tx = db.transaction()?;
    put(&tx, key, marks)?;
    put(&tx, &format!("analysis:{key}"), analysis)?;
    tx.commit()
}

#[tauri::command]
pub fn save_review_state(key: String, marks: String, analysis: String) -> Result<(), String> {
    if !key.starts_with("review:") || !allowed(&key) {
        return Err("Invalid recording key.".into());
    }
    let mut db = open()?;
    save_review(&mut db, &key, &marks, &analysis).map_err(|e| e.to_string())?;
    crate::recovery::after_write(&db);
    Ok(())
}

#[tauri::command]
pub fn save_state(key: String, value: String) -> Result<(), String> {
    if !allowed(&key) {
        return Err("Invalid Roundcut storage key.".into());
    }
    let db = open()?;
    put(&db, &key, &value).map_err(|e| e.to_string())?;
    crate::recovery::after_write(&db);
    Ok(())
}

#[tauri::command]
pub fn migrate_state(entries: Entries) -> Result<i64, String> {
    let mut db = open()?;
    // Don't merge old WebView data back into a deliberately restored snapshot.
    if db.table_exists(None, "roundcut_restored").map_err(|e| e.to_string())? {
        return Ok(-1);
    }
    migrate(&mut db, entries).map(|n| n as i64).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scan_results_are_atomic() {
        let mut db = Connection::open_in_memory().unwrap();
        setup(&db).unwrap();
        save_review(&mut db, "review:test", "old", "first").unwrap();
        db.execute_batch("CREATE TRIGGER reject BEFORE UPDATE ON state WHEN NEW.key LIKE 'analysis:%' BEGIN SELECT RAISE(ABORT,'fail'); END;").unwrap();
        assert!(save_review(&mut db, "review:test", "new", "second").is_err());
        let rows = read_all(&db).unwrap();
        assert_eq!(rows["review:test"], "old");
        assert_eq!(rows["analysis:review:test"], "first");
    }

    #[test]
    fn upgrades_once_without_overwriting_edits_or_restoring_deleted_markers() {
        let mut db = Connection::open_in_memory().unwrap();
        setup(&db).unwrap();
        let key = r"review:M:\VOD\試合.mp4:12345";
        let mut old = Entries::from([
            (key.into(), r#"[{"note":"player's clip","favorite":true}]"#.into()),
            (format!("analysis:{key}"), r#"{"complete":true,"dismissed":[]}"#.into()),
            (format!("position:{key}"), "20.5".into()),
            ("roundcut:clips".into(), "[]".into()),
        ]);
        let backup = old.clone();
        old.insert("unrelated:data".into(), "unrelated".into());
        assert_eq!(migrate(&mut db, old).unwrap(), 4);
        assert_eq!(read_all(&db).unwrap(), backup);
        put(&db, key, "[]").unwrap();
        put(&db, "roundcut:settings", r#"{"lead":4}"#).unwrap();
        assert_eq!(migrate(&mut db, backup).unwrap(), 0);
        let values = read_all(&db).unwrap();
        assert_eq!(values[key], "[]");
        assert_eq!(values["roundcut:settings"], r#"{"lead":4}"#);
        assert_eq!(values.len(), 5);
    }

    #[test]
    fn failure_rolls_back_entire_migration() {
        let mut db = Connection::open_in_memory().unwrap();
        setup(&db).unwrap();
        db.execute_batch(
            "CREATE TRIGGER fail_second BEFORE INSERT ON state
             WHEN (SELECT count(*) FROM state)>0
             BEGIN SELECT RAISE(ABORT, 'simulated storage failure'); END;",
        ).unwrap();
        let batch = Entries::from([
            ("review:a:1".into(), "[]".into()),
            ("review:b:2".into(), "[]".into()),
        ]);
        assert!(migrate(&mut db, batch).is_err());
        assert!(read_all(&db).unwrap().is_empty());
    }
}
