param(
    [string]$Exe = (Join-Path $PSScriptRoot 'MGCode.exe')
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path $Exe)) { throw "MGCode.exe not found: $Exe" }
$exePath = (Resolve-Path $Exe).Path
$progId = 'MGCode.mgproj'

New-Item -Path "HKCU:\Software\Classes\$progId" -Force | Out-Null
Set-Item -Path "HKCU:\Software\Classes\$progId" -Value 'MGCode Project'
New-Item -Path "HKCU:\Software\Classes\$progId\DefaultIcon" -Force | Out-Null
Set-Item -Path "HKCU:\Software\Classes\$progId\DefaultIcon" -Value "$exePath,0"
New-Item -Path "HKCU:\Software\Classes\$progId\shell\open\command" -Force | Out-Null
Set-Item -Path "HKCU:\Software\Classes\$progId\shell\open\command" -Value "`"$exePath`" `"%1`""
New-Item -Path 'HKCU:\Software\Classes\.mgproj' -Force | Out-Null
Set-Item -Path 'HKCU:\Software\Classes\.mgproj' -Value $progId
Write-Host "Registered .mgproj -> $exePath"
Write-Host "Double-click a .mgproj file to open it in MGCode."
