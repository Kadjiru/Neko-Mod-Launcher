param([string]$NodeExe)
$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path -LiteralPath (Split-Path -Parent $PSScriptRoot)).Path
if (-not $NodeExe) { $NodeExe = (Get-Command node.exe -ErrorAction Stop).Source }
$NodeExe = (Resolve-Path -LiteralPath $NodeExe).Path
$version = (Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $projectRoot 'package.json') | ConvertFrom-Json).version
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $csc)) { throw 'The .NET Framework C# compiler is required.' }
$buildRoot = Join-Path $projectRoot ('.build\setup-' + [Guid]::NewGuid().ToString('N'))
$payloadRoot = Join-Path $buildRoot 'payload'
$distRoot = Join-Path $projectRoot 'dist'
New-Item -ItemType Directory -Path $payloadRoot,$distRoot -Force | Out-Null
$references = @('/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/reference:System.Web.Extensions.dll','/reference:System.IO.Compression.dll','/reference:System.IO.Compression.FileSystem.dll')
$common = @('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001')
& $csc /nologo /target:exe /codepage:65001 "/out:$buildRoot\IconBuilder.exe" /reference:System.Drawing.dll (Join-Path $projectRoot 'scripts\IconBuilder.cs')
if ($LASTEXITCODE -ne 0) { throw 'Icon tool compilation failed.' }
& "$buildRoot\IconBuilder.exe" (Join-Path $projectRoot 'public\app-icon.png') (Join-Path $projectRoot 'public\app-icon.ico')
if ($LASTEXITCODE -ne 0) { throw 'Icon generation failed.' }
$common += "/win32icon:$projectRoot\public\app-icon.ico"
& $csc @common @references "/out:$payloadRoot\Neko.exe" (Join-Path $projectRoot 'launcher\Launcher.cs')
if ($LASTEXITCODE -ne 0) { throw 'Launcher compilation failed.' }
& $csc @common @references "/out:$payloadRoot\Uninstall.exe" "/win32manifest:$projectRoot\installer\app.manifest" (Join-Path $projectRoot 'installer\InstallerCore.cs') (Join-Path $projectRoot 'installer\WindowsIntegration.cs') (Join-Path $projectRoot 'installer\Uninstall.cs')
if ($LASTEXITCODE -ne 0) { throw 'Uninstaller compilation failed.' }
& $csc /nologo /target:exe /platform:x64 /optimize+ /codepage:65001 "/out:$payloadRoot\Neko.Secrets.exe" /reference:System.Security.dll (Join-Path $projectRoot 'launcher\Secrets.cs')
if ($LASTEXITCODE -ne 0) { throw 'Credential bridge compilation failed.' }
foreach ($directory in @('src','public')) { Copy-Item -LiteralPath (Join-Path $projectRoot $directory) -Destination $payloadRoot -Recurse }
foreach ($file in @('package.json','README.md','CONCEPT.md','VALIDATION.md')) { Copy-Item -LiteralPath (Join-Path $projectRoot $file) -Destination $payloadRoot }
New-Item -ItemType Directory -Path (Join-Path $payloadRoot 'runtime') -Force | Out-Null
Copy-Item -LiteralPath $NodeExe -Destination (Join-Path $payloadRoot 'runtime\node.exe')
Copy-Item -LiteralPath (Join-Path $projectRoot 'third-party\NODE-LICENSE.txt') -Destination (Join-Path $payloadRoot 'runtime\LICENSE.txt')
$runtimeVersion = (& $NodeExe --version).Trim()
if ($runtimeVersion -ne 'v24.22.3') { throw 'Use Node.js v24.22.3 to match the bundled third-party license.' }
@{ version = $runtimeVersion; sha256 = (Get-FileHash -LiteralPath $NodeExe -Algorithm SHA256).Hash.ToLowerInvariant(); license_source = 'https://github.com/nodejs/node/blob/v24.22.3/LICENSE' } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $payloadRoot 'runtime\runtime.json') -Encoding UTF8
$files = @(Get-ChildItem -LiteralPath $payloadRoot -File -Recurse | Sort-Object FullName | ForEach-Object {
    if ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Payload links are forbidden.' }
    @{ path = $_.FullName.Substring($payloadRoot.Length + 1).Replace('\','/'); size = $_.Length; sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() }
})
$manifest = @{ schema = 1; productId = '5439668a-c8ee-45eb-9b90-9402c1133097'; version = $version; files = $files }
$manifestPath = Join-Path $buildRoot 'payload.json'
$manifest | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $manifestPath -Encoding UTF8
Add-Type -AssemblyName System.IO.Compression.FileSystem
$payloadZip = Join-Path $buildRoot 'payload.zip'
[IO.Compression.ZipFile]::CreateFromDirectory($payloadRoot,$payloadZip,[IO.Compression.CompressionLevel]::Optimal,$false)
$setupPath = Join-Path $distRoot "Neko-Mod-Launcher-Setup-$version-x64.exe"
& $csc @common @references "/out:$setupPath" "/win32manifest:$projectRoot\installer\app.manifest" "/resource:$payloadZip,Neko.Payload.zip" "/resource:$manifestPath,Neko.Payload.json" (Join-Path $projectRoot 'installer\InstallerCore.cs') (Join-Path $projectRoot 'installer\WindowsIntegration.cs') (Join-Path $projectRoot 'installer\Setup.cs')
if ($LASTEXITCODE -ne 0) { throw 'Setup compilation failed.' }
$hash = (Get-FileHash -LiteralPath $setupPath -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $([IO.Path]::GetFileName($setupPath))" | Set-Content -LiteralPath "$setupPath.sha256" -Encoding ASCII
@{ schema = 1; repository = 'Kadjiru/Neko-Mod-Launcher'; version = $version; filename = [IO.Path]::GetFileName($setupPath); sha256 = $hash; bytes = (Get-Item -LiteralPath $setupPath).Length } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $distRoot 'update.json') -Encoding UTF8
@{ setup = $setupPath; sha256 = $hash; bytes = (Get-Item -LiteralPath $setupPath).Length; manifest = $manifestPath; payload = $payloadZip; runtime = $runtimeVersion; files = $files.Count } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $distRoot 'installer-build.json') -Encoding UTF8
Get-Content -Raw -LiteralPath (Join-Path $distRoot 'installer-build.json') -Encoding UTF8
