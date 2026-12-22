$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$toolchain='+stable-x86_64-pc-windows-gnu'
$env:GPUI_SHADERS_DIR=Join-Path $PSScriptRoot 'target/shaders'
New-Item -ItemType Directory -Force $env:GPUI_SHADERS_DIR | Out-Null
if (!(Test-Path target/shaders/polychrome_sprite_ps.cso)) {
    cargo $toolchain fetch --locked --target x86_64-pc-windows-gnu
    if ($LASTEXITCODE) {exit $LASTEXITCODE}
    $shader=(Get-Item "$HOME/.cargo/registry/src/*/gpui_renderer_d3d11-0.3.0/src/shaders.hlsl" | Select-Object -First 1).FullName
    gcc shader.c -ld3dcompiler -o target/shaders/shader.exe
    if ($LASTEXITCODE) {exit $LASTEXITCODE}
    foreach($mod in 'quad','opaque_quad','shadow','path_tile','underline','monochrome_sprite','subpixel_sprite','polychrome_sprite'){
        foreach($phase in 'vertex','fragment'){
            $ext=if($phase -eq 'vertex'){'vs'}else{'ps'}
            & ./target/shaders/shader.exe $shader "$($mod)_$phase" "$($ext)_4_1" "target/shaders/$($mod)_$ext.cso"
            if ($LASTEXITCODE) {exit $LASTEXITCODE}
        }
    }
}
$env:RUSTFLAGS="-C link-self-contained=yes"
cargo $toolchain @args
exit $LASTEXITCODE

