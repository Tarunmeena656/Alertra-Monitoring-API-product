# ============================================================
#  ALERTRA — One-shot local Postgres setup (RUN AS ADMINISTRATOR)
#  Sets postgres password, creates 'alertra' DB, loads schema.
#  Uses the standard trust-auth reset, then reverts pg_hba.conf.
# ============================================================

$ErrorActionPreference = 'Stop'

$PG    = "C:\Program Files\PostgreSQL\18"
$DATA  = "$PG\data"
$HBA   = "$DATA\pg_hba.conf"
$BIN   = "$PG\bin"
$SVC   = (Get-Service | Where-Object { $_.Name -like 'postgresql*' } | Select-Object -First 1).Name
# Set ALERTRA_DB_PASSWORD in your shell to choose the password; otherwise a default is used.
$NEWPW = if ($env:ALERTRA_DB_PASSWORD) { $env:ALERTRA_DB_PASSWORD } else { "change_me_in_env" }
$DBNAME = "alertra"

Write-Host "Service: $SVC" -ForegroundColor Cyan

# 1. Back up and switch loopback auth to trust
Copy-Item $HBA "$HBA.alertra-bak" -Force
$txt = Get-Content $HBA -Raw
$txt = $txt -replace '(?m)^(local\s+all\s+all\s+)scram-sha-256', '$1trust'
$txt = $txt -replace '(?m)^(host\s+all\s+all\s+127\.0\.0\.1/32\s+)scram-sha-256', '$1trust'
$txt = $txt -replace '(?m)^(host\s+all\s+all\s+::1/128\s+)scram-sha-256', '$1trust'
Set-Content $HBA -Value $txt -Encoding ascii
Write-Host "pg_hba.conf -> trust (temporary)" -ForegroundColor Yellow

# 2. Restart so trust takes effect
Restart-Service $SVC -Force
Start-Sleep -Seconds 3

# 3. Set password + create database (no password needed under trust)
& "$BIN\psql.exe" -U postgres -d postgres -c "ALTER USER postgres PASSWORD '$NEWPW';"
$exists = & "$BIN\psql.exe" -U postgres -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$DBNAME';"
if ($exists -ne "1") {
    & "$BIN\psql.exe" -U postgres -d postgres -c "CREATE DATABASE $DBNAME;"
    Write-Host "Created database '$DBNAME'" -ForegroundColor Green
} else {
    Write-Host "Database '$DBNAME' already exists - skipping create" -ForegroundColor Yellow
}

# 4. Load schema
& "$BIN\psql.exe" -U postgres -d $DBNAME -f "$PSScriptRoot\src\db\schema.sql"
Write-Host "Schema loaded" -ForegroundColor Green

# 5. Revert pg_hba.conf and restart (restore security)
Copy-Item "$HBA.alertra-bak" $HBA -Force
Remove-Item "$HBA.alertra-bak" -Force
Restart-Service $SVC -Force
Start-Sleep -Seconds 3
Write-Host "pg_hba.conf reverted to scram-sha-256" -ForegroundColor Cyan

Write-Host ""
Write-Host "DONE. DATABASE_URL =" -ForegroundColor Green
Write-Host "  postgresql://postgres:$NEWPW@localhost:5432/$DBNAME" -ForegroundColor White
