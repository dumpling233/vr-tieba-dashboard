# Local daily fallback script: collects Bilibili live fans-medal snapshots via local Windows proxy,
# recomputes constellation & 5x5 medal overlap JSONs, and pushes ONLY fans_data/ to GitHub Pages.
param(
    [switch]$RecomputeOnly,
    [int]$Concurrency = 3,
    [int]$MaxStreamers = 0,
    [string]$Date = "",
    [switch]$NoPush,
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
}
$env:PYTHONIOENCODING = "utf-8"

$argsList = @("-u", "scripts\update_fans.py", "--proxy", "--concurrency", "$Concurrency")
if ($RecomputeOnly) { $argsList += "--recompute-only" }
if ($MaxStreamers -gt 0) { $argsList += @("--max-streamers", "$MaxStreamers") }
if ($Date) { $argsList += @("--date", $Date) }

& $PythonExe @argsList
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if ($NoPush) {
    Write-Output "NoPush set; skipping git commit and push."
    exit 0
}

git add -A fans_data/
$diff = git diff --cached --name-only
if ($diff) {
    $ts = Get-Date -Format "yyyy-MM-dd HH:mm"
    git commit -m "chore(fans): local update fans constellation ($ts UTC+8)"
    git pull --rebase
    git push
    Write-Output "Pushed updated fans_data/ to GitHub Pages."
} else {
    Write-Output "No fans_data changes."
}
