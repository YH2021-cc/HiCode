param(
    [string]$Bin = ".audit/stm32f103zet6-hw.bin",
    [string]$Cli = "C:\Program Files (x86)\STMicroelectronics\STM32 ST-LINK Utility\ST-LINK Utility\ST-LINK_CLI.exe"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$binPath = Join-Path $root $Bin

if (-not (Test-Path $Cli)) { throw "ST-LINK_CLI not found: $Cli" }
if (-not (Test-Path $binPath)) { throw "firmware not found: $binPath (run the gen/build step first)" }

& $Cli -List
if ($LASTEXITCODE -ne 0) {
    throw "No ST-LINK detected. Connect SWDIO/SWCLK/GND/3V3, then rerun this script."
}

& $Cli -c SWD UR -P $binPath 0x08000000 -V after_programming -Rst -Run
if ($LASTEXITCODE -ne 0) { throw "flash failed with exit code $LASTEXITCODE" }

Write-Host "Flashed $binPath"
Write-Host "Expected: PB0 toggles; USART1 PA9/PA10 115200 8N1 prints 'MGCode STM32F103ZET6 OK'."
