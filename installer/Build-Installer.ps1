param(
    [Parameter(Mandatory = $true)][string]$SourceRef,
    [Parameter(Mandatory = $true)][string]$PackageZip,
    [Parameter(Mandatory = $true)][string]$ChecksumFile,
    [Parameter(Mandatory = $true)][string]$OutputDirectory
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$head = (& git -C $repo rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or $SourceRef -cnotmatch '^[0-9a-f]{40}$' -or $head -cne $SourceRef) {
    throw 'Installers must be built from the exact selected checkout.'
}
foreach ($name in @('Setup.cs', 'Setup.manifest', 'Build-Installer.ps1', 'Verify-Installer.ps1')) {
    $committed = (& git -C $repo rev-parse ('{0}:installer/{1}' -f $SourceRef,$name)).Trim()
    if ($LASTEXITCODE -ne 0) { throw "Installer source not found in $SourceRef." }
    $working = (& git -C $repo hash-object "--path=installer/$name" (Join-Path $PSScriptRoot $name)).Trim()
    if ($LASTEXITCODE -ne 0 -or $committed -cne $working) { throw "Installer source differs from $SourceRef ($name)." }
}
$version = (& git -C $repo show ('{0}:VERSION' -f $SourceRef)).Trim()
if ($LASTEXITCODE -ne 0 -or $version -cnotmatch '^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$') {
    throw 'Invalid reviewed version.'
}
$zip = (Get-Item -LiteralPath $PackageZip).FullName
$name = Split-Path -Leaf $zip
if ($name -cne "StudyApp-Local-Windows-Stable-v$version.zip") { throw 'Unexpected Windows ZIP name.' }
if ((Get-Item -LiteralPath $zip).Length -gt 64MB) { throw 'Windows ZIP exceeds update package size limit.' }
$digest = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
$checksum = (Get-Content -LiteralPath $ChecksumFile -Raw).Trim()
if ($checksum -cne "$digest  $name") { throw 'Windows ZIP checksum does not match the reviewed asset.' }
$out = [IO.Path]::GetFullPath($OutputDirectory)
if (-not (Test-Path -LiteralPath $out -PathType Container)) { throw 'Output directory must already exist.' }
$exeName = "StudyApp-Local-Windows-Setup-v$version.exe"
$exe = Join-Path $out $exeName
$sums = "$exe.sha256"
if ((Test-Path -LiteralPath $exe) -or (Test-Path -LiteralPath $sums)) { throw 'Installer files already exist.' }
$stage = Join-Path $out ('studyapp-setup-build-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage | Out-Null
try {
    $hashFile = Join-Path $stage 'payload.sha256'
    [IO.File]::WriteAllText($hashFile, $digest, [Text.Encoding]::ASCII)
    $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
    if (-not (Test-Path -LiteralPath $csc -PathType Leaf)) { throw 'The Windows .NET Framework compiler is unavailable.' }
    & $csc /nologo /target:winexe /codepage:65001 "/out:$exe" '/reference:System.Windows.Forms.dll' '/reference:System.Drawing.dll' '/reference:System.IO.Compression.dll' "/win32manifest:$(Join-Path $PSScriptRoot 'Setup.manifest')" "/resource:$zip,studyapp.payload" "/resource:$hashFile,studyapp.sha256" (Join-Path $PSScriptRoot 'Setup.cs')
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Could not compile installer.' }
    $exeHash = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText($sums, "$exeHash  $exeName" + [char]10, [Text.Encoding]::ASCII)
    Write-Host "Built installer $exeName at $SourceRef ($exeHash)"
} finally {
    Remove-Item -LiteralPath $stage -Recurse -Force
}
