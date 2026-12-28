# Roundcut • Windows preview 0.2

![Recording library](library.png)

Launch Roundcut.exe in the Roundcut directory. Keep WebView2Loader.dll beside it. The app uses the installed WebView2 runtime. It runs on demand, with no startup service, Riot account, or game connection.

## Review

1. With no footage, use the four-minute practice timeline. Practice events are fictional and reset on exit. The CSV export is available for testing. XML requires a real recording.
2. Finish a full recording in OBS. Use H.264 MP4, 1920 × 1080, 60 fps with one 48 kHz stereo mix. Open Roundcut or click Refresh. Open a file from the grid or list. Search by filename, sort by size or date, or use Favorites for recordings with starred markers. Playback resumes near the last position. Only MP4 files directly inside M:\VOD are listed.
3. Space toggles playback. Left and right skip five seconds. K marks a kill, D a death, C a clutch and A an ace. Use More for round and match boundaries. Select a marker to seek or edit its note. The trash button removes the selected marker.
4. Star the moments to keep. Each star selects eight seconds before and four after, trimmed to the recording and combined with overlapping selections. Starred ranges are highlighted on the timeline.
5. CSV saves the full marker list. Resolve XML writes a Final Cut Pro 7 interchange timeline for the stars, with a reference to the original file. Both exports go into M:\VOD\Roundcut Exports. Keep the original media in place.
6. Try importing the XML as a timeline in Resolve. Check that the edits and audio align before editing. This experimental path assumes a zero-based 60 fps source and still needs testing with an OBS recording and Resolve.

Markers are stored in WebView2 local storage, keyed by full path and modification time. Renaming, moving or modifying a source or clearing app data can hide saved markers. Export a CSV for a readable copy. CSV reimport, video rendering and automatic detection are not included.

## Development

The React interface lives in src/main.tsx, timeline operations in src/review.ts, and local file access in src-tauri/src/main.rs. No online services are needed for review. For future detection, start with labeled examples from a real match, including spectator footage, deaths, round transitions and multi-kills. Keep candidates separate from manual markers until accuracy is measured.

Build the UI with Node 24 and npm ci, then npm run build. Run npm test. For the browser smoke test run node tests/smoke.mjs with BROWSER_EXE pointing to a Chromium browser. Run cargo test and cargo build from src-tauri with the Rust Windows toolchain. Build the frontend first because Cargo embeds dist. The local PowerShell toolchain configuration is machine-specific and excluded from Git.
