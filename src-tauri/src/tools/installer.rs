//! Download only the pinned x64 Essentials release. No URL, filename, command
//! arguments or installation paths are supplied by the renderer.
use sha2::{Digest, Sha256};
use std::{
    env, fs,
    io::{self, Read},
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

const URL: &str =
    "https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip";
const SIZE: u64 = 119467219;
const DIGEST: &str = "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd";
const RELEASE: &str = "ffmpeg-9.1-essentials_build";

struct Stage(PathBuf);

impl Stage {
    fn create(parent: &Path) -> Result<Self, String> {
        fs::create_dir_all(parent).map_err(|e| format!("Cannot create FFmpeg folder. {e}"))?;
        crate::check_directory(parent).map_err(|e| e.to_string())?;
        for n in 0..100 {
            let dir = parent.join(format!(".setup-{}-{n}", std::process::id()));
            match fs::create_dir(&dir) {
                Ok(()) => return Ok(Self(dir)),
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(format!("Cannot stage FFmpeg. {e}")),
            }
        }
        Err("Cannot allocate a temporary FFmpeg folder.".into())
    }
}

impl Drop for Stage {
    fn drop(&mut self) {
        // Only remove the private staging folder we successfully created.
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn system_tool(name: &str) -> Result<Command, String> {
    let root = env::var_os("SystemRoot").ok_or("Windows folder unavailable.")?;
    let mut cmd = Command::new(PathBuf::from(root).join("System32").join(name));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    Ok(cmd)
}

fn verify(path: &Path, size: u64, expected: &str) -> Result<(), String> {
    let mut input = fs::File::open(path).map_err(|e| e.to_string())?;
    if input.metadata().map_err(|e| e.to_string())?.len() != size {
        return Err("FFmpeg download is incomplete. Please retry.".into());
    }
    let mut sha = Sha256::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = input.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        sha.update(&buf[..n]);
    }
    let digest: String = sha.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if digest != expected {
        return Err("FFmpeg checksum mismatch. The download was discarded.".into());
    }
    Ok(())
}

pub(super) fn install(parent: &Path, progress: impl Fn(&str)) -> Result<PathBuf, String> {
    let stage = Stage::create(parent)?;
    let zip = stage.0.join("essentials.zip");
    progress("Downloading FFmpeg 9.1 Essentials (119 MB)…");
    // -q must be first so per-user curl configuration cannot change this request.
    let downloaded = system_tool("curl.exe")?
        .args([
            "-q",
            "--fail",
            "--silent",
            "--location",
            "--proto",
            "=https",
            "--proto-redir",
            "=https",
            "--connect-timeout",
            "20",
            "--max-time",
            "600",
            "--max-filesize",
            &SIZE.to_string(),
            "--output",
        ])
        .arg(&zip)
        .arg(URL)
        .status()
        .map_err(|e| format!("Cannot start Windows curl. {e}"))?;
    if !downloaded.success() {
        return Err(format!("FFmpeg download failed ({downloaded}). Check your connection and retry or choose an extracted build."));
    }
    progress("Verifying FFmpeg package…");
    verify(&zip, SIZE, DIGEST)?;
    progress("Installing FFmpeg and FFprobe…");
    let extracted = system_tool("tar.exe")?
        .arg("-xf")
        .arg(&zip)
        .arg("-C")
        .arg(&stage.0)
        .args(
            ["bin/ffmpeg.exe", "bin/ffprobe.exe", "LICENSE", "README.txt"]
                .map(|s| format!("{RELEASE}/{s}")),
        )
        .status()
        .map_err(|e| format!("Cannot start Windows tar. {e}"))?;
    let package = stage.0.join(RELEASE);
    if !extracted.success() || !super::valid(&package.join("bin")) {
        return Err("Could not extract both FFmpeg tools. Check disk space or browse to an existing installation.".into());
    }
    // Publish both tools together. Never replace files from an earlier install.
    for n in 0..100 {
        let dest = parent.join(format!("9.1-{n}"));
        if dest.exists() {
            continue;
        }
        fs::rename(&package, &dest)
            .map_err(|e| format!("Could not finish FFmpeg installation. {e}"))?;
        return Ok(dest.join("bin"));
    }
    Err("No free FFmpeg installation folder.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn invalid_downloads_fail_and_staging_is_removed() {
        let root = env::temp_dir();
        let stage = Stage::create(&root).unwrap();
        let path = stage.0.join("test.zip");
        fs::write(&path, b"abc").unwrap();
        assert!(verify(&path, 4, DIGEST).is_err());
        assert!(verify(&path, 3, DIGEST).is_err());
        verify(
            &path,
            3,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
        )
        .unwrap();
        drop(stage);
        assert!(!path.exists());
    }

    #[test]
    #[ignore = "downloads the pinned 119 MB Windows build into an isolated test folder"]
    fn live_download() {
        let root = env::current_exe().unwrap().parent().unwrap().to_owned();
        let test = Stage::create(&root).unwrap();
        let bin = install(&test.0, |s| println!("{s}")).unwrap();
        for name in ["ffmpeg.exe", "ffprobe.exe"] {
            let result = Command::new(bin.join(name))
                .arg("-version")
                .output()
                .unwrap();
            assert!(result.status.success());
            let output = String::from_utf8_lossy(&result.stdout);
            println!("{}", output.lines().next().unwrap());
            assert!(output.contains("9.1"));
        }
        assert!(bin.parent().unwrap().join("LICENSE").is_file());
        assert_eq!(fs::read_dir(&test.0).unwrap().count(), 1);
    }
}
