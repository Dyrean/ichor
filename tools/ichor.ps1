# Ichor CLI for Windows (PowerShell)
param(
    [Parameter(Position = 0)]
    [string]$Command = "web",
    [Parameter(Position = 1, ValueFromRemainingArguments = $true)]
    [string[]]$Rest
)

$ErrorActionPreference = "Stop"
$LocalAppData = if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { Join-Path $HOME "AppData\Local" }
$ConfigDir = Join-Path $LocalAppData "dev.ichor.app"
$BinDir = Join-Path $LocalAppData "ichor\bin"
$ManagedHome = Join-Path $LocalAppData "ichor\src"
$Port = if ($env:ICHOR_PORT) { $env:ICHOR_PORT } else { "7777" }
$Url = "http://127.0.0.1:$Port"

function Resolve-IchorHome {
    if ($env:ICHOR_HOME -and (Test-Path $env:ICHOR_HOME)) { return $env:ICHOR_HOME }
    $HomeFile = Join-Path $ConfigDir "home"
    if (Test-Path $HomeFile) {
        $Saved = (Get-Content $HomeFile -Raw).Trim()
        if ($Saved -and (Test-Path $Saved)) { return $Saved }
    }
    if (Test-Path (Join-Path $ManagedHome "package.blood")) { return $ManagedHome }
    Write-Error "Ichor installation folder not found. Re-run install.ps1 or set ICHOR_HOME."
    exit 1
}

function Test-ServerUp {
    try {
        $null = Invoke-RestMethod -Uri "$Url/api/health" -TimeoutSec 2
        return $true
    } catch {
        return $false
    }
}

function Ensure-Server($HomeDir) {
    if (Test-ServerUp) { return }
    $Bin = Join-Path $HomeDir "target\ichor.exe"
    if (-not (Test-Path $Bin)) {
        Write-Error "Ichor server binary missing at $Bin. Run: ichor update"
        exit 1
    }
    $StateDir = Join-Path $HomeDir ".ichor"
    New-Item -ItemType Directory -Force -Path $StateDir | Out-Null
    $Log = Join-Path $StateDir "server.log"
    $Proc = Start-Process -FilePath $Bin -ArgumentList @("serve", "--port", $Port) -WorkingDirectory $HomeDir -WindowStyle Hidden -RedirectStandardOutput $Log -RedirectStandardError "$Log.err" -PassThru
    Set-Content -Path (Join-Path $StateDir "server.pid") -Value $Proc.Id -NoNewline
    for ($i = 0; $i -lt 80; $i++) {
        if (Test-ServerUp) { return }
        Start-Sleep -Milliseconds 150
    }
    Write-Error "Ichor server took too long to start. Check $Log"
    exit 1
}

function Stop-ServerIn($HomeDir) {
    $PidFile = Join-Path $HomeDir ".ichor\server.pid"
    if (Test-Path $PidFile) {
        $PidVal = (Get-Content $PidFile -Raw).Trim()
        if ($PidVal) {
            $Proc = Get-Process -Id ([int]$PidVal) -ErrorAction SilentlyContinue
            if ($Proc) {
                Write-Host "Stopping Ichor server ($PidVal)..."
                Stop-Process -Id ([int]$PidVal) -Force -ErrorAction SilentlyContinue
            }
        }
        Remove-Item -Force $PidFile -ErrorAction SilentlyContinue
    }
}

function Show-Usage {
    Write-Host @"
ichor — local-first workspace for coding agents

Usage:
  ichor [web|app]          Start Ichor if needed and open it in your browser
  ichor . | ichor <dir>    Open a new session rooted in <dir>
  ichor update [--main]    Get the latest release (--main: the newest code), rebuild, restart
  ichor uninstall [--all]  Remove Ichor CLI (--all removes data/config too)
  ichor serve [opts]       Run the Ichor server in the foreground
  ichor link [opts]        Print a one-time device sign-in link
  ichor approve CODE       Approve a pairing code from another device
  ichor version            Print version
  ichor help               Show this help
"@
}

