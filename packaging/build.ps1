# Run from a Windows x64 PowerShell host with NSIS 3.x (Unicode).
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$App,
    [Parameter(Mandatory)][string]$Loader,
    [Parameter(Mandatory)][string]$Notices,
    [string]$Compiler = 'makensis.exe',
    [string]$OutputDirectory,
    [switch]$IsolatedTest
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$config = Get-Content -Raw -LiteralPath "$root/src-tauri/tauri.conf.json" | ConvertFrom-Json
$version = $config.version
$App = (Get-Item -LiteralPath $App).FullName
$binaryVersion = (Get-Item -LiteralPath $App).VersionInfo.ProductVersion
if ($IsolatedTest) { $version = $binaryVersion }
if ($version -ne $binaryVersion -or $version -notmatch '^(\d+\.\d+\.\d+)(?:-alpha\.(\d+))?$') {
    throw "Wrong build. Expected $version, found $binaryVersion"
}
$fileVersion = $Matches[1] + '.' + [int]$Matches[2]
if (!$OutputDirectory) { $OutputDirectory = "$root/Roundcut/release-v$version" }
$destination = (New-Item -ItemType Directory -Path $OutputDirectory -Force).FullName
$name = "Roundcut-v$version-windows-x64-setup.exe"
if ($IsolatedTest) { $name = 'isolated-test.exe' }
$output = Join-Path $destination $name
$inputs = @{'APP'=$App; 'LOADER'=$Loader; 'NOTICES'=$Notices; 'LICENSE'="$root/LICENSE"}
$options = @('/V2', '/WX', "/DVERSION=$version", "/DFILEVERSION=$fileVersion", "/DOUTPUT=$output")
foreach ($entry in $inputs.GetEnumerator()) {
    $item = Get-Item -LiteralPath $entry.Value
    if (!$item.Length) { throw "Missing or empty input $item" }
    $options += "/D$($entry.Key)=$($item.FullName)"
}
if ($IsolatedTest) { $options += "/DISOLATED_TEST=$destination" }
& $Compiler @options "$PSScriptRoot/Roundcut.nsi"
if ($LASTEXITCODE -ne 0) { throw "NSIS build failed ($LASTEXITCODE)" }
Get-FileHash -LiteralPath $output -Algorithm SHA256
