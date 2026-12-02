$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $projectRoot
try {
    New-Item -ItemType Directory -Path 'dist' -Force | Out-Null
    $items = @('Neko.exe', 'Start-Neko.cmd', 'package.json', 'README.md', 'CONCEPT.md', 'VALIDATION.md', 'src', 'public', 'launcher', 'tests', 'scripts')
    Compress-Archive -LiteralPath $items -DestinationPath 'dist\Neko-Mod-Launcher-0.1.0.zip' -Force
    Get-FileHash -LiteralPath 'dist\Neko-Mod-Launcher-0.1.0.zip' -Algorithm SHA256
}
finally {
    Pop-Location
}
