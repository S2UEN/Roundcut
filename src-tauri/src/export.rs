//! One FFmpeg process at a time. Never accept a destination from the webview.
use std::{
    collections::HashMap,
    fs,
    io::{self, BufRead, BufReader},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Mutex,
};
use tauri::ipc::Channel;

#[derive(serde::Deserialize)]
pub struct ClipRequest {
    pub path: String,
    pub name: String,
    pub start: f64,
    pub end: f64,
}

static EXPORT_LOCK: Mutex<()> = Mutex::new(());

#[tauri::command]
pub async fn export_clips(
    clips: Vec<ClipRequest>,
    precise: bool,
    on_progress: Channel<u32>,
) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = EXPORT_LOCK.try_lock().map_err(|_| "An export is already running.")?;
        let tools = crate::tools::directory()?;
        let folder = crate::library::root()?.join(super::EXPORT_DIR);
        run(&tools, &folder, &clips, precise, |pct| {
            let _ = on_progress.send(pct);
        })
    }).await.map_err(|e| e.to_string())?
}

fn tool(tools: &Path, exe: &str) -> Command {
    let mut cmd = Command::new(tools.join(exe));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.stdin(Stdio::null())
        .args(["-v", "error", "-protocol_whitelist", "file", "-f", "mov"]);
    cmd
}

fn duration(tools: &Path, source: &str) -> Result<f64, String> {
    let result = tool(tools, "ffprobe.exe")
        .args(["-select_streams", "v:0", "-show_entries", "stream=duration",
            "-of", "default=noprint_wrappers=1:nokey=1"])
        .arg(source)
        .output().map_err(|e| format!("Cannot start tools/ffprobe.exe: {e}"))?;
    String::from_utf8_lossy(&result.stdout).trim().parse::<f64>().ok()
        .filter(|d| result.status.success() && d.is_finite() && *d > 0.0)
        .ok_or_else(|| "Cannot read video duration. Finish recording in OBS and retry.".into())
}

fn clean_title(input: &str) -> String {
    let safe: String = input.chars().take(72).map(|c| {
        if c.is_control() || r#"<>:"/\|?*"#.contains(c) { '_' } else { c }
    }).collect();
    let name = safe.trim_matches([' ', '.']);
    if name.is_empty() { "Highlight".to_string() } else { name.to_string() }
}

fn validate(start: f64, end: f64, duration: f64) -> bool {
    start.is_finite() && end.is_finite() && start >= 0. && start < duration &&
        end - start >= 1.0/60.0 - 0.000001 && end <= duration + 0.05
}

// Reserve a private directory for incomplete data. A hard link publishes the
// finished file atomically on NTFS without replacing another clip or copying it.
struct Staging(PathBuf);
impl Staging {
    fn create(folder: &Path) -> io::Result<Self> {
        for i in 0..1024 {
            let dir = folder.join(format!(".roundcut-{}-{i}", std::process::id()));
            match fs::create_dir(&dir) {
                Ok(()) => return Ok(Self(dir)),
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(e),
            }
        }
        Err(io::Error::other("Cannot reserve a temporary export directory."))
    }

    fn path(&self) -> PathBuf { self.0.join("video.mp4") }

    fn publish(&self, folder: &Path, title: &str, mode: &str) -> io::Result<String> {
        let name = clean_title(title);
        for i in 1..=9999 {
            let suffix = if i == 1 { String::new() } else { format!(" ({i})") };
            let file = folder.join(format!("Roundcut - {name} - {mode}{suffix}.mp4"));
            match fs::hard_link(self.path(), &file) {
                Ok(()) => return Ok(file.display().to_string()),
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(e),
            }
        }
        Err(io::Error::other("Too many clips with this name. Choose a different title."))
    }
}

impl Drop for Staging {
    fn drop(&mut self) {
        let _ = fs::remove_file(self.path());
        let _ = fs::remove_dir(&self.0);
    }
}

fn render(
    tools: &Path, folder: &Path, clip: &ClipRequest, precise: bool,
    mut tick: impl FnMut(f64),
) -> Result<String, String> {
    super::check_directory(folder).map_err(|e| e.to_string())?;
    let metadata = fs::symlink_metadata(&clip.path).map_err(|e| e.to_string())?;
    if !metadata.is_file() || super::redirected(&metadata) {
        return Err("Source recording no longer available.".into());
    }
    let temp = Staging::create(folder).map_err(|e| e.to_string())?;
    let mut cmd = tool(tools, "ffmpeg.exe");
    cmd.args(["-nostdin", "-n", "-nostats", "-progress", "pipe:2", "-threads", "4", "-ss"])
        .arg(format!("{:.6}", clip.start))
        .arg("-i").arg(&clip.path)
        .arg("-t").arg(format!("{:.6}", clip.end - clip.start))
        .args(["-map","0:v:0","-map","0:a:0?","-map_metadata","-1","-map_chapters","-1"]);
    if precise {
        cmd.args(["-c:v","libx264","-preset","veryfast","-crf","17","-threads:v","6",
            "-pix_fmt","yuv420p","-c:a","aac","-ac","2","-b:a","256k"]);
    } else {
        cmd.args(["-c","copy"]);
    }
    let mut child = cmd.args(["-movflags","+faststart","-abort_on","empty_output"])
        .arg(temp.path()).stderr(Stdio::piped()).stdout(Stdio::null())
        .spawn().map_err(|e| format!("Cannot start tools/ffmpeg.exe: {e}"))?;
    let mut error = String::new();
    let pipe = child.stderr.take().expect("piped FFmpeg diagnostics");
    for line in BufReader::new(pipe).lines() {
        let Ok(line) = line else {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Could not read decoder progress.".into());
        };
        if let Some(micros) = line.strip_prefix("out_time_us=") {
            if let Ok(n) = micros.parse::<u64>() {tick(n as f64/1_000_000.)}
        } else if !line.contains('=') && !line.is_empty() && error.is_empty() {
            error = line.chars().take(220).collect();
        }
    }
    if !child.wait().map_err(|e| e.to_string())?.success() {
        return Err(format!("FFmpeg export failed. Check disk space and source media. {error}"));
    }
    temp.publish(folder, &clip.name, if precise {"Precise"} else {"Fast"})
        .map_err(|e| format!("Cannot save MP4: {e}"))
}

