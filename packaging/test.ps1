# Exercise the same file and shortcut operations as production inside a fresh
# temporary directory. No real shell shortcuts or uninstall keys are created.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$App,
    [Parameter(Mandatory)][string]$Loader,
    [Parameter(Mandatory)][string]$Notices,
    [string]$Compiler = 'makensis.exe',
    [string]$OutputDirectory = $env:TEMP
)
$ErrorActionPreference = 'Stop'
$sandbox = Join-Path $OutputDirectory ("Setup test " + [guid]::NewGuid())
& "$PSScriptRoot/build.ps1" -App $App -Loader $Loader -Notices $Notices -Compiler $Compiler -OutputDirectory $sandbox -IsolatedTest
$sandbox = (Get-Item -LiteralPath $sandbox).FullName
$install = Join-Path $sandbox 'isolated-test.exe'
$folder = Join-Path $sandbox 'isolated-app'
$application = Join-Path $folder 'Roundcut.exe'
$uninstall = Join-Path $folder 'Uninstall.exe'
function Invoke-RoundcutInstallerTest([string]$File, [bool]$Success = $true) {
    # A normal NSIS uninstaller relaunches itself in TEMP. For the locked
    # app case run in place to receive the real uninstaller exit status.
    $options = if ($File -eq $uninstall -and !$Success) { "/S _?=$folder" } else { '/S' }
    $process = Start-Process -FilePath $File -ArgumentList $options -Wait -PassThru -WindowStyle Hidden
    if (($process.ExitCode -eq 0) -ne $Success) {
        throw "Unexpected exit code $($process.ExitCode) for $File"
    }
}
Invoke-RoundcutInstallerTest $install
$inputs = @{'Roundcut.exe'=$App; 'WebView2Loader.dll'=$Loader; 'LICENSE'="$PSScriptRoot/../LICENSE"; 'THIRD-PARTY.txt'=$Notices}
foreach ($entry in $inputs.GetEnumerator()) {
    if ((Get-FileHash -LiteralPath $entry.Value).Hash -ne (Get-FileHash -LiteralPath (Join-Path $folder $entry.Key)).Hash) {
        throw "Installed copy mismatch: $($entry.Key)"
    }
}
$shortcut = Join-Path $folder 'menu/Roundcut.lnk'
if (!(Test-Path -LiteralPath $shortcut)) { throw 'Missing Start menu shortcut' }
if (!(Test-Path -LiteralPath "$folder/Desktop.lnk")) { throw 'Missing desktop shortcut' }
$custom = Join-Path $folder 'tools'
New-Item -ItemType Directory -Path $custom | Out-Null
$sentinel = Join-Path $custom 'keep.txt'
Set-Content -LiteralPath $sentinel -Value 'untouched'
$lock = [IO.File]::Open($application, 'Open', 'Read', 'Read')
try {
    Invoke-RoundcutInstallerTest $install $false
    Invoke-RoundcutInstallerTest $uninstall $false
    if (!(Test-Path -LiteralPath $shortcut)) { throw 'Locked uninstall changed the shortcut' }
} finally {
    $lock.Dispose()
}
Invoke-RoundcutInstallerTest $install
Invoke-RoundcutInstallerTest $uninstall
foreach ($file in @($inputs.Keys) + @('Uninstall.exe', 'menu/Roundcut.lnk', 'Desktop.lnk', '.roundcut-install', '.roundcut-desktop')) {
    if (Test-Path -LiteralPath (Join-Path $folder $file)) { throw "Unexpected leftover $file" }
}
Invoke-RoundcutInstallerTest $install $false
if ((Get-Content -LiteralPath $sentinel) -ne 'untouched') { throw 'User files were changed' }
Write-Host "Setup, upgrade, locked files, uninstall and preservation passed in $sandbox"
