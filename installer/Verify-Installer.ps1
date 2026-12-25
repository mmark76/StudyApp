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
    $desktop = Join-Path $testRoot 'fixture desktop with spaces'
    New-Item -ItemType Directory -Path $desktop | Out-Null
    if ((Invoke-Setup $exe ('--verify-install-shortcut "{0}" "{1}"' -f $parent,$desktop)) -ne 0) { throw 'First installation and desktop shortcut failed.' }
    $target = Join-Path $parent 'StudyApp/App'
    $link = Join-Path $desktop 'StudyApp.lnk'
    if (-not (Test-Path -LiteralPath $link -PathType Leaf)) { throw 'Desktop shortcut missing.' }
    $shell = New-Object -ComObject WScript.Shell
    try {
        $shortcut = $shell.CreateShortcut($link)
        if ($shortcut.TargetPath -ine (Join-Path $target 'Start StudyApp Local.bat') -or
            $shortcut.WorkingDirectory -ine $target -or $shortcut.Arguments) { throw 'Shortcut does not target the installed launcher.' }
        if ($shortcut.IconLocation.Replace(', ', ',') -ine ((Join-Path $target 'StudyApp Desktop.ico') + ',0')) { throw 'Shortcut does not use the packaged desktop icon.' }
    } finally {
        if ($shortcut) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shortcut) }
        [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shell)
    }
    $linkHash = (Get-FileHash -LiteralPath $link -Algorithm SHA256).Hash
    if ((Invoke-Setup $exe ('--verify-shortcut "{0}" "{1}"' -f $parent,$desktop)) -ne 0 -or
        (Get-FileHash -LiteralPath $link -Algorithm SHA256).Hash -cne $linkHash) {
        throw 'Existing correct shortcut was not preserved.'
    }
    $missingParent = New-Parent 'missing install'
    if ((Invoke-Setup $exe ('--verify-shortcut "{0}" "{1}"' -f $missingParent,$desktop)) -eq 0) { throw 'Shortcut was created without an installation.' }
    $otherDesktop = Join-Path $testRoot 'conflicting desktop'
    New-Item -ItemType Directory -Path $otherDesktop | Out-Null
    $conflict = Join-Path $otherDesktop 'StudyApp.lnk'
    [IO.File]::WriteAllText($conflict,'keep unrelated file')
    if ((Invoke-Setup $exe ('--verify-shortcut "{0}" "{1}"' -f $parent,$otherDesktop)) -eq 0 -or
        (Get-Content -LiteralPath $conflict -Raw) -cne 'keep unrelated file') { throw 'Shortcut collision was not preserved.' }
    if (@(Get-ChildItem -LiteralPath $desktop -Force).Count -ne 1 -or
        @(Get-ChildItem -LiteralPath $otherDesktop -Force).Count -ne 1) { throw 'Shortcut staging files were left behind.' }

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
    # Recreate a missing shortcut without reinstalling.
    Remove-Item -LiteralPath $link
    if ((Invoke-Setup $exe ('--verify-shortcut "{0}" "{1}"' -f $parent,$desktop)) -ne 0 -or
        -not (Test-Path -LiteralPath $link -PathType Leaf) -or
        (Get-Content -LiteralPath $marker -Raw) -cne 'keep') { throw 'Existing installation shortcut recovery failed.' }

    # Exercise shell activation without starting a server, using only the isolated
    # fixture installation after the real launcher bytes have been verified.
    $smokeMarker = Join-Path $target 'desktop-shortcut-smoke.txt'
    [IO.File]::WriteAllText((Join-Path $target 'Start StudyApp Local.bat'), "@echo off`r`necho launched>desktop-shortcut-smoke.txt`r`n", [Text.Encoding]::ASCII)
    Start-Process -FilePath $link
    $deadline = (Get-Date).AddSeconds(30)
    while (-not (Test-Path -LiteralPath $smokeMarker -PathType Leaf) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 250 }
    if (-not (Test-Path -LiteralPath $smokeMarker -PathType Leaf) -or
        (Get-Content -LiteralPath $smokeMarker -Raw).Trim() -cne 'launched') { throw 'Opening the shortcut did not execute the fixture launcher in the installed folder.' }
    Assert-Siblings $parent

    # A version-matched explicit repair adds only absent verified root aliases
    # and redirects the recognized shortcut without replacing the original BAT.
    $repairParent = New-Parent 'repair existing managed app'
    $repairDesktop = Join-Path $testRoot 'repair desktop'
    New-Item -ItemType Directory -Path $repairDesktop | Out-Null
    if ((Invoke-Setup $exe ('--verify-install-shortcut "{0}" "{1}"' -f $repairParent,$repairDesktop)) -ne 0) { throw 'Repair fixture install failed.' }
    $repairRoot = Join-Path $repairParent 'StudyApp/App'
    $repairLink = Join-Path $repairDesktop 'StudyApp.lnk'
    Remove-Item -LiteralPath (Join-Path $repairRoot 'StudyApp Start.bat'),(Join-Path $repairRoot 'Easy Start StudyApp.bat'),(Join-Path $repairRoot 'StudyApp Desktop.ico')
    $versions = Join-Path $repairRoot '.studyapp-versions'
    New-Item -ItemType Directory -Path $versions | Out-Null
    $activeRoot = Join-Path $versions "v$version"
    Copy-Item -LiteralPath $archiveTarget -Destination $activeRoot -Recurse
    [IO.File]::WriteAllText((Join-Path $versions 'active'), "v$version", [Text.Encoding]::ASCII)
    $repairArgs = ('--verify-repair-shortcut "{0}" "{1}"' -f $repairParent,$repairDesktop)
    $before = (Get-FileHash -LiteralPath $repairLink -Algorithm SHA256).Hash
    $helper = Join-Path $activeRoot 'local-companion/easy_start.py'
    $helperBytes = [IO.File]::ReadAllBytes($helper)
    [IO.File]::WriteAllText($helper, 'modified helper')
    if ((Invoke-Setup $exe $repairArgs) -eq 0 -or (Get-FileHash -LiteralPath $repairLink -Algorithm SHA256).Hash -cne $before) { throw 'Repair accepted a modified active helper.' }
    [IO.File]::WriteAllBytes($helper, $helperBytes)
    $originalLauncher = Join-Path $repairRoot 'Start StudyApp Local.bat'
    $originalBytes = [IO.File]::ReadAllBytes($originalLauncher)
    [IO.File]::WriteAllText($originalLauncher, 'user modified launcher')
    if ((Invoke-Setup $exe $repairArgs) -eq 0 -or (Get-FileHash -LiteralPath $repairLink -Algorithm SHA256).Hash -cne $before -or
        (Get-Content -LiteralPath $originalLauncher -Raw) -cne 'user modified launcher') { throw 'Repair changed a custom launcher or its shortcut.' }
    [IO.File]::WriteAllBytes($originalLauncher, $originalBytes)
    $stable = Join-Path $repairRoot 'StudyApp Start.bat'
    [IO.File]::WriteAllText($stable, 'keep custom stable alias')
    if ((Invoke-Setup $exe $repairArgs) -eq 0 -or (Get-Content -LiteralPath $stable -Raw) -cne 'keep custom stable alias' -or
        (Get-FileHash -LiteralPath $repairLink -Algorithm SHA256).Hash -cne $before) { throw 'Repair overwrote a custom stable alias.' }
    Remove-Item -LiteralPath $stable
    if ((Invoke-Setup $exe $repairArgs) -ne 0) { throw 'Verified stable launcher shortcut repair failed.' }
    Assert-EqualFile (Join-Path $archiveTarget 'StudyApp Start.bat') $stable
    Assert-EqualFile (Join-Path $archiveTarget 'Easy Start StudyApp.bat') (Join-Path $repairRoot 'Easy Start StudyApp.bat')
    Assert-EqualFile (Join-Path $archiveTarget 'StudyApp Desktop.ico') (Join-Path $repairRoot 'StudyApp Desktop.ico')
    Assert-EqualFile (Join-Path $archiveTarget 'Start StudyApp Local.bat') $originalLauncher
    Assert-EqualFile (Join-Path $archiveTarget 'Start StudyApp Local.bat') (Join-Path $activeRoot 'Start StudyApp Local.bat')
    $shell = New-Object -ComObject WScript.Shell
    try {
        $shortcut = $shell.CreateShortcut($repairLink)
        if ($shortcut.TargetPath -ine $stable -or
            $shortcut.WorkingDirectory -ine $repairRoot -or $shortcut.Arguments) { throw 'Repaired shortcut did not point to the verified stable root launcher.' }
        if ($shortcut.IconLocation.Replace(', ', ',') -ine ((Join-Path $repairRoot 'StudyApp Desktop.ico') + ',0')) { throw 'Repaired shortcut does not use the packaged desktop icon.' }
    } finally {
        if ($shortcut) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shortcut) }
        [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shell)
    }
    $after = (Get-FileHash -LiteralPath $repairLink -Algorithm SHA256).Hash
    if ((Invoke-Setup $exe $repairArgs) -ne 0 -or (Get-FileHash -LiteralPath $repairLink -Algorithm SHA256).Hash -cne $after -or
        @(Get-ChildItem -LiteralPath $repairDesktop -Force).Count -ne 1) { throw 'Repaired shortcut was not idempotent.' }
    if ((Invoke-Setup $exe ('--verify-repair-shortcut "{0}" "{1}"' -f $repairParent,$otherDesktop)) -eq 0 -or
        (Get-Content -LiteralPath $conflict -Raw) -cne 'keep unrelated file') { throw 'Repair overwrote an unrelated shortcut.' }
    Assert-Siblings $repairParent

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
    Write-Host "Verified desktop shortcut target and recovery, exact installed bytes, safe refusals, both UI languages, and installer SHA-256 ($digest)."
} finally {
    Remove-Item -LiteralPath $testRoot -Recurse -Force
}
