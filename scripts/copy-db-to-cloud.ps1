# Copy the local database (schema + data, including your real portfolio) into the cloud
# database. Run once when moving to the cloud. The target is CLOUD_DATABASE_URL in the repo's
# .env (Neon's DIRECT connection string, not the "-pooler" one). The dump only ever exists
# inside the local DB container's /tmp and is deleted afterwards. Uses the tools in that
# container, so nothing needs installing.

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$line = Get-Content .env | Where-Object { $_ -match '^CLOUD_DATABASE_URL=' } | Select-Object -First 1
if (-not $line) { throw "Add CLOUD_DATABASE_URL=<Neon direct connection string> to .env first." }
$cloud = $line.Substring("CLOUD_DATABASE_URL=".Length).Trim()
if ($cloud -match '-pooler\.') { throw "Use Neon's direct connection string (without -pooler) for the copy." }

docker compose up -d --wait | Out-Null
try {
    Write-Host "Dumping the local database..."
    docker compose exec -T db sh -c "pg_dump -U sunday -d sunday -Fc --no-owner --no-privileges > /tmp/cloud-copy.dump"
    Write-Host "Restoring into the cloud database (replaces what's there)..."
    # pgvector's extension is created by the dump; Neon supports it.
    docker compose exec -T -e "TARGET=$cloud" db sh -c 'pg_restore --no-owner --no-privileges --clean --if-exists -d "$TARGET" /tmp/cloud-copy.dump'
    Write-Host "Checking row counts..."
    docker compose exec -T -e "TARGET=$cloud" db sh -c 'psql "$TARGET" -At -c "SELECT (SELECT count(*) FROM holdings) || '' holdings, '' || (SELECT count(*) FROM chunks) || '' chunks, '' || (SELECT count(*) FROM news_items) || '' news items''"'
} finally {
    docker compose exec -T db rm -f /tmp/cloud-copy.dump | Out-Null
}
Write-Host "Done."
