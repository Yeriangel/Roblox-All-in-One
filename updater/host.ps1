# Roblox All-in-One updater helper (native messaging host).
# The browser starts this when you click "Update now". It downloads the newest release of the extension
# (through the update server, since the GitHub repo is private) and copies it over the extension folder.
# It only talks to the browser, and only to this extension.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$HelperVersion = 2
$Repo = 'Yeriangel/Roblox-All-in-One'
$Server = 'https://raio-premium.mosherendi.workers.dev'
$Api = if ($env:RAIO_UPDATE_API) { $env:RAIO_UPDATE_API } else { "$Server/update/latest" }
$Name = 'Roblox All-in-One'
$HomeDir = $PSScriptRoot
$stdin = [Console]::OpenStandardInput()
$stdout = [Console]::OpenStandardOutput()

function Read-Exact([int]$n) {
  $buf = New-Object byte[] $n; $off = 0
  while ($off -lt $n) { $r = $stdin.Read($buf, $off, $n - $off); if ($r -le 0) { return $null }; $off += $r }
  return ,$buf
}
function Send-Reply($obj) {
  $b = [Text.Encoding]::UTF8.GetBytes(($obj | ConvertTo-Json -Compress -Depth 5))
  $stdout.Write([BitConverter]::GetBytes([int]$b.Length), 0, 4); $stdout.Write($b, 0, $b.Length); $stdout.Flush()
}
function To-Version($s) {
  $p = @("$s".Trim() -replace '^[vV]', '' -split '\.' | ForEach-Object { [int]('0' + ($_ -replace '\D', '')) })
  while ($p.Count -lt 3) { $p += 0 }
  New-Object Version $p[0], $p[1], $p[2]
}
function Read-Manifest($dir) {
  $f = Join-Path $dir 'manifest.json'
  if (-not (Test-Path -LiteralPath $f)) { throw "The extension folder was not found ($dir). Run Install updater.cmd again from the folder you load the extension from." }
  $m = Get-Content -LiteralPath $f -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($m.name -ne $Name) { throw "That folder is not $Name ($dir)." }
  return $m
}

try {
  $lenB = Read-Exact 4
  if (-not $lenB) { exit 0 }
  $len = [BitConverter]::ToInt32($lenB, 0)
  if ($len -le 0 -or $len -gt 65536) { exit 1 }
  $msg = [Text.Encoding]::UTF8.GetString((Read-Exact $len)) | ConvertFrom-Json
  $cfg = Get-Content -LiteralPath (Join-Path $HomeDir 'config.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  $ext = [string]$cfg.extensionDir
  $cur = Read-Manifest $ext

  if ($msg.cmd -eq 'ping') { Send-Reply @{ ok = $true; helper = $HelperVersion; folder = $ext; version = $cur.version }; exit 0 }
  if ($msg.cmd -ne 'update') { Send-Reply @{ ok = $false; error = 'Unknown request.' }; exit 0 }

  $headers = @{ 'User-Agent' = 'RobloxAllInOne-Updater'; 'Accept' = 'application/vnd.github+json' }
  $rel = Invoke-RestMethod -Uri $Api -Headers $headers -UseBasicParsing
  $latest = ([string]$rel.tag_name) -replace '^[vV]', ''
  if ((To-Version $latest) -le (To-Version $cur.version)) {
    Send-Reply @{ ok = $true; updated = $false; version = $cur.version; message = "You already have the newest version ($($cur.version))." }; exit 0
  }
  $asset = @($rel.assets | Where-Object { $_.name -like '*.zip' }) | Select-Object -First 1
  if (-not $asset) { throw 'The newest release has no zip file yet. Try again in a few minutes.' }
  $url = [string]$asset.browser_download_url
  if (-not $env:RAIO_UPDATE_API -and $url -notmatch "^$([regex]::Escape($Server))/update/download/" -and $url -notmatch "^https://github\.com/$([regex]::Escape($Repo))/releases/download/") { throw 'The download address looks wrong, so nothing was changed.' }

  $tmp = Join-Path $env:TEMP ('raio-update-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $tmp | Out-Null
  try {
    $zip = Join-Path $tmp 'update.zip'
    Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing -Headers @{ 'User-Agent' = 'RobloxAllInOne-Updater' }
    $x = Join-Path $tmp 'x'
    Expand-Archive -LiteralPath $zip -DestinationPath $x -Force
    $mf = Get-ChildItem -LiteralPath $x -Recurse -Filter manifest.json | Sort-Object { $_.FullName.Length } | Select-Object -First 1
    if (-not $mf) { throw 'The download has no manifest.json, so nothing was changed.' }
    $new = Get-Content -LiteralPath $mf.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($new.name -ne $Name) { throw "The download is not $Name, so nothing was changed." }
    if ((To-Version $new.version) -le (To-Version $cur.version)) { throw "The download is version $($new.version), not newer than yours, so nothing was changed." }
    $src = $mf.DirectoryName

    # Keep the old version, in case you want it back (one backup, replaced each time)
    $bak = Join-Path $HomeDir 'backup'
    if (Test-Path -LiteralPath $bak) { Remove-Item -LiteralPath $bak -Recurse -Force }
    robocopy "$ext" "$bak" /E /XD .git /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
    robocopy "$src" "$ext" /E /R:2 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Copying the new files failed (robocopy code $LASTEXITCODE). Close programs that use the folder and try again." }

    # Keep this helper current too
    $newHost = Join-Path $src 'updater\host.ps1'
    if (Test-Path -LiteralPath $newHost) { Copy-Item -LiteralPath $newHost -Destination (Join-Path $HomeDir 'host.ps1') -Force }
    Send-Reply @{ ok = $true; updated = $true; from = [string]$cur.version; to = [string]$new.version }
  } finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
} catch {
  Send-Reply @{ ok = $false; error = $_.Exception.Message }
}
