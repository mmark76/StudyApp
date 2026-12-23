param(
    [Parameter(Mandatory = $true)][string]$SourceRef,
    [Parameter(Mandatory = $true)][string]$PackageZip,
    [Parameter(Mandatory = $true)][string]$ChecksumFile,
    [Parameter(Mandatory = $true)][string]$OutputDirectory
)
$ErrorActionPreference = 'Stop'
& "$PSScriptRoot/Build-Installer.ps1" -SourceRef $SourceRef -PackageZip $PackageZip -ChecksumFile $ChecksumFile -OutputDirectory $OutputDirectory
$repo = Split-Path -Parent $PSScriptRoot
$version = (& git -C $repo show ('{0}:VERSION' -f $SourceRef)).Trim()
$exeName = "StudyApp-Local-Windows-Setup-v$version.exe"
$exe = Join-Path $OutputDirectory $exeName
$zipName = "StudyApp-Local-Windows-Stable-v$version.zip"
$testRoot = Join-Path $OutputDirectory ('verify-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testRoot | Out-Null

function Invoke-Setup([string]$binary, [string]$arguments) {
    $process = Start-Process -FilePath $binary -ArgumentList $arguments -PassThru
    try {
        if (-not $process.WaitForExit(60000)) {
            $process.Kill()
            throw 'Compiled installer verification timed out.'
        }
        return $process.ExitCode
    } finally { $process.Dispose() }
}

function Assert-EqualFile([string]$expected, [string]$actual) {
    if (-not (Test-Path -LiteralPath $actual -PathType Leaf)) { throw "Missing installed file: $actual" }
    if ((Get-FileHash -LiteralPath $expected -Algorithm SHA256).Hash -cne (Get-FileHash -LiteralPath $actual -Algorithm SHA256).Hash) {
        throw "Installed bytes differ: $actual"
    }
}

function New-Parent([string]$name) {
    $parent = Join-Path $testRoot $name
    New-Item -ItemType Directory -Path (Join-Path $parent 'StudyApp/Chat History') -Force | Out-Null
    New-Item -ItemType Directory -Path (Join-Path $parent 'StudyApp/Data') -Force | Out-Null
    [IO.File]::WriteAllText((Join-Path $parent 'StudyApp/Chat History/history.txt'), 'history stays')
    [IO.File]::WriteAllText((Join-Path $parent 'StudyApp/Data/notes.txt'), 'notes stay')
    return $parent
}

function Assert-Siblings([string]$parent) {
    if ((Get-Content -LiteralPath (Join-Path $parent 'StudyApp/Chat History/history.txt') -Raw) -cne 'history stays' -or
        (Get-Content -LiteralPath (Join-Path $parent 'StudyApp/Data/notes.txt') -Raw) -cne 'notes stay') {
        throw 'Setup damaged sibling data.'
    }
}

try {
    if ((Invoke-Setup $exe '--verify-ui') -ne 0) { throw 'Bilingual installer UI creation failed.' }
    $parent = New-Parent 'verification Documents with spaces'
    if ((Invoke-Setup $exe ('--verify-dir "{0}"' -f $parent)) -ne 0) { throw 'First installation failed.' }
    $target = Join-Path $parent 'StudyApp/App'
    $archiveCheck = Join-Path $testRoot 'archive-check'
    Expand-Archive -LiteralPath $PackageZip -DestinationPath $archiveCheck
    $archiveTarget = Join-Path $archiveCheck 'StudyApp-Local-Windows'
    $expected = @(Get-ChildItem -LiteralPath $archiveTarget -File -Recurse -Force)
    $installed = @(Get-ChildItem -LiteralPath $target -File -Recurse -Force)
    if ($expected.Count -eq 0 -or $expected.Count -ne $installed.Count) { throw 'Unexpected installer file count.' }
    foreach ($file in $expected) {
        $relative = $file.FullName.Substring($archiveTarget.Length + 1)
        Assert-EqualFile $file.FullName (Join-Path $target $relative)
    }
    $metadata = Get-Content -LiteralPath (Join-Path $target 'RELEASE.txt')
    if ($metadata -cnotcontains "version=$version" -or $metadata -cnotcontains "source_sha=$SourceRef") { throw 'Installed release version or reviewed source differs.' }
    Assert-Siblings $parent
    $marker = Join-Path $target 'personal.txt'
    [IO.File]::WriteAllText($marker, 'keep')
    if ((Invoke-Setup $exe ('--verify-dir "{0}"' -f $parent)) -eq 0) { throw 'Setup overwrote an existing installation.' }
    if ((Get-Content -LiteralPath $marker -Raw) -cne 'keep') { throw 'Setup damaged existing app files.' }
    Assert-Siblings $parent

    # A StudyApp root that redirects outside the chosen directory is not allowed.
    $junctionParent = Join-Path $testRoot 'junction parent'
    $outside = Join-Path $testRoot 'junction target'
    New-Item -ItemType Directory -Path $junctionParent,$outside | Out-Null
    $junction = Join-Path $junctionParent 'StudyApp'
    New-Item -ItemType Junction -Path $junction -Target $outside | Out-Null
    try {
        if ((Invoke-Setup $exe ('--verify-dir "{0}"' -f $junctionParent)) -eq 0) { throw 'Setup followed a product-folder junction.' }
        if (Test-Path -LiteralPath (Join-Path $outside 'App')) { throw 'Setup wrote through a junction.' }
    } finally {
        # Remove the junction itself, never recursively delete its target.
        [IO.Directory]::Delete($junction)
    }

    # Compile a synthetic corrupt archive with its own matching hash to exercise
    # extraction validation independently of the payload-integrity check.
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    Add-Type -AssemblyName System.IO.Compression
    foreach ($case in @('traversal', 'duplicate', 'incomplete')) {
        $fixture = Join-Path $testRoot $case
        New-Item -ItemType Directory -Path $fixture | Out-Null
        $bad = Join-Path $fixture $zipName
        $archive = [IO.Compression.ZipFile]::Open($bad, [IO.Compression.ZipArchiveMode]::Create)
        try {
            $entries = switch ($case) {
                'traversal' { @('StudyApp-Local-Windows/../outside.txt') }
                'duplicate' { @('StudyApp-Local-Windows/Readme.txt','StudyApp-Local-Windows/README.TXT') }
                'incomplete' { @('StudyApp-Local-Windows/README.txt') }
            }
            foreach ($entryName in $entries) {
                $entry = $archive.CreateEntry($entryName)
                $writer = [IO.StreamWriter]::new($entry.Open())
                try { $writer.Write('fixture') } finally { $writer.Dispose() }
            }
        } finally { $archive.Dispose() }
        $digest = (Get-FileHash -LiteralPath $bad -Algorithm SHA256).Hash.ToLowerInvariant()
        $badSum = "$bad.sha256"
        [IO.File]::WriteAllText($badSum, "$digest  $zipName" + [char]10, [Text.Encoding]::ASCII)
        & "$PSScriptRoot/Build-Installer.ps1" -SourceRef $SourceRef -PackageZip $bad -ChecksumFile $badSum -OutputDirectory $fixture
        $badParent = New-Parent "fixture $case parent"
        if ((Invoke-Setup (Join-Path $fixture $exeName) ('--verify-dir "{0}"' -f $badParent)) -eq 0) { throw "Setup accepted $case." }
        if ((Test-Path -LiteralPath (Join-Path $badParent 'StudyApp/App')) -or
            (Test-Path -LiteralPath (Join-Path $badParent 'StudyApp/outside.txt')) -or
            @(Get-ChildItem -LiteralPath (Join-Path $badParent 'StudyApp') -Force -Filter '.studyapp-install-*').Count -ne 0) {
            throw "Failed setup left an installation or staging files: $case."
        }
        Assert-Siblings $badParent
    }
    $digest = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash.ToLowerInvariant()
    if ((Get-Content -LiteralPath "$exe.sha256" -Raw) -cne ("$digest  $exeName" + [char]10)) { throw 'Installer digest mismatch.' }
    Write-Host "Verified exact installed bytes, safe refusals, both UI languages, and installer SHA-256 ($digest)."
} finally {
    Remove-Item -LiteralPath $testRoot -Recurse -Force
}
