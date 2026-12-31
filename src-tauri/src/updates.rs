//! Read public release metadata on demand. Never launch URLs from the response.
use semver::Version;
use serde::{Deserialize, Serialize};
use std::{env, path::PathBuf, process::Command};

const API: &str = "https://api.github.com/repos/S2UEN/Roundcut/releases?per_page=30";
const RELEASES: &str = "https://github.com/S2UEN/Roundcut/releases";

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
}

#[derive(Serialize)]
pub(crate) struct Update {
    current: String,
    latest: String,
    available: bool,
    prerelease: bool,
}

fn inspect(bytes: &[u8], installed: &str) -> Result<Update, String> {
    let current = Version::parse(installed).map_err(|_| "Cannot read the installed version.")?;
    let releases: Vec<Release> = serde_json::from_slice(bytes)
        .map_err(|_| "GitHub returned an unexpected release list. Try again later.")?;
    let (latest, preview) = releases
        .into_iter()
        .filter(|r| !r.draft)
        .filter_map(|r| {
            let tag = r.tag_name.strip_prefix('v').unwrap_or(&r.tag_name);
            let version = Version::parse(tag).ok()?;
            if current.pre.is_empty() && (r.prerelease || !version.pre.is_empty()) {
                return None;
            }
            Some((version, r.prerelease))
        })
        .max_by(|a, b| a.0.cmp_precedence(&b.0))
        .ok_or("No published Roundcut versions were found.")?;
    Ok(Update {
        current: current.to_string(),
        latest: latest.to_string(),
        available: latest.cmp_precedence(&current).is_gt(),
        prerelease: preview || !latest.pre.is_empty(),
    })
}

fn windows() -> Result<PathBuf, String> {
    env::var_os("SystemRoot")
        .map(PathBuf::from)
        .ok_or_else(|| "Windows folder unavailable.".into())
}

fn fetch() -> Result<Update, String> {
    let mut curl = Command::new(windows()?.join("System32").join("curl.exe"));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        curl.creation_flags(0x08000000);
    }
    let response = curl
        .args([
            // Ignore user curl configuration. No redirects or authentication.
            "-q",
            "--silent",
            "--fail",
            "--proto",
            "=https",
            "--connect-timeout",
            "5",
            "--max-time",
            "12",
            "--max-filesize",
            "4194304",
            "--user-agent",
            "Roundcut",
            "--header",
            "Accept: application/vnd.github+json",
            API,
        ])
        .output()
        .map_err(|_| "Windows curl is unavailable. Open Releases to check manually.")?;
    if !response.status.success() {
        return Err("Couldn’t check GitHub. Check your connection or try again later.".into());
    }
    inspect(&response.stdout, env!("CARGO_PKG_VERSION"))
}

#[tauri::command]
pub(crate) async fn check_updates() -> Result<Update, String> {
    tauri::async_runtime::spawn_blocking(fetch)
        .await
        .map_err(|_| "Update check interrupted.")?
}

#[tauri::command]
pub(crate) fn open_releases() -> Result<(), String> {
    Command::new(windows()?.join("explorer.exe"))
        .arg(RELEASES)
        .spawn()
        .map(|_| ())
        .map_err(|_| format!("Open {RELEASES} in your browser."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_preview_numbers_and_ignores_drafts_and_invalid_tags() {
        let data = br#"[
            {"tag_name":"v9.0.0","draft":true,"prerelease":false},
            {"tag_name":"v0.5.0-alpha.10","draft":false,"prerelease":true,"html_url":"ignored"},
            {"tag_name":"v0.5.0-alpha.9","draft":false,"prerelease":true},
            {"tag_name":"nightly","draft":false,"prerelease":true}
        ]"#;
        let result = inspect(data, "0.5.0-alpha.9").unwrap();
        assert_eq!(result.latest, "0.5.0-alpha.10");
        assert!(result.available && result.prerelease);
        assert!(inspect(data, "0.5.0").is_err());
        assert!(!inspect(data, "0.5.0-alpha.10").unwrap().available);
    }

    #[test]
    fn stable_beats_preview_without_upgrading_on_build_metadata() {
        let data = br#"[
            {"tag_name":"0.5.0+windows","draft":false,"prerelease":false},
            {"tag_name":"v0.5.0-beta.5","draft":false,"prerelease":true}
        ]"#;
        let result = inspect(data, "0.5.0-beta.5").unwrap();
        assert!(result.available && !result.prerelease);
        assert!(!inspect(data, "0.5.0").unwrap().available);
    }

    #[test]
    fn stable_ignores_future_previews_and_accepts_patches() {
        let data = br#"[
            {"tag_name":"v0.6.0-alpha.1","draft":false,"prerelease":false},
            {"tag_name":"v0.6.0","draft":false,"prerelease":true},
            {"tag_name":"v0.5.1","draft":false,"prerelease":false}
        ]"#;
        let result = inspect(data, "0.5.0").unwrap();
        assert_eq!(result.latest, "0.5.1");
        assert!(result.available && !result.prerelease);
    }

    #[test]
    fn errors_are_not_reported_as_up_to_date() {
        for data in ["[]", "offline", r#"{"message":"rate limited"}"#] {
            assert!(inspect(data.as_bytes(), "0.5.0").is_err());
        }
    }

    #[test]
    #[ignore = "contacts public GitHub releases when manually requested"]
    fn live_releases() {
        let result = fetch().unwrap();
        println!("Installed {} / GitHub {}", result.current, result.latest);
    }
}
