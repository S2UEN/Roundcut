//! Discover installed FFmpeg without launching programs from PATH. Only the
//! bundled pair or an explicitly selected installation may run media jobs.
mod installer;
use crate::library;
const MANAGED: &str = "managed_ffmpeg";
static SETUP: Mutex<()> = Mutex::new(());
use std::{
    env, fs,
    io::Read,
    path::{Component, Path, PathBuf},
    sync::Mutex,
};

const SETTING: &str = "ffmpeg";
static PICKED: Mutex<Option<PathBuf>> = Mutex::new(None);

#[derive(serde::Serialize)]
pub(crate) struct ToolsStatus {
    directory: Option<PathBuf>,
    source: &'static str,
    selected: Option<PathBuf>,
    detected: Vec<PathBuf>,
}

fn bundled() -> Result<PathBuf, String> {
    env::current_exe()
        .map(|exe| exe.with_file_name("tools"))
        .map_err(|e| e.to_string())
}

fn local(path: &Path) -> bool {
    // Ignore relative PATH entries, UNC shares and device paths.
    #[cfg(windows)]
    if !matches!(path.components().next(),
        Some(Component::Prefix(p)) if matches!(p.kind(), std::path::Prefix::Disk(_))
    ) {
        return false;
    }
    path.is_absolute()
        && path.to_str().is_some()
        && !path.components().any(|c| c == Component::ParentDir)
}

fn executable(path: &Path) -> bool {
    if !fs::symlink_metadata(path).is_ok_and(|m| m.is_file() && !crate::redirected(&m)) {
        return false;
    }
    // A lightweight format check only. Trust still comes from user selection.
    let mut header = [0; 2];
    fs::File::open(path)
        .and_then(|mut f| f.read_exact(&mut header))
        .is_ok()
        && &header == b"MZ"
}

fn valid(dir: &Path) -> bool {
    local(dir)
        && crate::check_directory(dir).is_ok()
        && executable(&dir.join("ffmpeg.exe"))
        && executable(&dir.join("ffprobe.exe"))
}

fn locate(dir: PathBuf) -> Option<PathBuf> {
    if valid(&dir) {
        return Some(dir);
    }
    let bin = dir.join("bin");
    valid(&bin).then_some(bin)
}

fn discover() -> Vec<PathBuf> {
    let mut candidates: Vec<_> =
        env::split_paths(&env::var_os("PATH").unwrap_or_default()).collect();
    candidates.push(PathBuf::from(r"C:\ffmpeg"));
    for key in ["ProgramFiles", "LOCALAPPDATA"] {
        let Some(root) = env::var_os(key).map(PathBuf::from).filter(|p| local(p)) else {
            continue;
        };
        candidates.push(root.join("ffmpeg"));
        candidates.push(root.join("Programs/ffmpeg"));
        // WinGet's Links directory may contain symlinks. Show the user the
        // real binaries under Packages instead of trusting those links.
        for packages in ["Microsoft/WinGet/Packages", "WinGet/Packages"] {
            let Ok(entries) = fs::read_dir(root.join(packages)) else {
                continue;
            };
            for entry in entries.flatten() {
                if !entry
                    .file_name()
                    .to_string_lossy()
                    .to_ascii_lowercase()
                    .contains("ffmpeg")
                    || crate::check_directory(&entry.path()).is_err()
                {
                    continue;
                }
                candidates.push(entry.path());
                if let Ok(children) = fs::read_dir(entry.path()) {
                    candidates.extend(children.flatten().map(|child| child.path()));
                }
            }
        }
    }
    let mut paths: Vec<PathBuf> = Vec::new();
    for candidate in candidates.into_iter().filter_map(locate) {
        if !paths
            .iter()
            .any(|p| p.as_os_str().eq_ignore_ascii_case(candidate.as_os_str()))
        {
            paths.push(candidate);
        }
    }
    paths
}

fn resolve(selected: Option<&Path>, bundled: &Path) -> Option<PathBuf> {
    let dir = selected.unwrap_or(bundled);
    valid(dir).then(|| dir.to_owned())
}

