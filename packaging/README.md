# Windows installer

The setup executable installs Roundcut for the current account in
`%LOCALAPPDATA%\Programs\Roundcut`. It creates a Start menu shortcut and a
Windows Installed apps entry. A desktop shortcut is optional. Close Roundcut
before upgrading. The installer leaves portable copies in place.

Roundcut uses the existing WebView2 Runtime. If setup cannot find it, it offers
to open Microsoft's download page. FFmpeg is separate. Use **Setup** inside
Roundcut to point to an existing installation, including an older portable
copy's tools folder, or download both tools. Uninstalling leaves the library,
settings, user-installed tools and recordings intact. Move any remaining files
out of the application directory before a fresh install. Setup rejects
nonempty folders that do not belong to a previous installation.

## Build and test

Build the release executable and prepare the x64 WebView2 loader and the
third-party notices for that build. The installer also uses the repository's
MIT license and application icon. Run from the repository root in PowerShell.
If NSIS is already on PATH, omit the Compiler argument. Otherwise, this
downloads the same standalone compiler used for the local build.

~~~powershell
$tools = 'Roundcut/build-tools'
New-Item -Path $tools -ItemType Directory -Force | Out-Null
$zip = "$tools/nsis-3.13.zip"
Invoke-WebRequest 'https://github.com/tauri-apps/binary-releases/releases/download/nsis-3.13/nsis-3.13.zip' -OutFile $zip
if ((Get-FileHash -LiteralPath $zip).Hash -ne 'ba63dffc4410ee89193e1cb5a41989991bd77c61068da17e3156d136b7b0b3d8') {
    throw 'NSIS verification failed'
}
Expand-Archive -LiteralPath $zip -DestinationPath $tools
$inputs = @{
    Compiler = "$tools/nsis-3.13/makensis.exe"
    App = 'Roundcut/Roundcut.exe'
    Loader = 'Roundcut/WebView2Loader.dll'
    Notices = 'Roundcut/THIRD-PARTY.txt'
}
./packaging/test.ps1 @inputs
./packaging/build.ps1 @inputs
~~~

The test uses a unique temporary directory for the program and both shortcuts.
It skips real registry writes and WebView2 prompts, and checks file hashes,
locked-file handling, upgrade, uninstall and user file preservation.
The production build checks the app version against `tauri.conf.json` and
prints the SHA-256 of the resulting unsigned installer. Publish only
`Roundcut/release-v<version>/Roundcut-v<version>-windows-x64-setup.exe`.

This setup uses [NSIS](https://nsis.sourceforge.io/) with zlib compression.
