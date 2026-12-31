# Ichor installer for Windows (PowerShell)
#   irm https://raw.githubusercontent.com/Dyrean/ichor/main/install.ps1 | iex
$ErrorActionPreference = "Stop"

$RepoUrl = if ($env:ICHOR_REPO) { $env:ICHOR_REPO } else { "https://github.com/Dyrean/ichor.git" }
$LocalAppData = if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { Join-Path $HOME "AppData\Local" }
$ConfigDir = Join-Path $LocalAppData "dev.ichor.app"
$BinDir = Join-Path $LocalAppData "ichor\bin"

if ($env:ICHOR_HOME) {
    $HomeDir = $env:ICHOR_HOME
} elseif ((Test-Path ".\package.blood") -and (Test-Path ".\tools\ichor.ps1")) {
    $HomeDir = (Get-Location).Path
} else {
    $HomeDir = Join-Path $LocalAppData "ichor\src"
}

function Require-Tool($Name, $Hint) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        Write-Error "Missing required tool: $Name. $Hint"
        exit 1
    }
}

Require-Tool "git" "Install Git for Windows first: https://git-scm.com"
Require-Tool "blood" "Install the Blood compiler first: https://blood-lang.org"

# The newest published release, or nothing when there is none.
function Get-NewestRelease {
    try { $Tag = (Invoke-RestMethod "https://api.github.com/repos/Dyrean/ichor/releases/latest" -TimeoutSec 20).tag_name } catch { return $null }
    if ($Tag -match '^v\d+\.\d+\.\d+$') { $Tag }
}

if (Test-Path (Join-Path $HomeDir ".git")) {
    Write-Host "Updating Ichor in $HomeDir..."
    git -C $HomeDir fetch --tags origin
    $Tag = Get-NewestRelease
    if ($Tag) { git -C $HomeDir merge --ff-only "$Tag" } else { git -C $HomeDir pull --ff-only }
} elseif (-not (Test-Path $HomeDir)) {
    Write-Host "Cloning Ichor into $HomeDir..."
    New-Item -ItemType Directory -Force -Path (Split-Path $HomeDir) | Out-Null
    git clone $RepoUrl $HomeDir
    # Still on the main branch, but where the newest release is. `ichor update` goes on from there.
    $Tag = Get-NewestRelease
    if ($Tag) { git -C $HomeDir reset --quiet --hard "$Tag" }
}

Push-Location $HomeDir
try {
    Write-Host "Building Ichor server..."
    New-Item -ItemType Directory -Force -Path "target" | Out-Null
    blood pkg fetch
    blood build -o "target\ichor.exe"

    Write-Host "Installing ichor CLI to $BinDir..."
    New-Item -ItemType Directory -Force -Path $BinDir, $ConfigDir | Out-Null
    Copy-Item -Force "tools\ichor.ps1" (Join-Path $BinDir "ichor.ps1")
    Copy-Item -Force "tools\ichor.cmd" (Join-Path $BinDir "ichor.cmd")
    Set-Content -Path (Join-Path $ConfigDir "home") -Value $HomeDir -NoNewline

    $UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
    if (-not $UserPath) { $UserPath = "" }
    $Parts = $UserPath -split ";" | Where-Object { $_ -ne "" }
    if ($Parts -notcontains $BinDir) {
        $NewPath = ($Parts + $BinDir) -join ";"
        [Environment]::SetEnvironmentVariable("Path", $NewPath, "User")
        $env:Path = "$BinDir;$env:Path"
        Write-Host "Added $BinDir to your user PATH."
    }
} finally {
    Pop-Location
}

Write-Host ""
Write-Host "Ichor is installed! Open a new terminal (or run right away):"
Write-Host "  ichor web               Start Ichor and open in your browser"
Write-Host "  ichor .                 Start a session in the current folder"
Write-Host "  ichor update            Update to the latest version"
Write-Host "  ichor uninstall [--all] Remove Ichor"
