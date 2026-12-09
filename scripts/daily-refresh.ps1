# Daily refresh for Sunday Portfolio: prices, news and story cards.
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
function Run($label, [string[]]$cmdArgs) {
    Log "== $label"
    & $sunday @cmdArgs 2>&1 | ForEach-Object { Log $_ }
    if ($LASTEXITCODE -ne 0) { Log "!! $label exited with $LASTEXITCODE" }
}

Run "fund prices" @("nav-history")
Run "stock prices" @("stock-prices")
Run "news" @("news")
Run "story cards" @("story-cards", "--top", "15")
Run "story threads" @("story-threads")  # rewritten only when a company's stories change
Run "news quiz" @("quiz")  # tops the week up to 5 questions; a no-op once it has them
if ((Get-Date).DayOfWeek -eq "Monday") {
    # Fund houses publish monthly; a weekly look is plenty.
    Run "fund holdings" @("holdings")
}
Log "done"
