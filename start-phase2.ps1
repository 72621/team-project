param([switch]$Setup,[switch]$Models,[switch]$Build,[switch]$Check,[int]$Port=8765)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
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
    Invoke-PhaseTool $python @('-X','utf8','-m','unittest','backend.test_phase2')
    Push-Location web
    try { Invoke-PhaseTool 'node' @('--test') } finally { Pop-Location }
    return
}
Write-Host "Open http://127.0.0.1:$Port/ (Ctrl+C to stop)"
Invoke-PhaseTool $python @('-X','utf8','-m','uvicorn','backend.app:app','--host','127.0.0.1','--port',"$Port")
