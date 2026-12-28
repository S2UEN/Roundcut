//! Native-only path settings. The webview may request a picker, but it cannot
//! submit its own filesystem or executable paths via the review store.
use rusqlite::{params, Connection, OptionalExtension};
use std::path::{Path, PathBuf};

const DEFAULT: &str = r"M:\VOD";
const KEY: &str = "recordings";

fn setup(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS native_paths (
        key TEXT PRIMARY KEY NOT NULL,
        path TEXT NOT NULL
    ) WITHOUT ROWID;")
}

fn read(db: &Connection, key: &str) -> Result<Option<PathBuf>, String> {
    setup(db).map_err(|e| e.to_string())?;
    db.query_row("SELECT path FROM native_paths WHERE key=?1", [key], |row| row.get::<_, String>(0))
        .optional()
        .map(|s| s.map(PathBuf::from))
        .map_err(|e| e.to_string())
}

fn save(db: &Connection, key: &str, path: Option<&Path>) -> Result<(), String> {
    setup(db).map_err(|e| e.to_string())?;
    if let Some(path) = path {
        let value = path.to_str().ok_or("Folder name cannot be represented as text.")?;
        db.execute(
            "INSERT INTO native_paths(key,path) VALUES (?1,?2)
             ON CONFLICT(key) DO UPDATE SET path=excluded.path",
            params![key, value],
        )
    } else {
        db.execute("DELETE FROM native_paths WHERE key=?1", [key])
    }.map(|_| ()).map_err(|e| e.to_string())
}

pub(crate) fn read_path(key: &str) -> Result<Option<PathBuf>, String> {
    read(&crate::storage::open()?, key)
}

pub(crate) fn save_path(key: &str, path: Option<&Path>) -> Result<(), String> {
    save(&crate::storage::open()?, key, path)
}

#[cfg(windows)]
pub(crate) fn pick_folder(window: &tauri::WebviewWindow, title: &str) -> Result<Option<PathBuf>, String> {
    use windows::{
        core::{HRESULT, HSTRING},
        Win32::{
            Foundation::{ERROR_CANCELLED, HWND},
            System::Com::{CoInitializeEx, CoUninitialize, CoCreateInstance, CoTaskMemFree,
                          CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED},
            UI::Shell::{IFileOpenDialog, FileOpenDialog, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS,
                        FOS_PATHMUSTEXIST, FOS_NOCHANGEDIR, SIGDN_FILESYSPATH},
        },
    };

    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            // This guard is created only after a successful initialization.
            unsafe { CoUninitialize() }
        }
    }

    let owner = window.hwnd().map_err(|e| e.to_string())?;
    // Keep the COM interfaces on this thread and drop them before uninitializing.
    let pick = || -> windows::core::Result<Option<PathBuf>> {
        unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
            let _apartment = Apartment;
            let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
            dialog.SetTitle(&HSTRING::from(title))?;
            dialog.SetOptions(dialog.GetOptions()? | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM
                              | FOS_PATHMUSTEXIST | FOS_NOCHANGEDIR)?;
            if let Err(e) = dialog.Show(Some(HWND(owner.0))) {
                if e.code() == HRESULT::from_win32(ERROR_CANCELLED.0) {
                    return Ok(None);
                }
                return Err(e);
            }
            let value = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
            let path = value.to_string();
            CoTaskMemFree(Some(value.0.cast()));
            Ok(Some(PathBuf::from(path?)))
        }
    };
    pick().map_err(|e| format!("Could not open the folder picker. {e}"))
}

#[cfg(not(windows))]
pub(crate) fn pick_folder(_: &tauri::WebviewWindow, _: &str) -> Result<Option<PathBuf>, String> {
    Err("Folder selection currently requires Windows.".into())
}

fn validate(path: &Path) -> Result<(), String> {
    use std::path::Component;
    if !path.is_absolute() || path.components().any(|c| c == Component::ParentDir) {
        return Err("Choose an absolute recording folder.".into());
    }
    #[cfg(windows)]
    if !matches!(path.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), std::path::Prefix::Disk(_))) {
        return Err("Choose a folder on a local drive.".into());
    }
    // Check each directory so an ancestor junction cannot redirect exports.
    for folder in path.ancestors() {
        crate::check_directory(folder)
            .map_err(|e| format!("Could not open {}. {e}", path.display()))?;
    }
    Ok(())
}

#[tauri::command]
pub fn library_path() -> Result<String, String> {
    // Display the existing selection even if a removable drive is offline.
    let selected = read_path(KEY)?;
    Ok(selected.or_else(|| {
        let legacy = PathBuf::from(DEFAULT);
        legacy.is_dir().then_some(legacy)
    }).map(|p| p.display().to_string()).unwrap_or_default())
}

pub(crate) fn root() -> Result<PathBuf, String> {
    let path = PathBuf::from(library_path()?);
    if path.as_os_str().is_empty() {
        return Err("Choose a recording folder in Setup first.".into());
    }
    validate(&path)?;
    Ok(path)
}

#[tauri::command]
pub async fn choose_library(window: tauri::WebviewWindow) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = pick_folder(&window, "Choose your recording folder")? else {
            return Ok(None);
        };
        validate(&path)?;
        // Probe before committing so an unreadable folder does not replace a working one.
        crate::scan(&path).map_err(|e| format!("Cannot scan {}. {e}", path.display()))?;
        save_path(KEY, Some(&path))?;
        Ok(Some(path.display().to_string()))
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn path_settings_are_separate_and_support_unicode_and_reset() {
        let db = Connection::open_in_memory().unwrap();
        assert_eq!(read(&db, KEY).unwrap(), None);
        let selected = Path::new(r"D:\My videos\게임 🎥 [1]");
        save(&db, KEY, Some(selected)).unwrap();
        save(&db, "tools", Some(Path::new(r"C:\tools"))).unwrap();
        save(&db, "tools", None).unwrap();
        assert_eq!(read(&db, "tools").unwrap(), None);
        assert_eq!(read(&db, KEY).unwrap().as_deref(), Some(selected));
        save(&db, KEY, Some(Path::new(DEFAULT))).unwrap();
        assert_eq!(read(&db, KEY).unwrap().as_deref(), Some(Path::new(DEFAULT)));
    }

    #[test]
    fn validates_real_folders_and_rejects_invalid_selections() {
        let temp = std::env::temp_dir();
        assert!(validate(&temp).is_ok());
        assert!(validate(Path::new("relative")).is_err());
        assert!(validate(&temp.join("..")).is_err());
        assert!(validate(&std::env::current_exe().unwrap()).is_err());
        #[cfg(windows)]
        assert!(validate(Path::new(r"\\server\share\folder")).is_err());
    }
}
