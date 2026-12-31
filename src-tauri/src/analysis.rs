use crate::{detect::Detector, rounds::{RoundDetector,Round},match_hud::Hud};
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
    #[serde(skip_serializing_if = "Option::is_none")]
    weapon: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    headshot: Option<bool>,
}

#[derive(serde::Serialize)]
pub(crate) struct Report {
    duration:f64,
    events:Vec<Event>,
    rounds:Vec<Round>,
    mode:&'static str,
    solo:Vec<f64>,
    opponents:Vec<Option<u8>>,
    start:Option<f64>,
    end:Option<f64>,
}

struct Scan {
    feed:Detector,
    rounds:RoundDetector,
    hud:Hud,
}

impl Scan {
    fn finish(self,duration:f64)->Report {
        let mut rounds=self.rounds.finish();
        let mode=self.hud.mode(rounds.len());
        if mode=="Team Deathmatch"{rounds.clear()}
        let (start,end)=if mode=="Team Deathmatch"{self.hud.tdm_bounds()}else{
            (rounds.first().map(|r|r.start),rounds.last().map(|r|r.end))
        };
        let events=self.feed.finish_detailed().into_iter().map(|(time,kill,weapon,headshot)| Event {
            time,weapon,headshot,kind:if kill {"Kill"}else{"Death"}
        }).collect();
        Report{duration,events,rounds,mode,solo:self.hud.solo,opponents:self.hud.opponents,start,end}
    }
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
    path: String, job_id: String, expected_modified:u64, expected_size:u64, gpu:Option<bool>, on_progress: Channel<u8>
) -> Result<Report, String> {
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
        let list = crate::scan(&crate::library::root()?).map_err(|e| e.to_string())?;
        let vod = list.into_iter().find(|v| v.path == path)
            .ok_or("Recording unavailable. Refresh the library.")?;
        if (vod.modified,vod.size) != (expected_modified,expected_size) {
            return Err("Queued recording changed. Refresh the library and retry.".into());
        }
        let tools = crate::tools::directory()?;
        analyze(&tools, &PathBuf::from(vod.path), gpu.unwrap_or(true), |n| {
            !cancelled.load(Ordering::Relaxed) && on_progress.send(n).is_ok()
        }, &cancelled)
    }).await.map_err(|e| e.to_string())?
}

fn tool(dir: &Path, name: &str) -> Command {
    let mut cmd = Command::new(dir.join(name));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS. Analysis runs
        // in the background and should yield CPU time to playback or games.
        cmd.creation_flags(0x08000000 | 0x00004000);
    }
    cmd.stdin(Stdio::null()).args(["-v","error","-protocol_whitelist","file","-f","mov"]);
    cmd
}

fn supports_d3d11(fields:&str) -> bool {
    // Keep unusual profiles, high bit depths and other codecs on the
    // normal software decoder. D3D11 video surfaces must download as NV12.
    fields.lines().any(|s| s=="codec_name=h264") &&
    fields.lines().any(|s| s=="pix_fmt=yuv420p")
}

