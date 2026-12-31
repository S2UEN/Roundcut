# Roundcut • v0.5.0 for Windows

Review VALORANT recordings locally, jump to kills and deaths, and export highlights to MP4 or DaVinci Resolve.

[Download Windows x64 setup](https://github.com/S2UEN/Roundcut/releases/download/v0.5.0/Roundcut-v0.5.0-windows-x64-setup.exe) · [Portable ZIP and checksums](https://github.com/S2UEN/Roundcut/releases/tag/v0.5.0)

![Recording library](library.png)

Run the Windows x64 setup executable for a per-user installation with a Start menu shortcut and optional desktop shortcut. Close Roundcut before installing an upgrade. For a portable copy, extract the entire ZIP and launch Roundcut.exe with WebView2Loader.dll beside it. The app uses the installed WebView2 runtime. It runs on demand, with no startup service, Riot account, or game connection.

## Reviewing recordings

Right-click a recording to open, analyze or rename it. Renaming changes the searchable name in Roundcut and leaves the MP4 filename alone. Analyzed cards show the match mode, kills, deaths and suggested picks when available. Roundcut remembers the library layout, sort order and playback volume.

Use the mode selector in **Rounds** to correct a match label or choose **Unrated** manually. Return to the automatic option to use the detector again. Select **Analyze again** to apply the new weapon, Phoenix return and round detection to older scans. Review uncertain labels before exporting.

## First run

1. Open **Setup** in the sidebar and click **Choose folder**. Select the local folder where OBS saves your MP4 recordings. Roundcut remembers the selection. Existing users with M:\VOD can continue using it without moving any recordings.
2. Check **FFmpeg**. If Roundcut already has both tools in its tools directory, no setup is required. Otherwise review detected installations and confirm a trusted one with **Use this folder**. You can also use **Browse for FFmpeg** to choose the folder containing ffmpeg.exe and ffprobe.exe, or its parent if the tools are under bin.
3. If no tools are found, click **Download and install FFmpeg**. Roundcut downloads the [Gyan Windows x64 Essentials 9.1 ZIP](https://github.com/GyanD/codexffmpeg/releases/tag/9.1) (119 MB), checks its pinned SHA-256, then installs ffmpeg.exe, ffprobe.exe and the accompanying license and readme under `%LOCALAPPDATA%\local.roundcut.desktop\ffmpeg`. No administrator privileges or PATH changes are needed. This uses the Windows curl.exe and tar.exe utilities. If unavailable, select **Manual download**, extract the Essentials ZIP and browse to its bin folder. **Reset tools** clears your manual selection and uses included or previously installed tools if available.
4. Select **Done**. Playback, manual markers, saved highlights and CSV or Resolve XML export work without FFmpeg. Automatic detection and MP4 export require both tools.

Switching libraries leaves recordings and highlights in place. Highlights from another folder appear offline until you select their original folder again. The app lists direct MP4 files only. Use ordinary local folders, avoiding network shares, symlinks and junctions. Outputs are saved in a **Roundcut Exports** subfolder of your selected library.

## Analyze recordings in the background

- **Analyze** on a recording card adds it to the queue. **Analyze new** queues unscanned recordings in the current view, respecting search, Favorites and sorting. Select **Analyzed** on a card to scan it again. A scan started in the player continues when you return to the library.
- The queue runs one recording at a time. Open **Waiting list** to remove an item. **Cancel** stops the active job and **Cancel all** also clears waiting jobs. Completed scans are saved locally. After an interruption, choose whether to resume the remaining queue or discard it. The interrupted recording starts over. Switching folders cancels pending work from the previous folder.
- Roundcut checks your selected folder about every 12 seconds while open. New and changing MP4s appear after two matching checks. Automatic discovery does not start scans. Close the recording in OBS before analysis. If a file changes while queued, refresh and retry. **Refresh** lists files immediately.
- **Setup → Use hardware decoding when available** enables D3D11 video decoding for supported 8-bit H.264 recordings. If hardware decoding fails, Roundcut retries with the CPU. Disable this option to force CPU decoding on the next scan. Scan times depend on the driver, GPU load and recording. Analysis runs at below-normal priority.
- **Setup → Check for updates** contacts GitHub only when clicked. Stable installations check for stable versions. **Releases** opens the official download page. Roundcut does not download or apply program updates automatically.

## Review a match

Open a finished 1080p recording and select **Analyze**. Choose **Analyze again** for recordings scanned with an earlier version. Keep the first buy phase and the result screen in the recording. Roundcut estimates the mode from the results banner. When it cannot recognize the banner, it can still label a match with detected rounds **Standard**, recognize the Team Deathmatch HUD, or show **Unknown**.

For Swiftplay and Competitive, open **Rounds** to see the running score, round outcomes and your kills and deaths. Select a round in the list or hover over the player and click a round number. Playback starts when the barriers drop. The selected range includes three seconds after the point when available. Trim it or select **Save clip**. The **Markers** tab includes estimated match and round boundaries. Editing a boundary marker leaves the detected round breakdown intact.

**Ace?** flags five or more kills in one round. **Clutch?** flags a won round where the HUD suggests you were the last teammate alive against at least one opponent. This includes post-plant wins after you die. Review these suggestions before publishing. Revives, spectating, missed deaths and obscured portraits can affect them.

## Find the best moments

1. Run **Analyze** or **Analyze again** on a finished recording. Open **Best** to see ranked, editable clip suggestions. Older scans still work, but weapon, headshot and opponent estimates require a new scan.
2. Select a suggestion to jump to its start. The score breakdown appears below it. Use **Loop** to preview the cut. The bookmark saves the suggested range immediately. To adjust it first, drag the handles and use **Save clip**. Use **MP4** for a direct export.
3. For a full round, open **Rounds**. For one range spanning all the kills in a round, use **Multi-kills**.

The score ranks moments within the recording. A kill earns 18 points, then 15 for each additional kill through five. Rapid follow-ups add up to 16 points. Headshots add five each up to 15. Other bonuses include a starred marker, a fight from a longer multi-kill round, an ace or a clutch. A clutch earns 35 points plus five per estimated opponent. Scores stop at 100. The score is a sorting aid and does not measure detection confidence.

**Rapid** uses the maximum gap between kills from **Clip settings**, six seconds by default. Deaths and boundaries break streaks. In round modes, overlapping clip windows stay together. A longer pause between fights creates separately editable parts when it also exceeds the streak gap. In Team Deathmatch, the streak gap controls splitting. The suggested clutch finish includes up to three seconds after the point, even for a post-plant win after death. Suggestions leave the source video unchanged.

## Check detection details

- A dot on a kill marker indicates a headshot. Hover for details or select **Markers → Headshots**. **HS** means headshot.
- The detector recognizes eleven kill-feed icons, including Vandal, Phantom, Guardian, Operator, Sheriff, Bandit, Headhunter, Tour de Force, Ghost, Frenzy and Bulldog. Unclear readings can stay unknown. Other weapons can be marked manually. Choose a kill in **Markers** to correct its weapon or headshot status. A correction makes it a manual marker and updates the suggested clips. Previously saved highlights keep their original details.
- **1v2 Clutch?** means the HUD indicated two opponents when the player became the last teammate alive. Opponent estimates range from one to five. An uncertain count is omitted. These suggestions and the weapon labels were calibrated on a small sample of 1080p recordings.
- CSV includes Weapon and Headshot columns when details are available. Empty values mean unknown.

## Multi-kills and player controls

Open **Multi-kills** after analysis or choose a numbered badge in the Multi-kills lane. For detected rounds, two or more kills in the same round form a group regardless of their spacing. For Team Deathmatch and footage without recognized rounds, consecutive kills group within six seconds of each other. Change this gap in **Clip settings** without rescanning. Deaths and marked boundaries reset these timed groups. Both methods include automatic and manual markers.

Select a group for a suggested range from eight seconds before the first kill to four seconds after the last, using your clip settings. The bookmark button saves the suggested range immediately. Use **Save clip** for adjusted cuts. **MP4** exports the selected range directly as a precise H.264 clip to the HDD without requiring a saved highlight.

Use F for fullscreen, T for theater mode, M for mute and Escape to leave a viewing mode. Adjust playback volume with the slider. Remap keys in **Shortcuts**. Frame steps use the 60 fps recording profile.

## Review

1. With no footage, use the four-minute practice timeline. Practice events are fictional and reset on exit. The CSV export is available for testing. XML requires a real recording.
2. Finish a full recording in OBS. Use H.264 MP4, 1920 × 1080, 60 fps with one 48 kHz stereo mix. Open Roundcut, wait for automatic discovery or click Refresh. Open a file from the grid or list. Search by filename, sort by size or date, or use Favorites for recordings with starred markers. Playback resumes near the last position. Only MP4 files directly inside the selected recording folder are listed.
3. Space toggles playback. Left and right skip five seconds. K marks a kill, D a death, C a clutch and A an ace. Use More for round and match boundaries. Click a kill or death in the timeline or list to seek three seconds before it. Shift-click to jump to the exact timestamp. Other markers use their exact times. The trash button removes the selected marker.
4. Star the moments to keep. Each star selects eight seconds before and four after, trimmed to the recording and combined with overlapping selections. Gold outlines identify stars. These quick exports use fixed timing independent of Highlights.
5. CSV saves the full marker list. Resolve XML writes a Final Cut Pro XML 1.9 timeline (.fcpxml) for the stars, with a reference to the original file. Both exports go into the Roundcut Exports subfolder. Keep the original media in place.
6. Import the .fcpxml in Resolve with File → Import → Timeline. Each edit links one picture with one stereo pair (channels 1 and 2). Check for one stereo A1 track, matching cuts and synchronized audio. This assumes zero-based 60 fps footage. A test import in DaVinci Resolve 21.2.2 on Windows confirmed a single stereo track. Existing .xml timelines retain their earlier two-track layout.

## Save a highlight

1. Select an event to suggest a clip from eight seconds before to four seconds after. Change both defaults and the three-second playback lead-in independently in **Clip settings**. Changes apply to future selections.
2. Hover the timeline to preview the source. Zoom with the wheel, pan with Shift + wheel or the slider, and drag the blue handles. Set the start with I and the end with O. Comma and period pause and step 1/60 second. L loops the range. Select another marker or clear the range to discard an unsaved selection.
3. Choose **Save clip**, add a name, rating, weapon, type, collection, tags or notes, then **Save highlight**. No video is duplicated. From **Highlights**, reopen a clip to loop and revise it. Changing its boundaries resets the exported and published indicators. Removing a highlight leaves the source and all rendered files in place.
4. Filter across recordings, select clips in playback order, and choose an export format. Precise MP4 re-encodes H.264 and AAC. Fast MP4 copies the streams and may include extra frames near keyframes. Both use the first video and first audio track and save separate files to the Roundcut Exports subfolder. MP4 batches run sequentially with a limit of 128 clips or four hours. Resolve XML creates one timeline that references the original recordings. Published is a manual tracking checkbox.

The desktop app stores markers, playback positions, analysis, settings and highlights in %LOCALAPPDATA%\local.roundcut.desktop\roundcut.sqlite. It imports earlier WebView2 data without overwriting existing SQLite rows and leaves the old data intact. Export a CSV for a readable marker copy. CSV import is unavailable.

### Recovery

- Open **Setup** from the library for **Back up now** and **Restore backup**. Roundcut keeps seven automatic daily snapshots under %LOCALAPPDATA%\local.roundcut.desktop\backups, plus manual backups and recent safety copies. Backups contain review data and settings only. Keep your original videos and exports separately.
- After moving or renaming a file, select its new folder and use **Setup → Reconnect offline recordings**. Choose the old entry, preview the matching MP4 and confirm it is the same recording. Reconnecting transfers saved review data and reloads the library.
- Restoring replaces the current review data. Finish any scans first. Roundcut saves a safety copy before restoring a readable database. Local error logs record the time and type of failure.

## Detection and corrections

You can review another recording while analysis runs. Canceling a scan discards partial results. Results persist locally. Use the **Auto** filter to review detections. Select a marker to correct its type, move it to the playhead, or dismiss it. Reanalysis replaces unedited automatic markers while retaining manual markers, stars, notes and dismissed detections.

The Rust detector samples the kill feed, timer, score and agent portraits five times per second. It follows the local player’s yellow tab as rows move up. Feed changes can lag the shot. Testing covers one 1920 × 1080 recording each of Swiftplay, Competitive and Team Deathmatch. Use one match per file. Partial matches, overtime, overlays, unusual HUD colors, other languages, cropped or stretched video and rapid feed changes may affect detection.

## Development

The React interface lives in src/main.tsx, timeline operations in src/review.ts, and local file access in src-tauri/src/main.rs. No online services are needed for review. The native scan in src-tauri/src/analysis.rs streams sampled RGB pixels to detect.rs, feed_details.rs, rounds.rs and match_hud.rs. Put ffmpeg.exe and ffprobe.exe in a tools directory beside the executable. The local build uses Gyan FFmpeg Essentials 9.1 for Windows. Its tools and license are separate from the source tree.

Build the UI with Node 24 and npm ci, then npm run build. Run npm test. For the browser smoke test run node tests/smoke.mjs with BROWSER_EXE pointing to a Chromium browser. Run cargo test and cargo build from src-tauri with the Rust Windows toolchain. Build the frontend first because Cargo embeds dist. The local PowerShell toolchain configuration is machine-specific and excluded from Git.

For local integration tests, place both decoders under Roundcut/tools in the project root and set ROUNDCUT_VOD to an absolute MP4 path. Run from the root in PowerShell.

~~~powershell
cargo test --manifest-path src-tauri/Cargo.toml analysis::tests -- --ignored --nocapture --test-threads=1
cargo test --manifest-path src-tauri/Cargo.toml export::tests::local_vod -- --ignored --nocapture
~~~

The export test writes two MP4s in the Roundcut Exports subfolder next to the test recording. To run the real playback check, set ROUNDCUT_MARKERS to a detector JSON file and run node tests/smoke.mjs with ROUNDCUT_VOD set. The browser uses mock desktop commands and local media.

The analysis local_vod test prints a REPORT= line with match details. For the reference Swiftplay and Competitive fixtures, save that JSON outside Git, set ROUNDCUT_ROUND_REPORT to its path and ROUNDCUT_ROUND_VOD to the corresponding video, then run node tests/smoke.mjs to verify scores, navigation and reload. The test expects the reference scoreboard totals and, for detailed reports, the reviewed headshot totals. To check Team Deathmatch, set ROUNDCUT_VOD and point ROUNDCUT_MARKERS at its REPORT JSON. The browser test exercises the ranked suggestions and sends export requests to a mock backend.

The same native test prints a PREDICTIONS= line. Save the JSON array after the equals sign outside Git. Compare it against a manually reviewed CSV containing Seconds and Event columns with node tests/compare.mjs predictions.json reviewed.csv. Matching is one-to-one within one second by event type. Keep private video and marker files out of version control.

Set ROUNDCUT_CPU_ONLY=1 for the native local_vod test to compare software decoding with the default hardware path. Run the opt-in updates::tests::live_releases test to contact the public GitHub API. See [Windows installer packaging](packaging/README.md) for build and isolated setup tests.

The optional FFmpeg installer test downloads the actual pinned package into an isolated directory, checks both executable versions and cleans up afterward. Run `cargo test --manifest-path src-tauri/Cargo.toml live_download -- --ignored --nocapture` on Windows x64.

## License

Roundcut's source code is available under the [MIT License](LICENSE). Third-party dependencies retain their own licenses. The separately downloaded Gyan FFmpeg Essentials build is GPLv3 and includes its own LICENSE and README.txt.
