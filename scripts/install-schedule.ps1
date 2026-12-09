# Registers the daily refresh (8:00, while you're logged in). Remove it with:
#   schtasks /Delete /TN "SundayPortfolio\DailyRefresh" /F
$script = Join-Path $PSScriptRoot "daily-refresh.ps1"
schtasks /Create /F /SC DAILY /ST 08:00 /TN "SundayPortfolio\DailyRefresh" `
  /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`""
