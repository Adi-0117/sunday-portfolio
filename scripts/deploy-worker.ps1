# Builds and deploys the worker to Google Cloud Run (see docs/DEPLOY.md).
# Uploads only the last commit's services/worker and data/demo (via `git archive`) plus
# deploy/cloud-run/Dockerfile: uncommitted changes and gitignored files (.env, private/)
# never leave the laptop. Commit first.
# Settings come from the repo's .env and go to Cloud Run through a temporary file that is
# deleted afterwards; no value is printed.
param(
    [string]$Region = "asia-southeast1", # Singapore, next to the Neon database
    [string]$Service = "sunday-worker"
)
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent

function Read-DotEnv([string]$file) {
    $vars = @{}
    foreach ($line in Get-Content -LiteralPath $file -Encoding UTF8) {
        if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$') {
            $value = $Matches[2].Trim()
            if ($value.Length -ge 2 -and (($value[0] -eq '"' -and $value[-1] -eq '"') -or ($value[0] -eq "'" -and $value[-1] -eq "'"))) {
                $value = $value.Substring(1, $value.Length - 2)
            }
            $vars[$Matches[1]] = $value
        }
    }
    return $vars
}

$dotenv = Read-DotEnv (Join-Path $root ".env")
$missing = @("GCP_PROJECT", "CLOUD_DATABASE_URL", "ANTHROPIC_API_KEY", "SUNDAY_ACCOUNT_SALT", "CLOUD_WORKER_TOKEN") |
    Where-Object { -not $dotenv[$_] }
if ($missing) { throw "Missing in .env: $($missing -join ', ')" }
if ($dotenv["CLOUD_WORKER_TOKEN"].Length -lt 32) { throw "CLOUD_WORKER_TOKEN must be at least 32 characters" }

if (git -C $root status --porcelain -- services/worker data/demo deploy/cloud-run) {
    Write-Warning "Uncommitted changes in the worker are not deployed: only the last commit is."
}

$settings = [ordered]@{
    DATABASE_URL        = $dotenv["CLOUD_DATABASE_URL"]
    ANTHROPIC_API_KEY   = $dotenv["ANTHROPIC_API_KEY"]
    SUNDAY_ACCOUNT_SALT = $dotenv["SUNDAY_ACCOUNT_SALT"]
    WORKER_TOKEN        = $dotenv["CLOUD_WORKER_TOKEN"]
}
# Connect Gmail: the key that opens sealed tokens and PANs (same value as Vercel's), and the
# Google app's ID and secret to refresh each person's access token.
if ($dotenv["CLOUD_DATA_KEY"] -and $dotenv["CLOUD_AUTH_GOOGLE_ID"] -and $dotenv["CLOUD_AUTH_GOOGLE_SECRET"]) {
    $settings["SUNDAY_DATA_KEY"] = $dotenv["CLOUD_DATA_KEY"]
    $settings["AUTH_GOOGLE_ID"] = $dotenv["CLOUD_AUTH_GOOGLE_ID"]
    $settings["AUTH_GOOGLE_SECRET"] = $dotenv["CLOUD_AUTH_GOOGLE_SECRET"]
}
if ($dotenv["KITE_CLOUD_API_KEY"] -and $dotenv["KITE_CLOUD_API_SECRET"]) {
    $settings["KITE_API_KEY"] = $dotenv["KITE_CLOUD_API_KEY"]
    $settings["KITE_API_SECRET"] = $dotenv["KITE_CLOUD_API_SECRET"]
}

$tmp = Join-Path ([IO.Path]::GetTempPath()) ("sunday-worker-" + [guid]::NewGuid() + ".yaml")
$src = Join-Path ([IO.Path]::GetTempPath()) ("sunday-worker-src-" + [guid]::NewGuid())
try {
    # The build context: committed files only, laid out as in the repo.
    New-Item -ItemType Directory -Path $src | Out-Null
    $zip = "$src.zip"
    git -C $root archive --format=zip -o $zip HEAD services/worker data/demo
    if ($LASTEXITCODE -ne 0) { throw "git archive failed" }
    Expand-Archive -LiteralPath $zip -DestinationPath $src
    Remove-Item -LiteralPath $zip
    Copy-Item (Join-Path $root "deploy\cloud-run\Dockerfile") $src

    # YAML single-quoted strings: the only escape is '' for '.
    $yaml = foreach ($k in $settings.Keys) { "${k}: '" + ($settings[$k] -replace "'", "''") + "'" }
    [IO.File]::WriteAllLines($tmp, [string[]]$yaml, (New-Object Text.UTF8Encoding $false))

    # gcloud writes progress to stderr; Windows PowerShell would treat that as a failure.
    $ErrorActionPreference = "Continue"
    # CPU stays on between requests (--no-cpu-throttling) so a refresh started by /refresh
    # keeps running after the answer; it still scales to zero when idle. One instance at most:
    # it caps the bill and keeps the in-process refresh lock meaningful.
    gcloud run deploy $Service `
        --project $dotenv["GCP_PROJECT"] --region $Region `
        --source $src `
        --allow-unauthenticated `
        --memory 2Gi --cpu 1 --no-cpu-throttling `
        --min-instances 0 --max-instances 1 --timeout 900 `
        --env-vars-file $tmp --quiet
    if ($LASTEXITCODE -ne 0) { throw "gcloud run deploy failed" }
}
finally {
    Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $src -Recurse -Force -ErrorAction SilentlyContinue
}

$url = gcloud run services describe $Service --project $dotenv["GCP_PROJECT"] --region $Region --format "value(status.url)"
Write-Host "Worker URL: $url"
