# Sample the test process named by ui_audit.rs, never a regular HiCode session.
param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference='Stop'
$pidFile=Join-Path $Directory 'pid'
$deadline=(Get-Date).AddMinutes(2)
while (!(Test-Path -LiteralPath $pidFile)) {
    if ((Get-Date) -gt $deadline) { throw 'Timed out waiting for the GPUI audit process' }
    Start-Sleep -Seconds 1
}
$hostId=[int](Get-Content -LiteralPath $pidFile)
$app=Get-Process -Id $hostId
$command=(Get-CimInstance Win32_Process -Filter "ProcessId=$hostId").CommandLine
if ($command -notmatch '--ui-audit') { throw 'Expected a GPUI audit session' }
$engine=$null
for ($i=0; $i -lt 20 -and !$engine; $i++) {
    $child=Get-CimInstance Win32_Process -Filter "Name='node.exe' AND ParentProcessId=$hostId" |
        Where-Object { $_.CommandLine -match 'engine\.cjs' } | Select-Object -First 1
    if ($child) { $engine=Get-Process -Id $child.ProcessId }
    else { Start-Sleep -Milliseconds 500 }
}
if (!$engine) { throw 'Engine process not found' }
$file=Join-Path $Directory 'resources.csv'
if (Test-Path -LiteralPath $file) { throw 'A resource trace already exists here' }
$watch=[Diagnostics.Stopwatch]::StartNew()
while (!$app.HasExited) {
    $app.Refresh()
    $engine.Refresh()
    if ($engine.HasExited) {
        if (!$app.WaitForExit(3000)) { throw 'Engine terminated during the run' }
        break
    }
    try {
        [pscustomobject]@{
            seconds=[int]$watch.Elapsed.TotalSeconds
            rss=$app.WorkingSet64
            private=$app.PrivateMemorySize64
            handles=$app.HandleCount
            threads=$app.Threads.Count
            cpu=$app.CPU
            nodeRSS=$engine.WorkingSet64
            nodePrivate=$engine.PrivateMemorySize64
            nodeHandles=$engine.HandleCount
        } | Export-Csv -LiteralPath $file -NoTypeInformation -Append
    } catch {
        if (!$app.WaitForExit(3000)) { throw }
        break
    }
    Start-Sleep -Seconds 2
}