fn run(
    tools: &Path, folder: &Path, clips: &[ClipRequest], precise: bool,
    mut progress: impl FnMut(u32),
) -> Result<Vec<String>, String> {
    if !(1..=128).contains(&clips.len()) {
        return Err("Choose 1–128 highlights per export.".into());
    }
    progress(0);
    // Capture one root for both input validation and output, even if the user
    // picks another folder during a long-running export.
    let root = folder.parent().ok_or("Missing recording folder.")?;
    let library = super::scan(root).map_err(|e| e.to_string())?;
    let mut durations = HashMap::new();
    let mut total = 0.0;
    for (index, clip) in clips.iter().enumerate() {
        if !library.iter().any(|v| v.path == clip.path) {
            return Err(format!("Recording for clip {} unavailable. Refresh the library.", index+1));
        }
        if !durations.contains_key(&clip.path) {
            durations.insert(&clip.path, duration(tools, &clip.path)?);
        }
        if !validate(clip.start, clip.end, durations[&clip.path]) {
            return Err(format!("Clip {} is outside the recording or shorter than one frame.", index+1));
        }
        total += clip.end - clip.start;
        if total > 4.0*3600.0 {return Err("Export up to four hours at a time.".into())}
    }
    if let Err(e) = fs::create_dir(folder) {
        if e.kind() != io::ErrorKind::AlreadyExists {return Err(e.to_string())}
    }
    let mut outputs = Vec::new();
    let mut last = 0;
    let mut elapsed = 0.0;
    for clip in clips {
        let seconds = clip.end - clip.start;
        let path = render(tools, folder, clip, precise, |t| {
            let pct = (((elapsed + t.min(seconds)) / total * 100.) as u32).min(99);
            if pct > last { progress(pct); last = pct; }
        }).map_err(|e| format!("{} of {} clips saved. {e}", outputs.len(), clips.len()))?;
        outputs.push(path);
        elapsed += seconds;
    }
    progress(100);
    Ok(outputs)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_clip_ranges_and_sanitizes_titles() {
        assert!(validate(5., 5. + 1./60., 10.));
        for (a,b) in [(f64::NAN, 8.),(0., f64::INFINITY),(-1., 5.),(1., 1.),(9., 12.)] {
            assert!(!validate(a,b,10.));
        }
        assert_eq!(clean_title(" ../Bad:Name "), "_Bad_Name");
        assert_eq!(clean_title(".."), "Highlight");
    }

    #[test]
    fn publishing_duplicate_titles_preserves_existing_files() {
        let parent = Staging::create(&std::env::temp_dir()).unwrap();
        let mut paths = Vec::new();
        for value in ["first", "second"] {
            let temp = Staging::create(&parent.0).unwrap();
            fs::write(temp.path(), value).unwrap();
            paths.push(temp.publish(&parent.0, "CON", "Fast").unwrap());
        }
        assert_ne!(paths[0],paths[1]);
        for (path, value) in paths.iter().zip(["first","second"]) {
            assert_eq!(fs::read_to_string(path).unwrap(), value);
            fs::remove_file(path).unwrap();
        }
    }

    #[test]
    #[ignore]
    fn local_vod() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
        let tools = root.join("Roundcut/tools");
        let source = std::env::var("ROUNDCUT_VOD").unwrap();
        let folder = Path::new(&source).parent().unwrap().join(super::super::EXPORT_DIR);
        let clips = [ClipRequest {
            path: source,
            name: "Sheriff 5K".into(), start:201.0, end:227.2,
        }];
        for precise in [false,true] {
            let mut seen = Vec::new();
            let outputs = run(&tools,&folder,&clips,precise,|n|seen.push(n)).unwrap();
            assert_eq!(seen.first(),Some(&0));
            assert_eq!(seen.last(),Some(&100));
            assert!(seen.windows(2).all(|w|w[0]<w[1]));
            assert_eq!(outputs.len(),1);
            let seconds = duration(&tools,&outputs[0]).unwrap();
            println!("MP4 {:.3}s {}", seconds,outputs[0]);
            assert!((seconds-26.2).abs() < if precise {0.04} else {3.0});
        }
    }
}
