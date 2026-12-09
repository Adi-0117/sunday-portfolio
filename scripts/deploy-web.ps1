# Deploys the web app to Vercel (production). See docs/DEPLOY.md.
# Uploads only the last commit's apps/web (via `git archive`): uncommitted changes and
# gitignored files (.env, private/, local builds) never leave the laptop. Commit first.
# Needs `vercel login` and a one-time `vercel link` in apps/web (creates apps/web/.vercel).
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$link = Join-Path $root "apps\web\.vercel"
if (-not (Test-Path (Join-Path $link "project.json"))) { throw "Run 'vercel link' in apps/web first." }
if (git -C $root status --porcelain -- apps/web) {
    Write-Warning "Uncommitted changes in apps/web are not deployed: only the last commit is."
}

$src = Join-Path ([IO.Path]::GetTempPath()) ("sunday-web-" + [guid]::NewGuid())
try {
    New-Item -ItemType Directory -Path $src | Out-Null
    $zip = "$src.zip"
    git -C $root archive --format=zip -o $zip HEAD apps/web
    if ($LASTEXITCODE -ne 0) { throw "git archive failed" }
    Expand-Archive -LiteralPath $zip -DestinationPath $src
    Remove-Item -LiteralPath $zip
    $web = Join-Path $src "apps\web"
    Copy-Item $link (Join-Path $web ".vercel") -Recurse

    # The Vercel CLI writes progress to stderr; Windows PowerShell would treat that as a failure.
    $ErrorActionPreference = "Continue"
    Push-Location $web
    try { vercel deploy --prod --yes } finally { Pop-Location }
    if ($LASTEXITCODE -ne 0) { throw "vercel deploy failed" }
}
finally {
    Remove-Item -LiteralPath $src -Recurse -Force -ErrorAction SilentlyContinue
}
