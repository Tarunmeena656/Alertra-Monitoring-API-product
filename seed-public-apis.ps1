# ============================================================
#  ALERTRA — Seed public test APIs into an account
#  Adds a variety of real public endpoints so the dashboard
#  immediately shows UP / SLOW / DOWN states and fires alerts.
#  Usage:  ./seed-public-apis.ps1   (uses defaults below)
# ============================================================

# Configure via env vars, or edit the defaults below for local use.
$BASE  = if ($env:ALERTRA_BASE)  { $env:ALERTRA_BASE }  else { "http://localhost:4000" }
$EMAIL = if ($env:ALERTRA_EMAIL) { $env:ALERTRA_EMAIL } else { "you@example.com" }
$PASS  = if ($env:ALERTRA_PASS)  { $env:ALERTRA_PASS }  else { "your-password" }

# Log in
$login = Invoke-RestMethod -Uri "$BASE/auth/login" -Method Post -ContentType "application/json" `
  -Body (@{ email = $EMAIL; password = $PASS } | ConvertTo-Json)
$headers = @{ Authorization = "Bearer $($login.token)" }
Write-Host "Logged in as $($login.user.email)" -ForegroundColor Cyan

# name, url, method, threshold_ms, interval_seconds
$endpoints = @(
  @{ name = "JSONPlaceholder - Post";  url = "https://jsonplaceholder.typicode.com/posts/1"; method = "GET"; threshold_ms = 1200; interval_seconds = 60 },
  @{ name = "JSONPlaceholder - Users"; url = "https://jsonplaceholder.typicode.com/users";    method = "GET"; threshold_ms = 1200; interval_seconds = 60 },
  @{ name = "PokeAPI - Ditto";         url = "https://pokeapi.co/api/v2/pokemon/ditto";        method = "GET"; threshold_ms = 1500; interval_seconds = 60 },
  @{ name = "Cat Facts";               url = "https://catfact.ninja/fact";                     method = "GET"; threshold_ms = 1500; interval_seconds = 60 },
  @{ name = "Dog CEO - Random";        url = "https://dog.ceo/api/breeds/image/random";        method = "GET"; threshold_ms = 1500; interval_seconds = 60 },
  # SLOW: a reliable fast API with an intentionally tiny threshold so it always trips "slow"
  @{ name = "SLOW demo (low threshold)"; url = "https://jsonplaceholder.typicode.com/todos/1"; method = "GET"; threshold_ms = 50;  interval_seconds = 60 },
  # DOWN: a real endpoint that returns 404 quickly -> classified as down
  @{ name = "DOWN demo (404)";           url = "https://api.github.com/repos/does-not-exist-xyz-404"; method = "GET"; threshold_ms = 1000; interval_seconds = 60 }
)

foreach ($ep in $endpoints) {
  try {
    $res = Invoke-RestMethod -Uri "$BASE/endpoints" -Method Post -Headers $headers `
      -ContentType "application/json" -Body ($ep | ConvertTo-Json)
    Write-Host ("  + {0,-26} {1}" -f $ep.name, $ep.url) -ForegroundColor Green
  } catch {
    $m = $_.ErrorDetails.Message; if (-not $m) { $m = $_.Exception.Message }
    Write-Host ("  ! {0,-26} {1}" -f $ep.name, $m) -ForegroundColor Yellow
  }
}

Write-Host "`nDone. Open http://localhost:4000 and sign in to watch them." -ForegroundColor Cyan
