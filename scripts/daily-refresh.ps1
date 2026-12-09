# Daily refresh for Sunday Portfolio on the laptop (the cloud worker runs the same steps).
# Registered with Windows Task Scheduler by scripts/install-schedule.ps1 (8:00 every day).
# Log: private/logs/daily-<date>.log (gitignored). Cost: a few paise of Claude per day.

$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root "private\logs"
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir ("daily-" + (Get-Date -Format "yyyy-MM-dd") + ".log")
function Log($msg) { "$(Get-Date -Format 'HH:mm:ss') $msg" | Tee-Object -FilePath $log -Append }

Log "start"

# The database runs in Docker: start Docker Desktop if it isn't up, then wait for it.
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Log "starting Docker Desktop"
    Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe"
    for ($i = 0; $i -lt 60; $i++) { Start-Sleep 5; docker info *> $null; if ($LASTEXITCODE -eq 0) { break } }
}
Set-Location $root
docker compose up -d --wait 2>&1 | ForEach-Object { Log $_ }
if ($LASTEXITCODE -ne 0) { Log "database not available; stopping"; exit 1 }

$env:PYTHONIOENCODING = "utf-8"
$sunday = Join-Path $root "services\worker\.venv\Scripts\sunday.exe"
# The steps (prices, news, cards, stories, quiz; fund holdings on Mondays) live in
# services/worker/src/sunday_worker/service.py, shared with the cloud worker.
& $sunday refresh --trigger schedule 2>&1 | ForEach-Object { Log $_ }
if ($LASTEXITCODE -ne 0) { Log "!! some steps failed (see above)" }
Log "done"
