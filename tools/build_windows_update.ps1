# Snapvere by Brendigo
# Build a distinct current-user NSIS upgrade-only executable with the exact Setup payload.
param(
    [Parameter(Mandatory=$true)][string]$Setup,
    [Parameter(Mandatory=$true)][string]$Output,
    [Parameter(Mandatory=$true)][string]$Version
)
$ErrorActionPreference = 'Stop'
if ($Version -notmatch '^(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})$' -or
    @($Version.Split('.') | Where-Object { [int]$_ -gt 65535 }).Count -ne 0) {
    throw 'Invalid Windows update version'
}
$setupPath = (Resolve-Path -LiteralPath $Setup).Path
$outPath = [IO.Path]::GetFullPath($Output)
if ((Split-Path $outPath -Leaf) -cne 'Snapvere-Update.exe' -or (Test-Path -LiteralPath $outPath)) {
    throw 'Choose a new Snapvere-Update.exe output'
}
if ((Get-Item -LiteralPath $setupPath).Length -lt 1000000) { throw 'Invalid Setup payload' }
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio/Installer/vswhere.exe'
$vs = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if ($LASTEXITCODE -ne 0 -or !$vs) { throw 'MSVC not available' }
$vcvars = Join-Path $vs 'VC/Auxiliary/Build/vcvars64.bat'
$root = Split-Path -Parent $PSScriptRoot
$work = Join-Path ([IO.Path]::GetTempPath()) ('snapvere-update-build-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
try {
    Copy-Item -LiteralPath (Join-Path $root 'tools/native/windows_manual_update.c') -Destination (Join-Path $work 'windows_manual_update.c')
    Copy-Item -LiteralPath (Join-Path $root 'tools/native/windows_update_process.h') -Destination (Join-Path $work 'windows_update_process.h')
    Copy-Item -LiteralPath (Join-Path $root 'tools/native/windows_update_receipt.h') -Destination (Join-Path $work 'windows_update_receipt.h')
    Copy-Item -LiteralPath (Join-Path $root 'tools/native/windows_update_process_test.c') -Destination (Join-Path $work 'windows_update_process_test.c')
    Copy-Item -LiteralPath (Join-Path $root 'apps/desktop/src-tauri/icons/icon.ico') -Destination (Join-Path $work 'icon.ico')
    Copy-Item -LiteralPath $setupPath -Destination (Join-Path $work 'payload.exe')
    if ((Get-FileHash -LiteralPath $setupPath).Hash -cne (Get-FileHash -LiteralPath (Join-Path $work 'payload.exe')).Hash) {
        throw 'Setup payload copy mismatch'
    }
    $numbers = $Version.Replace('.', ',') + ',0'
    ('#define SNAPVERE_TARGET_VERSION L"' + $Version + '"') | Set-Content -LiteralPath (Join-Path $work 'update_version.h') -Encoding ascii
    @"
#include <windows.h>
201 RCDATA "payload.exe"
32512 ICON "icon.ico"
1 VERSIONINFO
FILEVERSION $numbers
PRODUCTVERSION $numbers
BEGIN
 BLOCK "StringFileInfo"
 BEGIN
  BLOCK "040904b0"
  BEGIN
   VALUE "ProductName", "Snapvere by Brendigo"
   VALUE "FileDescription", "Snapvere Update"
   VALUE "CompanyName", "Brendigo"
   VALUE "ProductVersion", "$Version"
   VALUE "FileVersion", "$Version"
  END
 END
 BLOCK "VarFileInfo"
 BEGIN
  VALUE "Translation", 0x409, 1200
 END
END
"@ | Set-Content -LiteralPath (Join-Path $work 'update.rc') -Encoding ascii
    @"
@echo off
call "$vcvars" >nul
if errorlevel 1 exit /b 1
cl /nologo /W4 /WX /O2 /DUNICODE /D_UNICODE windows_update_process_test.c /Fe:process-test.exe /link bcrypt.lib
if errorlevel 1 exit /b 1
process-test.exe
if errorlevel 1 exit /b 1
rc /nologo update.rc
if errorlevel 1 exit /b 1
cl /nologo /W4 /WX /O2 /DUNICODE /D_UNICODE windows_manual_update.c update.res /Fe:Snapvere-Update.exe /link /SUBSYSTEM:WINDOWS /MANIFESTUAC:"level='asInvoker' uiAccess='false'" advapi32.lib version.lib ole32.lib user32.lib shell32.lib bcrypt.lib
exit /b %errorlevel%
"@ | Set-Content -LiteralPath (Join-Path $work 'compile.cmd') -Encoding ascii
    # Use explicit child working directories; PowerShell's native current
    # directory must never remain inside the temporary tree during cleanup.
    $compiler = Start-Process -FilePath $env:ComSpec -ArgumentList '/d','/c','compile.cmd' -WorkingDirectory $work -NoNewWindow -Wait -PassThru
    try {
        if ($compiler.ExitCode -ne 0) { throw 'Native update build failed' }
    } finally { $compiler.Dispose() }
    $built = Get-Item -LiteralPath (Join-Path $work 'Snapvere-Update.exe')
    if ($built.VersionInfo.ProductVersion -ne $Version -or $built.Length -le (Get-Item -LiteralPath (Join-Path $work 'payload.exe')).Length) {
        throw 'Invalid update package'
    }
    $check = Start-Process -FilePath $built.FullName -ArgumentList '--check' -WorkingDirectory $root -Wait -PassThru
    try {
        if ($check.ExitCode -notin @(0,10,11)) { throw 'Update eligibility probe failed' }
    } finally { $check.Dispose() }
    $invalid = Start-Process -FilePath $built.FullName -ArgumentList '--arbitrary-path' -WorkingDirectory $root -Wait -PassThru
    try {
        if ($invalid.ExitCode -ne 12) { throw 'Unexpected updater argument accepted' }
    } finally { $invalid.Dispose() }
    Copy-Item -LiteralPath $built.FullName -Destination $outPath
} finally {
    # Windows can briefly retain handles after a child exits. Retry boundedly
    # without suppressing a persistent cleanup error or a failed build.
    for ($attempt = 0; $attempt -lt 6; $attempt++) {
        try {
            Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction Stop
            break
        } catch {
            if (!(Test-Path -LiteralPath $work)) { break }
            if ($attempt -eq 5) { throw }
            Start-Sleep -Milliseconds (250 * ($attempt + 1))
        }
    }
}
Get-FileHash -LiteralPath $outPath -Algorithm SHA256