fn status(mut detected: Vec<PathBuf>) -> Result<ToolsStatus, String> {
    let selected = library::read_path(SETTING)?;
    let included = bundled()?;
    let managed = library::read_path(MANAGED)?.filter(|p| valid(p));
    let mut directory = resolve(selected.as_deref(), &included);
    let source = if directory.is_some() {
        if selected.is_some() {
            "selected"
        } else {
            "bundled"
        }
    } else if managed.is_some() {
        directory = managed;
        "managed"
    } else {
        "missing"
    };
    if directory.is_none() && valid(&included) && !detected.contains(&included) {
        detected.push(included);
    }
    detected.retain(|p| Some(p) != directory.as_ref());
    Ok(ToolsStatus {
        directory,
        source,
        selected,
        detected,
    })
}

pub(crate) fn directory() -> Result<PathBuf, String> {
    status(vec![])?
        .directory
        .ok_or_else(|| "FFmpeg is unavailable. Install it or choose a folder in Setup.".to_owned())
}

#[tauri::command]
pub(crate) async fn install_ffmpeg(
    on_progress: tauri::ipc::Channel<String>,
) -> Result<ToolsStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = SETUP
            .try_lock()
            .map_err(|_| "FFmpeg setup is already running.")?;
        let current = status(discover())?;
        if current.directory.is_some() || !current.detected.is_empty() {
            return Ok(current);
        }
        let root = env::var_os("LOCALAPPDATA").ok_or("Local application folder unavailable.")?;
        let parent = PathBuf::from(root)
            .join("local.roundcut.desktop")
            .join("ffmpeg");
        let bin = installer::install(&parent, |s| {
            let _ = on_progress.send(s.to_owned());
        })?;
        library::save_path(MANAGED, Some(&bin))?;
        status(vec![])
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn tools_status() -> Result<ToolsStatus, String> {
    tauri::async_runtime::spawn_blocking(|| status(discover()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn choose_tools(window: tauri::WebviewWindow) -> Result<Option<PathBuf>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        *PICKED.lock().unwrap() = None;
        let folder = library::pick_folder(
            &window,
            "Choose the folder containing ffmpeg.exe and ffprobe.exe",
        )?;
        let selected = match folder {
            None => None,
            Some(path) => Some(locate(path).ok_or(
                "Choose a local folder with both ffmpeg.exe and ffprobe.exe, or its parent folder.",
            )?),
        };
        *PICKED.lock().unwrap() = selected.clone();
        Ok(selected)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn use_tools(path: Option<PathBuf>) -> Result<ToolsStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = SETUP
            .try_lock()
            .map_err(|_| "FFmpeg setup is already running.")?;
        let detected = status(discover())?.detected;
        let picked = PICKED.lock().unwrap().take();
        if let Some(dir) = &path {
            if (picked.as_ref() != Some(dir) && !detected.contains(dir)) || !valid(dir) {
                return Err("FFmpeg location changed. Choose the folder again.".into());
            }
        }
        library::save_path(SETTING, path.as_deref())?;
        status(detected)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chosen_folder_checks_both_binaries_and_preserves_explicit_choice() {
        let root = env::temp_dir().join(format!(
            "roundcut-tools-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let bin = root.join("bin");
        fs::create_dir_all(&bin).unwrap();
        fs::write(bin.join("ffmpeg.exe"), b"MZ").unwrap();
        assert_eq!(locate(root.clone()), None);
        fs::write(bin.join("ffprobe.exe"), b"not a binary").unwrap();
        assert_eq!(locate(root.clone()), None);
        fs::write(bin.join("ffprobe.exe"), b"MZ").unwrap();
        assert_eq!(locate(root.clone()), Some(bin.clone()));
        assert_eq!(locate(bin.clone()), Some(bin.clone()));
        assert_eq!(resolve(None, &bin), Some(bin.clone()));
        assert_eq!(resolve(Some(&bin), &root), Some(bin.clone()));
        assert_eq!(resolve(Some(&root), &bin), None);
        fs::remove_file(bin.join("ffmpeg.exe")).unwrap();
        assert_eq!(resolve(Some(&bin), &root), None);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn ignores_relative_and_network_paths() {
        for path in [
            "",
            ".",
            "bin",
            "../ffmpeg",
            r"\\server\share",
            r"\\?\C:\Tools",
        ] {
            assert!(!local(Path::new(path)));
        }
    }
}
