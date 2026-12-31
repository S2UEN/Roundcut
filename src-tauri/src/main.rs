#![windows_subsystem = "windows"]

mod updates;
mod recovery;
mod relink;
mod storage;
mod library;
mod tools;
mod export;
mod detect;
mod rounds;
mod match_hud;
mod analysis;

use std::{
    fs::{self, Metadata, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

const EXPORT_DIR: &str = "Roundcut Exports";

#[derive(serde::Serialize)]
struct Vod {
    path: String,
    name: String,
    size: u64,
    modified: u64,
}

// Windows junctions and other reparse points can also redirect a path.
#[cfg(windows)]
fn redirected(metadata: &Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
    metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
}

#[cfg(not(windows))]
fn redirected(metadata: &Metadata) -> bool {
    metadata.is_symlink()
}

fn check_directory(path: &Path) -> io::Result<()> {
    let metadata = fs::symlink_metadata(path)?;
    if !metadata.is_dir() || redirected(&metadata) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            format!("Expected a regular folder at {}", path.display()),
        ));
    }
    Ok(())
}

fn scan(root: &Path) -> io::Result<Vec<Vod>> {
    check_directory(root)?;
    let mut results = Vec::new();
    for item in fs::read_dir(root)? {
        let path = item?.path();
        if !path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("mp4")) {
            continue;
        }
        let metadata = match fs::symlink_metadata(&path) {
            Ok(m) if m.is_file() && !redirected(&m) => m,
            Ok(_) => continue,
            Err(err) if err.kind() == io::ErrorKind::NotFound => continue,
            Err(err) => return Err(err),
        };
        let (Some(full), Some(name)) = (path.to_str(), path.file_name().and_then(|s| s.to_str())) else {
            continue;
        };
        results.push(Vod {
            name: name.to_owned(),
            path: full.to_owned(),
            size: metadata.len(),
            modified: metadata.modified()?.duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64,
        });
    }
    results.sort_by(|a, b| b.modified.cmp(&a.modified).then_with(|| a.name.cmp(&b.name)));
    Ok(results)
}

fn valid_export_name(name: &str) -> bool {
    let Some((stem, extension)) = name.rsplit_once('.') else {
        return false;
    };
    if !matches!(extension.to_ascii_lowercase().as_str(), "xml" | "fcpxml" | "csv")
        || stem.trim_matches([' ', '.']).is_empty()
        || name.chars().any(|c| c.is_control() || r#"<>:"/\|?*"#.contains(c))
    {
        return false;
    }
    // Windows treats these names as devices even with an added extension.
    let device = stem.split('.').next().unwrap_or_default().trim().to_ascii_uppercase();
    !matches!(device.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$" | "CLOCK$")
        && !["LPT", "COM"].iter().any(|prefix| {
            device.strip_prefix(*prefix).is_some_and(|suffix| {
                suffix.chars().count() == 1 && "0123456789¹²³".contains(suffix)
            })
        })
}

fn export(root: &Path, name: &str, content: &str) -> io::Result<PathBuf> {
    if !valid_export_name(name) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Choose a plain XML or CSV filename.",
        ));
    }
    check_directory(root)?;
    let folder = root.join(EXPORT_DIR);
    if let Err(err) = fs::create_dir(&folder) {
        if err.kind() != io::ErrorKind::AlreadyExists {
            return Err(err);
        }
    }
    check_directory(&folder)?;
    let path = folder.join(name);
    let mut output = OpenOptions::new().write(true).create_new(true).open(&path)?;
    output.write_all(content.as_bytes())?;
    output.sync_all()?;
    Ok(path)
}

#[tauri::command]
async fn list_vods(app: tauri::AppHandle, known_paths: Option<Vec<String>>) -> Result<Vec<Vod>, String> {
    tauri::async_runtime::spawn_blocking(move || list_local(app, known_paths.unwrap_or_default()))
        .await.map_err(|err| err.to_string())?
}

fn list_local(app: tauri::AppHandle, known_paths: Vec<String>) -> Result<Vec<Vod>, String> {
    use tauri::Manager;
    let root = library::root()?;
    let videos = scan(&root).map_err(|err| format!("Could not read {}. {err}", root.display()))?;
    // Never grant an entire folder (or a glob supplied by the renderer).
    let scope = app.asset_protocol_scope();
    let known: std::collections::HashSet<_> = known_paths.into_iter().collect();
    for video in &videos {
        if known.contains(&video.path) { continue; }
        scope.allow_file(&video.path).map_err(|err| err.to_string())?;
    }
    Ok(videos)
}

#[tauri::command]
fn save_export(name: String, content: String) -> Result<String, String> {
    export(&library::root()?, &name, &content)
        .map(|path| path.display().to_string())
        .map_err(|err| format!("Could not save {name}. {err}"))
}

#[tauri::command]
fn open_ffmpeg_download() -> Result<(), String> {
    let windows = std::env::var_os("SystemRoot").ok_or("Windows folder unavailable.")?;
    std::process::Command::new(PathBuf::from(windows).join("explorer.exe"))
        .arg("https://www.gyan.dev/ffmpeg/builds/")
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open the FFmpeg download page. {e}"))
}

#[tauri::command]
async fn player_fullscreen(window: tauri::WebviewWindow, enabled: bool) -> Result<(), String> {
    window.set_fullscreen(enabled).map_err(|e| e.to_string())
}

fn main() {
    recovery::install_panic_log();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![relink::relink_vod, recovery::list_backups, recovery::create_backup, recovery::restore_backup, recovery::log_fault,
            updates::check_updates, updates::open_releases, player_fullscreen, list_vods, save_export, analysis::analyze_vod, analysis::cancel_analysis,
            library::library_path, library::choose_library, open_ffmpeg_download, tools::install_ffmpeg, tools::tools_status, tools::use_tools, tools::choose_tools,
            storage::load_state, storage::save_state, storage::save_review_state, storage::migrate_state, storage::all_state, export::export_clips])
        .run(tauri::generate_context!())
        .expect("Could not start Roundcut");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unsafe_names() {
        for name in [
            r"..\game.xml", "../game.csv", "a/b.csv", "game.mp4", "x.csv:stream.xml",
            r"C:\game.xml", "CON.csv", "aux.old.xml", "LPT¹.xml", ".xml", "x.xml ",
        ] {
            assert!(!valid_export_name(name), "{name}");
        }
        assert!(valid_export_name("Highlights.fcpxml"));
        assert!(valid_export_name("Match 02 - Ascent.2026.xml"));
    }

    #[test]
    fn scans_only_top_level_mp4_and_never_overwrites_exports() -> io::Result<()> {
        let root = std::env::temp_dir().join(format!(
            "roundcut-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()
        ));
        fs::create_dir(&root)?;
        let folder = root.join("folder.mp4");
        fs::create_dir(&folder)?;
        fs::write(folder.join("nested.mp4"), b"ignored")?;
        fs::write(root.join("match.MP4"), b"abc")?;
        let file = export(&root, "shots.csv", "first")?;
        assert_eq!(file, root.join(EXPORT_DIR).join("shots.csv"));
        assert_eq!(export(&root, "shots.csv", "second").unwrap_err().kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(fs::read_to_string(file)?, "first");
        let videos = scan(&root)?;
        assert_eq!(videos.len(), 1);
        assert_eq!(videos[0].name, "match.MP4");
        assert_eq!(videos[0].size, 3);
        assert!(videos[0].modified > 0);
        fs::remove_dir_all(root)
    }
}
