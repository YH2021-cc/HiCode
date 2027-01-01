param([switch]$Verify,[switch]$Run,[switch]$Portable)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
    node native/engine.mjs
    if ($LASTEXITCODE) {throw 'Failed to build project service'}
    if ($Verify) {
        pwsh -NoProfile -File "$PSScriptRoot/gnu.ps1" test --locked -j 6 '--' --include-ignored
        if ($LASTEXITCODE) {throw 'Rust integration tests failed'}
        node native/audit-packages.mjs
        if ($LASTEXITCODE) {throw 'Offline package tests failed'}
        node native/audit.mjs
        if ($LASTEXITCODE) {throw 'Project service matrix failed'}
    }
    pwsh -NoProfile -File "$PSScriptRoot/gnu.ps1" build --locked -j 6
    if ($LASTEXITCODE) {throw 'GPUI build failed'}
    $exe = Join-Path $PSScriptRoot 'target/debug/hicode-gpui.exe'
    Write-Output $exe
    if ($Verify) {
        $env:HICODE_NODE_RUNTIME = (Get-Command node.exe).Source
        pwsh -NoProfile -File "$PSScriptRoot/gnu.ps1" run --locked --example portable '--' --audit
        if ($LASTEXITCODE) {throw 'Offline update tests failed'}
    }
    if ($Portable) {
        $env:HICODE_NODE_RUNTIME = (Get-Command node.exe).Source
        pwsh -NoProfile -File "$PSScriptRoot/gnu.ps1" run --locked --example portable
        if ($LASTEXITCODE) {throw 'Portable build failed'}
    }
    if ($Run) { & $exe }
} finally {
    Pop-Location
}
