use crate::detect::Detector;
use std::{
    io::Read,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}},
};
use tauri::ipc::Channel;

#[derive(serde::Serialize)]
pub(crate) struct Event {
    time: f64,
    kind: &'static str,
}

// Serialize jobs even when a review is closed while decoding.
struct Job {
    id: String,
    cancelled: Arc<AtomicBool>,
}
static ACTIVE: Mutex<Option<Job>> = Mutex::new(None);

struct Lease;
impl Drop for Lease {
    fn drop(&mut self) {
        ACTIVE.lock().unwrap().take();
    }
}

#[tauri::command]
pub(crate) fn cancel_analysis(job_id: String) {
    if let Some(job) = ACTIVE.lock().unwrap().as_ref() {
        if job.id == job_id {
            job.cancelled.store(true, Ordering::Relaxed);
        }
    }
}

#[tauri::command]
pub(crate) async fn analyze_vod(
    path: String, job_id: String, on_progress: Channel<u8>
) -> Result<Vec<Event>, String> {
    let cancelled = Arc::new(AtomicBool::new(false));
    let lease = {
        let mut slot = ACTIVE.lock().unwrap();
        if slot.is_some() {
            return Err("Another recording is being analyzed. Try again in a moment.".into());
        }
        *slot = Some(Job {id:job_id, cancelled:cancelled.clone()});
        Lease
    };
    tauri::async_runtime::spawn_blocking(move || {
        let _lease = lease;
        let list = crate::scan(Path::new(crate::LIBRARY)).map_err(|e| e.to_string())?;
        let vod = list.into_iter().find(|v| v.path == path)
            .ok_or("Recording unavailable. Refresh the library.")?;
        let tools = std::env::current_exe().map_err(|e| e.to_string())?.with_file_name("tools");
        analyze(&tools, &PathBuf::from(vod.path), |n| {
            !cancelled.load(Ordering::Relaxed) && on_progress.send(n).is_ok()
        }, &cancelled)
    }).await.map_err(|e| e.to_string())?
}

fn tool(dir: &Path, name: &str) -> Command {
    let mut cmd = Command::new(dir.join(name));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.stdin(Stdio::null()).args(["-v","error","-protocol_whitelist","file","-f","mov"]);
    cmd
}

fn duration(dir: &Path, source: &Path) -> Result<f64,String> {
    let out = tool(dir,"ffprobe.exe")
        .args(["-select_streams","v:0","-show_entries","stream=width,height,duration",
               "-of","default=noprint_wrappers=1"]).arg(source)
        .output().map_err(|e| format!("Cannot start tools/ffprobe.exe: {e}"))?;
    let fields = String::from_utf8_lossy(&out.stdout);
    if !out.status.success() {
        return Err("Cannot read MP4. Finish recording in OBS first.".into());
    }
    if !fields.lines().any(|s| s=="width=1920") || !fields.lines().any(|s| s=="height=1080") {
        return Err("Detection currently supports 1920 × 1080 recordings only.".into());
    }
    fields.lines().find_map(|line| line.strip_prefix("duration=")?.parse::<f64>().ok())
        .filter(|n| n.is_finite() && *n>0.0).ok_or_else(||"Missing video duration.".into())
}

struct Decoder(Child);
impl Drop for Decoder {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn analyze(dir:&Path, source:&Path, mut progress:impl FnMut(u8)->bool,
           cancelled:&AtomicBool) -> Result<Vec<Event>,String> {
    let before = std::fs::metadata(source).map_err(|e| e.to_string())?;
    let seconds = duration(dir,source)?;
    if !progress(0) {return Err("Analysis cancelled".into())}
    let mut decoder = Decoder(tool(dir,"ffmpeg.exe")
        .args(["-nostdin","-threads","6","-i"]).arg(source)
        .args(["-map","0:v:0","-an","-sn","-dn","-vf",
            "fps=5:round=up,crop=540:220:1380:86","-pix_fmt","rgb24","-f","rawvideo","pipe:1"])
        .stdout(Stdio::piped()).stderr(Stdio::null()).spawn()
        .map_err(|e|format!("Cannot start tools/ffmpeg.exe: {e}"))?);
    let mut pipe = decoder.0.stdout.take().ok_or("No decoder output")?;
    let mut rgb = vec![0;540*220*3];
    let mut detector = Detector::new();
    let mut frames = 0u64;
    let mut previous = 0;
    loop {
        if cancelled.load(Ordering::Relaxed) {return Err("Analysis cancelled".into())}
        let n = pipe.read(&mut rgb).map_err(|e| e.to_string())?;
        if n == 0 {break}
        pipe.read_exact(&mut rgb[n..]).map_err(|_|"Incomplete frame from decoder.")?;
        let t = frames as f64 / 5.;
        detector.push(t,&rgb);
        frames += 1;
        let pc = ((t/seconds*100.) as u8).min(99);
        if pc>previous {
            if !progress(pc) {return Err("Analysis cancelled".into())}
            previous=pc;
        }
    }
    if !decoder.0.wait().map_err(|e|e.to_string())?.success() ||
       frames==0 || (frames as f64 / 5. - seconds).abs()>1. {
        return Err("Incomplete decode. Check the recording and retry.".into());
    }
    let after = std::fs::metadata(source).map_err(|e|e.to_string())?;
    if before.len()!=after.len() || before.modified().ok()!=after.modified().ok() {
        return Err("Recording changed during analysis. Refresh and retry.".into());
    }
    if !progress(100) {return Err("Analysis cancelled".into())}
    Ok(detector.finish().into_iter().map(|(time,kill)| Event {
        time, kind:if kill {"Kill"}else{"Death"}
    }).collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    // Explicitly opt in to reading a local recording. No footage is embedded.
    #[test]
    #[ignore]
    fn local_vod() {
        let tools=PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../Roundcut/tools");
        let source=PathBuf::from(std::env::var("ROUNDCUT_VOD").unwrap());
        let stop=AtomicBool::new(false);
        let mut last=0;
        let events=analyze(&tools,&source,|n|{
            assert!(n>=last);
            last=n;
            if n%10==0 {eprintln!("{n}%");}
            true
        },&stop).unwrap();
        assert_eq!(last,100);
        let rows:Vec<_>=events.iter().map(|e|format!(r#"{{"time":{},"kind":"{}"}}"#,e.time,e.kind)).collect();
        println!("PREDICTIONS=[{}]",rows.join(","));
    }

    #[test]
    #[ignore]
    fn cancel_local() {
        let tools=PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../Roundcut/tools");
        let source=PathBuf::from(std::env::var("ROUNDCUT_VOD").unwrap());
        let stop=AtomicBool::new(false);
        let result=analyze(&tools,&source,|n|{
            if n==1 {stop.store(true,Ordering::Relaxed)}
            true
        },&stop);
        assert_eq!(result.err().as_deref(),Some("Analysis cancelled"));
    }
}
