param(
    [string]$TargetTriple = ""
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
$OutDir = Join-Path $ProjectRoot "sellora\src-tauri\binaries"

if ([string]::IsNullOrWhiteSpace($TargetTriple)) {
    $Arch = $env:PROCESSOR_ARCHITECTURE
    switch ($Arch) {
        "AMD64" { $TargetTriple = "x86_64-pc-windows-msvc" }
        "ARM64" { $TargetTriple = "aarch64-pc-windows-msvc" }
        default { throw "Unsupported Windows architecture: $Arch" }
    }
}

$BinName = "sellora-api"

if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
    throw "Error: 'uv' is not installed."
}

Write-Host "Building Python sidecar ($BinName.exe for $TargetTriple)..."
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$BinOutDir = Join-Path $OutDir $BinName
if (Test-Path $BinOutDir) {
    Remove-Item -Recurse -Force $BinOutDir
}

Push-Location $ScriptDir
try {
    uv sync --group build
    uv run --group build pyinstaller `
        --noconfirm `
        --clean `
        --onedir `
        --noconsole `
        --name $BinName `
        --paths $ScriptDir `
        --distpath $OutDir `
        --workpath (Join-Path $ScriptDir "build\pyinstaller") `
        --specpath (Join-Path $ScriptDir "build") `
        --exclude-module watchfiles `
        --exclude-module pytest `
        --exclude-module ruff `
        --exclude-module tkinter `
        --exclude-module _tkinter `
        --exclude-module matplotlib `
        --exclude-module IPython `
        --hidden-import uvicorn.logging `
        --hidden-import uvicorn.loops.auto `
        --hidden-import uvicorn.protocols.http.auto `
        --hidden-import uvicorn.lifespan.on `
        (Join-Path $ScriptDir "main.py")
}
finally {
    Pop-Location
}

Write-Host "Sidecar built at: $(Join-Path $BinOutDir "$BinName.exe")"