fn probe(dir: &Path, source: &Path) -> Result<(f64,bool),String> {
    let out = tool(dir,"ffprobe.exe")
        .args(["-select_streams","v:0","-show_entries","stream=width,height,duration,codec_name,pix_fmt",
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
        .map(|seconds|(seconds, supports_d3d11(&fields)))
}

struct Decoder(Child);
impl Drop for Decoder {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

const CANCELLED:&str="Analysis cancelled";

fn analyze(dir:&Path, source:&Path, gpu:bool, mut progress:impl FnMut(u8)->bool,
           cancelled:&AtomicBool) -> Result<Report,String> {
    let before = std::fs::metadata(source).map_err(|e| e.to_string())?;
    let (seconds,can_accelerate) = probe(dir,source)?;
    if cancelled.load(Ordering::Relaxed) || !progress(0) {return Err(CANCELLED.into())}
    let mut previous=0;
    let scan=with_fallback(gpu && can_accelerate, cancelled, |hardware|{
        let after = std::fs::metadata(source).map_err(|e|e.to_string())?;
        if before.len()!=after.len() || before.modified().ok()!=after.modified().ok() {
            return Err("Recording changed during analysis. Refresh and retry.".into());
        }
        decode(dir,source,seconds,hardware,|pc|{
            // A fallback always restarts from the beginning, never merges
            // partially detected events or moves the progress bar backwards.
            if pc<=previous {return true}
            previous=pc;
            progress(pc)
        },cancelled)
    })?;
    let after = std::fs::metadata(source).map_err(|e|e.to_string())?;
    if before.len()!=after.len() || before.modified().ok()!=after.modified().ok() {
        return Err("Recording changed during analysis. Refresh and retry.".into());
    }
    if cancelled.load(Ordering::Relaxed) || !progress(100) {return Err(CANCELLED.into())}
    Ok(scan.finish(seconds))
}

fn with_fallback<T>(hardware:bool, cancelled:&AtomicBool,
                    mut run:impl FnMut(bool)->Result<T,String>)->Result<T,String>{
    if hardware {
        match run(true) {
            Ok(result)=>return Ok(result),
            Err(e) if e==CANCELLED=>return Err(e),
            // No usable device, unsupported filter, or failed decode. The
            // first decoder and all of its buffers have already been dropped.
            Err(_)=>{},
        }
    }
    if cancelled.load(Ordering::Relaxed) {return Err(CANCELLED.into())}
    run(false)
}

fn decode(dir:&Path,source:&Path,seconds:f64,hardware:bool,
          mut progress:impl FnMut(u8)->bool,cancelled:&AtomicBool)->Result<Scan,String>{
    #[cfg(test)]
    eprintln!("Decoding with {}",if hardware {"D3D11VA"} else {"CPU"});
    let mut cmd=tool(dir,"ffmpeg.exe");
    cmd.arg("-nostdin");
    let mut filter=String::from("fps=5:round=up,");
    if hardware {
        cmd.args(["-hwaccel","d3d11va","-hwaccel_output_format","d3d11"]);
        // Select 5 frames/sec on the GPU before reading back any pixels.
        // Restore planar YUV before cropping to preserve feed colors.
        filter.push_str("hwdownload,format=nv12,format=yuv420p,");
    } else {
        cmd.args(["-threads","6"]);
    }
    filter.push_str(concat!("split=3[a][b][c];",
             "[a]crop=540:220:1380:86,pad=560:220:0:0[f];",
             "[b]crop=400:94:760:0,pad=560:94:0:0[h];",
             "[c]crop=1120:50:400:26,scale=560:24,format=rgb24[p];",
             "[f][h][p]vstack=inputs=3,format=rgb24"));
    let mut decoder = Decoder(cmd.arg("-i").arg(source)
        .args(["-map","0:v:0","-an","-sn","-dn","-vf",&filter,"-pix_fmt","rgb24","-f","rawvideo","pipe:1"])
        .stdout(Stdio::piped()).stderr(Stdio::null()).spawn()
        .map_err(|e|format!("Cannot start tools/ffmpeg.exe: {e}"))?);
    let mut pipe = decoder.0.stdout.take().ok_or("No decoder output")?;
    // Stack the three small crops into one decoder pipe, without saving frames.
    let mut rgb = vec![0;560*338*3];
    let mut feed=vec![0;540*220*3];
    let mut score=vec![0;400*94*3];
    let mut scan=Scan{feed:Detector::new(),rounds:RoundDetector::new(),hud:Hud::default()};
    let mut frames = 0u64;
    loop {
        if cancelled.load(Ordering::Relaxed) {return Err("Analysis cancelled".into())}
        let n = pipe.read(&mut rgb).map_err(|e| e.to_string())?;
        if n == 0 {break}
        pipe.read_exact(&mut rgb[n..]).map_err(|_|"Incomplete frame from decoder.")?;
        let t = frames as f64 / 5.;
        let (top,rest)=rgb.split_at(560*220*3);
        let (middle,party)=rest.split_at(560*94*3);
        for (src,dst) in top.chunks_exact(560*3).zip(feed.chunks_exact_mut(540*3)){
            dst.copy_from_slice(&src[..540*3]);
        }
        for (src,dst) in middle.chunks_exact(560*3).zip(score.chunks_exact_mut(400*3)){
            dst.copy_from_slice(&src[..400*3]);
        }
        scan.feed.push(t,&feed);
        scan.rounds.push(t,&score);
        scan.hud.push(t,&score,party);
        frames += 1;
        let pc = ((t/seconds*100.) as u8).min(99);
        if !progress(pc) {return Err(CANCELLED.into())}
    }
    if !decoder.0.wait().map_err(|e|e.to_string())?.success() ||
       frames==0 || (frames as f64 / 5. - seconds).abs()>1. {
        return Err("Incomplete decode. Check the recording and retry.".into());
    }
    Ok(scan)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_accelerate_8bit_h264() {
        assert!(supports_d3d11("codec_name=h264\r\npix_fmt=yuv420p\r\n"));
        assert!(!supports_d3d11("codec_name=hevc\npix_fmt=yuv420p"));
        assert!(!supports_d3d11("codec_name=h264\npix_fmt=yuv420p10le"));
        assert!(!supports_d3d11("codec_name=h264"));
    }

    #[test]
    fn failed_acceleration_retries_once_without_hardware() {
        let stop=AtomicBool::new(false);
        let mut attempts=Vec::new();
        let result=with_fallback(true,&stop,|gpu|{
            attempts.push(gpu);
            if gpu {Err("No compatible GPU".into())} else {Ok(42)}
        });
        assert_eq!(result,Ok(42));
        assert_eq!(attempts,[true,false]);
        assert_eq!(with_fallback(false,&stop,|gpu|Ok(gpu)),Ok(false));
        assert_eq!(with_fallback(true,&stop,|gpu|Ok(gpu)),Ok(true));
    }

    #[test]
    fn cancellation_does_not_restart_decoder() {
        let stop=AtomicBool::new(false);
        let closed=with_fallback(true,&stop,|gpu| {
            assert!(gpu);
            Err::<(),_>(CANCELLED.into())
        });
        assert_eq!(closed.unwrap_err(),CANCELLED);
        let cancelled=with_fallback(true,&stop,|gpu| {
            assert!(gpu);
            stop.store(true,Ordering::Relaxed);
            Err::<(),_>("Interrupted stream".into())
        });
        assert_eq!(cancelled.unwrap_err(),CANCELLED);
    }
    // Explicitly opt in to reading a local recording. No footage is embedded.
    #[test]
    #[ignore]
    fn local_vod() {
        let tools=PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../Roundcut/tools");
        let source=PathBuf::from(std::env::var("ROUNDCUT_VOD").unwrap());
        let stop=AtomicBool::new(false);
        let mut last=0;
        let report=analyze(&tools,&source,std::env::var_os("ROUNDCUT_CPU_ONLY").is_none(),|n|{
            assert!(n>=last);
            last=n;
            if n%10==0 {eprintln!("{n}%");}
            true
        },&stop).unwrap();
        assert_eq!(last,100);
        println!("REPORT={}",serde_json::to_string(&report).unwrap());
        let rows:Vec<_>=report.events.iter().map(|e|format!(r#"{{"time":{},"kind":"{}"}}"#,e.time,e.kind)).collect();
        println!("PREDICTIONS=[{}]",rows.join(","));
    }

    #[test]
    #[ignore]
    fn cancel_local() {
        let tools=PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../Roundcut/tools");
        let source=PathBuf::from(std::env::var("ROUNDCUT_VOD").unwrap());
        let stop=AtomicBool::new(false);
        let result=analyze(&tools,&source,true,|n|{
            if n==1 {stop.store(true,Ordering::Relaxed)}
            true
        },&stop);
        assert_eq!(result.err().as_deref(),Some("Analysis cancelled"));
    }
}
