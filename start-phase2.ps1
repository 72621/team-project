param([switch]$Setup,[switch]$Models,[switch]$Build,[switch]$Check,[int]$Port=8765,[string]$TeamAddress="")
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not $env:DEEPSEEK_API_KEY) {
    $env:DEEPSEEK_API_KEY = [Environment]::GetEnvironmentVariable('DEEPSEEK_API_KEY','User')
    if (-not $env:DEEPSEEK_API_KEY) {
        $env:DEEPSEEK_API_KEY = [Environment]::GetEnvironmentVariable('DEEPSEEK_API_KEY','Machine')
    }
}
$python = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
function Invoke-PhaseTool([string]$program,[string[]]$arguments) {
    & $program @arguments
    if ($LASTEXITCODE -ne 0) { throw "$program failed ($LASTEXITCODE)" }
}
if ($Setup) {
    if (-not (Test-Path $python)) { Invoke-PhaseTool 'python' @('-m','venv','.venv') }
    Invoke-PhaseTool $python @('-m','pip','install','-r','backend/requirements.txt')
    Invoke-PhaseTool 'npm.cmd' @('--prefix','web','ci','--no-audit','--no-fund')
}
if (-not (Test-Path $python)) { throw 'Run .\start-phase2.ps1 -Setup first.' }
if ($Models) {
    Invoke-PhaseTool $python @('-m','pip','install','llama-cpp-python==0.3.19','--only-binary=:all:','--extra-index-url','https://abetlen.github.io/llama-cpp-python/whl/cpu')
    Invoke-PhaseTool $python @('desktop/models.py')
}
if ($Setup -or $Build -or $Check -or -not (Test-Path 'web/dist/index.html')) {
    Invoke-PhaseTool 'npm.cmd' @('--prefix','web','run','build')
}
if ($Check) {
    Invoke-PhaseTool $python @('-X','utf8','-m','unittest','backend.test_phase2','backend.test_team','backend.test_coverage29')
    Push-Location web
    try { Invoke-PhaseTool 'node' @('--test') } finally { Pop-Location }
    return
}
Write-Host "Open http://127.0.0.1:$Port/ (Ctrl+C to stop)"
$guest = $null
$previous = $env:BZT_TEAM_URL
try {
    $env:BZT_TEAM_URL = ''
    if ($TeamAddress) {
        $ip = [ipaddress]::Parse($TeamAddress)
        if ($ip.ToString() -ne $TeamAddress -or $TeamAddress -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)') { throw 'Use the private IPv4 address of this computer.' }
        $guestPort = $Port + 1
        $guest = Start-Process -WindowStyle Hidden -WorkingDirectory $PSScriptRoot -FilePath $python -ArgumentList @('-X','utf8','-m','backend.team',$TeamAddress,"$guestPort") -PassThru
        Start-Sleep -Seconds 2
        if ($guest.HasExited) { throw 'Guest server failed. Check the address and port.' }
        $env:BZT_TEAM_URL = "http://${TeamAddress}:$guestPort"
        Write-Host "Room guests only: $env:BZT_TEAM_URL (trusted LAN, synthetic documents only)"
    }
    Invoke-PhaseTool $python @('-X','utf8','-m','uvicorn','backend.app:app','--no-proxy-headers','--host','127.0.0.1','--port',"$Port")
} finally {
    if ($guest -and !$guest.HasExited) { $guest.Kill() }
    $env:BZT_TEAM_URL = $previous
}
