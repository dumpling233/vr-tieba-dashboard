# Local fallback script: runs incremental sync via local Windows proxy and pushes updated data to GitHub Pages.
param(
    [switch]$Full,
    [string]$PythonExe = "C:\Users\44103\.gemini\antigravity\brain\cc4c9ea3-0333-4b24-8880-ea13ee0aa4d4\scratch\.venv\Scripts\python.exe"
)

$ErrorActionPreference = "Stop"
$RepoDir = Split-Path -Parent $PSScriptRoot
Set-Location $RepoDir

# Honor Windows system proxy if enabled
$reg = Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue
if ($reg -and $reg.ProxyEnable -eq 1 -and $reg.ProxyServer) {
    $proxyUrl = if ($reg.ProxyServer -match '^https?://') { $reg.ProxyServer } else { "http://$($reg.ProxyServer)" }
    $env:HTTPS_PROXY = $proxyUrl
    $env:HTTP_PROXY = $proxyUrl
    $env:TIEBA_USE_PROXY = "1"
}
$env:PYTHONIOENCODING = "utf-8"

$argsList = @("-u", "scripts\update_data.py", "--proxy")
if ($Full) { $argsList += "--full" }

& $PythonExe @argsList
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

git add data.json users_all.json avatars.json streamer_avatars.json vr_dhi_rankings.csv vr_uai_users.csv
$diff = git diff --cached --name-only
if ($diff) {
    $ts = Get-Date -Format "yyyy-MM-dd HH:mm"
    git commit -m "chore(data): local update VR-DHI ($ts UTC+8)"
    git push
    gh release upload cache-latest cache\thread_store.json.gz --clobber 2>$null
    Write-Output "Pushed updated data to GitHub Pages."
} else {
    Write-Output "No data changes."
}
