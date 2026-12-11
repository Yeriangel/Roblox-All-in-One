# Sets up one-click updates for Roblox All-in-One (run "Install updater.cmd", or "Uninstall updater.cmd" to remove).
# It copies the small updater helper to your user folder and tells Chrome, Brave and Edge where to find it.
# Nothing needs admin rights; everything goes under your own user (HKCU and %LOCALAPPDATA%).
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'
$HostName = 'com.raio.updater'
$Dest = Join-Path $env:LOCALAPPDATA 'Roblox All-in-One Updater'
$Browsers = @(
  'Software\Google\Chrome\NativeMessagingHosts',
  'Software\BraveSoftware\Brave-Browser\NativeMessagingHosts',
  'Software\Microsoft\Edge\NativeMessagingHosts',
  'Software\Chromium\NativeMessagingHosts'
)

if ($Uninstall) {
  foreach ($b in $Browsers) { Remove-Item -Path "HKCU:\$b\$HostName" -Recurse -Force -ErrorAction SilentlyContinue }
  if (Test-Path -LiteralPath $Dest) { Remove-Item -LiteralPath $Dest -Recurse -Force }
  Write-Host 'The updater helper was removed. Check for updates still works; you just update by hand again.'
  return
}

$ext = (Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName.TrimEnd('\')
$mfPath = Join-Path $ext 'manifest.json'
if (-not (Test-Path -LiteralPath $mfPath)) { throw "manifest.json was not found in $ext. Run this from the updater folder inside the extension." }
$mf = Get-Content -LiteralPath $mfPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ($mf.name -ne 'Roblox All-in-One') { throw "$ext is not the Roblox All-in-One folder." }

# The browser names an extension loaded with "Load unpacked" after its folder: SHA-256 of the path
# (drive letter in capitals, UTF-16), first 32 hex digits written with the letters a-p.
function Get-UnpackedId([string]$path) {
  if ($path -match '^[a-z]:') { $path = $path.Substring(0, 1).ToUpper() + $path.Substring(1) }
  $h = [Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::Unicode.GetBytes($path))
  -join ($h[0..15] | ForEach-Object { [char](97 + ($_ -shr 4)); [char](97 + ($_ -band 15)) })
}
$ids = @(Get-UnpackedId $ext)
# Also ask the browsers which ID they gave this folder, in case the path was written differently
$roots = @("$env:LOCALAPPDATA\Google\Chrome\User Data", "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\User Data", "$env:LOCALAPPDATA\Microsoft\Edge\User Data")
foreach ($r in $roots) {
  if (-not (Test-Path -LiteralPath $r)) { continue }
  foreach ($f in Get-ChildItem -LiteralPath $r -Directory -ErrorAction SilentlyContinue | ForEach-Object { Join-Path $_.FullName 'Secure Preferences'; Join-Path $_.FullName 'Preferences' }) {
    if (-not (Test-Path -LiteralPath $f)) { continue }
    try {
      $j = Get-Content -LiteralPath $f -Raw -Encoding UTF8 | ConvertFrom-Json
      $set = $j.extensions.settings
      if ($set) { foreach ($p in $set.PSObject.Properties) { if ($p.Value.path -and ([string]$p.Value.path).TrimEnd('\') -ieq $ext) { $ids += $p.Name } } }
    } catch {}
  }
}
$ids = @($ids | Where-Object { $_ -match '^[a-p]{32}$' } | Select-Object -Unique)

New-Item -ItemType Directory -Force -Path $Dest | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'host.ps1') -Destination (Join-Path $Dest 'host.ps1') -Force
$utf8 = New-Object Text.UTF8Encoding $false
[IO.File]::WriteAllText((Join-Path $Dest 'host.cmd'), "@echo off`r`npowershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"%~dp0host.ps1`" %*`r`n", [Text.Encoding]::ASCII)
[IO.File]::WriteAllText((Join-Path $Dest 'config.json'), (@{ extensionDir = $ext } | ConvertTo-Json), $utf8)
$hostManifest = [ordered]@{
  name = $HostName
  description = 'Roblox All-in-One updater'
  path = 'host.cmd'
  type = 'stdio'
  allowed_origins = @($ids | ForEach-Object { "chrome-extension://$_/" })
}
$hostJson = Join-Path $Dest "$HostName.json"
[IO.File]::WriteAllText($hostJson, ($hostManifest | ConvertTo-Json), $utf8)
foreach ($b in $Browsers) {
  $k = "HKCU:\$b\$HostName"
  New-Item -Path $k -Force | Out-Null
  Set-Item -Path $k -Value $hostJson
}
Write-Host ''
Write-Host "Done. One-click updates are set up for:"
Write-Host "  $ext"
Write-Host "  extension ID: $($ids -join ', ')"
Write-Host ''
Write-Host 'Go back to the browser and click "Update now" in the extension when a new version is out.'
Write-Host 'If you move the extension folder, run Install updater.cmd again from the new place.'