switch ($Command) {
    { $_ -in @("help", "-h", "--help") } {
        Show-Usage
        exit 0
    }
    { $_ -in @("version", "-V", "--version") } {
        $HomeDir = Resolve-IchorHome
        & (Join-Path $HomeDir "target\ichor.exe") version
        exit $LASTEXITCODE
    }
    { $_ -in @("serve", "link", "approve") } {
        $HomeDir = Resolve-IchorHome
        Push-Location $HomeDir
        try {
            & (Join-Path $HomeDir "target\ichor.exe") $Command @Rest
            exit $LASTEXITCODE
        } finally { Pop-Location }
    }
    { $_ -in @("web", "app") } {
        $HomeDir = Resolve-IchorHome
        Ensure-Server $HomeDir
        Start-Process "$Url/"
    }
    "update" {
        $HomeDir = Resolve-IchorHome
        Push-Location $HomeDir
        try {
            Write-Host "Updating Ichor in $HomeDir..."
            # The newest release. With --main, or before there is one, the newest code.
            $Tag = $null
            if ($Rest -notcontains "--main") {
                git fetch --tags origin
                try { $Tag = (Invoke-RestMethod "https://api.github.com/repos/Dyrean/ichor/releases/latest" -TimeoutSec 20).tag_name } catch {}
                if ($Tag -notmatch '^v\d+\.\d+\.\d+$') { $Tag = $null }
            }
            if ($Tag) { git merge --ff-only "$Tag" } else { git pull --ff-only }
            New-Item -ItemType Directory -Force -Path "target" | Out-Null
            blood pkg fetch
            blood build -o "target\ichor-next.exe"
            Stop-ServerIn $HomeDir
            Move-Item -Force "target\ichor-next.exe" "target\ichor.exe"
            Copy-Item -Force "tools\ichor.ps1" (Join-Path $BinDir "ichor.ps1")
            Copy-Item -Force "tools\ichor.cmd" (Join-Path $BinDir "ichor.cmd")
            & (Join-Path $HomeDir "target\ichor.exe") version
            Write-Host "Ichor updated."
        } finally { Pop-Location }
    }
    "uninstall" {
        $All = $Rest -contains "--all" -or $Rest -contains "--purge"
        $HomeDir = $null
        try { $HomeDir = Resolve-IchorHome } catch {}
        if ($HomeDir) { Stop-ServerIn $HomeDir }
        Remove-Item -Recurse -Force $BinDir -ErrorAction SilentlyContinue
        $UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
        if ($UserPath) {
            $Filtered = ($UserPath -split ";" | Where-Object { $_ -ne "" -and $_ -ne $BinDir }) -join ";"
            [Environment]::SetEnvironmentVariable("Path", $Filtered, "User")
        }
        if ($All) {
            Remove-Item -Recurse -Force $ConfigDir -ErrorAction SilentlyContinue
            if ($HomeDir -and ($HomeDir -eq $ManagedHome)) {
                Remove-Item -Recurse -Force (Split-Path $ManagedHome) -ErrorAction SilentlyContinue
            }
            Write-Host "Ichor and all local config/data have been removed."
        } else {
            Write-Host "Ichor CLI removed. Settings kept in $ConfigDir (run 'ichor uninstall --all' to remove everything)."
        }
    }
    default {
        if (Test-Path $Command -PathType Container) {
            $Abs = (Resolve-Path $Command).Path
            $HomeDir = Resolve-IchorHome
            Ensure-Server $HomeDir
            $Enc = [System.Uri]::EscapeDataString($Abs)
            Start-Process "$Url/#/new?cwd=$Enc"
            Write-Host "Opened Ichor for $Abs"
            exit 0
        }
        Write-Error "Unknown command or folder: $Command (try 'ichor help')"
        exit 1
    }
}
