@echo off
setlocal DisableDelayedExpansion
set "SEATSENSE_BATCH=%~f0"
set "SEATSENSE_BOOTSTRAP=%TEMP%\UTH-SeatSense-%RANDOM%-%RANDOM%.vbs"
> "%SEATSENSE_BOOTSTRAP%" (
    echo Set shell = CreateObject^("WScript.Shell"^)
    echo q = Chr^(34^)
    echo ps = shell.ExpandEnvironmentStrings^("%%SystemRoot%%"^) ^& "\System32\WindowsPowerShell\v1.0\powershell.exe"
    echo code = "$source = [IO.File]::ReadAllText($env:SEATSENSE_BATCH); Invoke-Expression (($source -split '(?m)^:SEATSENSE_POWERSHELL\r?$', 2)[1])"
    echo shell.Run q ^& ps ^& q ^& " -NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -Command " ^& q ^& code ^& q, 0, False
    echo CreateObject^("Scripting.FileSystemObject"^).DeleteFile WScript.ScriptFullName
)
if errorlevel 1 exit /b 1
start "" "%SystemRoot%\System32\wscript.exe" //B //NoLogo "%SEATSENSE_BOOTSTRAP%"
exit /b

:SEATSENSE_POWERSHELL
$ErrorActionPreference = 'Stop'
$logDirectory = Join-Path $env:LOCALAPPDATA 'UTH-SeatSense\CVLauncher'
$logFile = Join-Path $logDirectory 'launcher.log'
$stateFile = Join-Path $logDirectory 'service.json'
$pythonRelease = '3.13.17'

function Get-Directories($roots) {
    $queue = New-Object 'System.Collections.Generic.Queue[string]'
    foreach ($root in $roots) { $queue.Enqueue($root) }
    while ($queue.Count) {
        $path = $queue.Dequeue()
        $path
        foreach ($child in Get-ChildItem -LiteralPath $path -Directory -Force -Attributes !ReparsePoint -ErrorAction SilentlyContinue) {
            $queue.Enqueue($child.FullName)
        }
    }
}

function Save-VerifiedDownload($url, $destination, $sha256) {
    $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 120 -OutFile $destination
    $algorithm = [Security.Cryptography.SHA256]::Create()
    $stream = $null
    try {
        $stream = [IO.File]::OpenRead($destination)
        $downloadHash = [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-', '')
    } finally {
        if ($stream) { $stream.Dispose() }
        $algorithm.Dispose()
    }
    if ($downloadHash -ne $sha256) {
        throw 'Ma SHA-256 cua tep tai ve khong khop.'
    }
}

function Initialize-Model($cv, $name, $fileId, $sha256, $configured) {
    if ($configured) {
        if (-not [IO.Path]::IsPathRooted($configured)) { $configured = Join-Path $cv $configured }
        if (-not [IO.File]::Exists($configured)) { throw "Khong tim thay model: $configured" }
        return $configured
    }
    $directory = Join-Path $cv 'models'
    [void][IO.Directory]::CreateDirectory($directory)
    $model = Join-Path $directory $name
    if ([IO.File]::Exists($model) -and (Get-FileHash -LiteralPath $model -Algorithm SHA256).Hash -eq $sha256) {
        return $model
    }
    $url = "https://drive.usercontent.google.com/download?export=download&confirm=t&id=$fileId"
    $download = $model + '.' + [guid]::NewGuid().ToString('N') + '.tmp'
    try {
        Save-VerifiedDownload $url $download $sha256
        if ([IO.File]::Exists($model)) {
            [IO.File]::Replace($download, $model, ($download + '.bak'))
        } else {
            [IO.File]::Move($download, $model)
        }
    } finally {
        [IO.File]::Delete($download)
    }
    return $model
}

function Test-Project($root) {
    if (-not $root) { return $false }
    $cv = Join-Path $root 'cv'
    return ((Test-Path -LiteralPath (Join-Path $cv 'main.py') -PathType Leaf) -and
            (Test-Path -LiteralPath (Join-Path $cv 'requirements.txt') -PathType Leaf) -and
            (Test-Path -LiteralPath (Join-Path $cv 'static\index.html') -PathType Leaf))
}

function Find-Project($launcherDirectory, $previousProject) {
    $candidates = @()
    for ($parent = Get-Item -LiteralPath $launcherDirectory; $parent; $parent = $parent.Parent) {
        $candidates += $parent.FullName
    }
    $candidates += $previousProject
    foreach ($candidate in $candidates) {
        if (Test-Project $candidate) { return $candidate }
    }
    $fallback = $null
    $drives = @('D:\', 'C:\') | Where-Object { Test-Path -LiteralPath $_ -PathType Container }
    $ready = Get-Directories $drives | ForEach-Object {
        if (Test-Project $_) {
            $cv = Join-Path $_ 'cv'
            $hasModel = Test-Path -LiteralPath (Join-Path $cv 'models\yolo26n-p2-fullbody.pt') -PathType Leaf
            $supportsLauncher = Select-String -LiteralPath (Join-Path $cv 'static\lab.js') -Pattern 'X-CV-Launch-Token' -SimpleMatch -Quiet -ErrorAction SilentlyContinue
            if ($hasModel -or $supportsLauncher) { $_ }
            elseif (-not $fallback) { $fallback = $_ }
        }
    } | Select-Object -First 1
    if ($ready) { return $ready }
    if ($fallback) { return $fallback }
    throw 'Khong tim thay du an UTH-SeatSense tren o C: hoac D:.'
}

function Get-PythonCandidates($cv, $project) {
    foreach ($base in @($cv, (Join-Path $cv '.venv'), (Join-Path $cv 'venv'))) {
        Join-Path $base 'Scripts\python.exe'
        Join-Path $base 'python.exe'
    }
    Get-Directories @($cv) | ForEach-Object { Join-Path $_ 'python.exe' } |
        Where-Object { Test-Path -LiteralPath $_ -PathType Leaf }
    Join-Path $project '.venv\Scripts\python.exe'
    Join-Path $project 'venv\Scripts\python.exe'
    Get-ItemProperty 'HKCU:\Software\Python\PythonCore\*\InstallPath',
        'HKLM:\Software\Python\PythonCore\*\InstallPath' -ErrorAction SilentlyContinue |
        ForEach-Object { $_.ExecutablePath }
    Get-Command python.exe, python3.exe -All -ErrorAction SilentlyContinue |
        Where-Object { $_.Source -notlike '*\Microsoft\WindowsApps\*' } |
        ForEach-Object { $_.Source }
    if (Get-Command Get-AppxPackage -ErrorAction SilentlyContinue) {
        Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' -ErrorAction SilentlyContinue |
            Sort-Object Version -Descending |
            ForEach-Object { Join-Path $_.InstallLocation 'dependencies\python\python.exe' }
    }
    Get-ChildItem -LiteralPath $logDirectory -Directory -Filter "python-$pythonRelease-x64*" |
        ForEach-Object { Join-Path $_.FullName 'python.exe' }
}

function Invoke-Python($python, $arguments) {
    $ErrorActionPreference = 'Continue'
    & $python @arguments 2>&1 | Out-File -LiteralPath $logFile -Encoding utf8 -Append
    return ($LASTEXITCODE -eq 0)
}

function Install-PortablePython($canCreate) {
    if (-not [Environment]::Is64BitOperatingSystem) {
        throw 'Can Windows 64-bit de tu cai Python cho CV.'
    }

    # Python Software Foundation's Windows x64 distribution on NuGet.
    $url = "https://api.nuget.org/v3-flatcontainer/python/$pythonRelease/python.$pythonRelease.nupkg"
    $sha256 = 'DCE409744B088F94C6E37BA41F8100C384C27E029E843237364C602D30D475E5'
    $id = [guid]::NewGuid().ToString('N')
    $staging = Join-Path $logDirectory "python-bootstrap-$id"
    $installation = Join-Path $logDirectory "python-$pythonRelease-x64"
    if (Test-Path -LiteralPath $installation) { $installation = "$installation-$id" }

    Add-Content -LiteralPath $logFile -Value "Downloading Python $pythonRelease"
    try {
        [void][IO.Directory]::CreateDirectory($staging)
        $package = Join-Path $staging 'python.nupkg'
        $expanded = Join-Path $staging 'expanded'
        Save-VerifiedDownload $url $package $sha256
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::ExtractToDirectory($package, $expanded)
        $tools = Join-Path $expanded 'tools'
        $python = Join-Path $tools 'python.exe'
        if (-not (Invoke-Python $python @('-c', $canCreate))) {
            throw 'Ban Python tai ve khong tao duoc venv.'
        }
        [IO.Directory]::Move($tools, $installation)
        Add-Content -LiteralPath $logFile -Value "Python ready: $installation"
    } catch {
        throw "Khong the cai Python tu dong: $($_.Exception.Message)"
    } finally {
        if (Test-Path -LiteralPath $staging -PathType Container) {
            Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
    return (Join-Path $installation 'python.exe')
}

function Find-Python($cv, $project) {
    $creationPython = $null
    $probe = 'import cv2, lap, torch, torchvision, ultralytics, uvicorn; from main import app'
    $canCreate = 'import sys, sysconfig, venv, ensurepip; sys.exit(not ((3, 10) <= sys.version_info[:2] <= (3, 14) and sysconfig.get_platform() == ''win-amd64''))'
    $seen = @{}
    $ready = Get-PythonCandidates $cv $project | ForEach-Object {
        if ($_ -and -not $seen.ContainsKey($_) -and (Test-Path -LiteralPath $_ -PathType Leaf)) {
            $seen[$_] = $true
            Add-Content -LiteralPath $logFile -Value "Python: $_"
            if (Invoke-Python $_ @('-c', $probe)) { $_ }
            elseif ((-not $creationPython) -and (Invoke-Python $_ @('-c', $canCreate))) { $creationPython = $_ }
        }
    } | Select-Object -First 1
    if ($ready) { return $ready }
    if (-not $creationPython) { $creationPython = Install-PortablePython $canCreate }

    $venv = Join-Path $cv '.venv'
    $python = Join-Path $venv 'Scripts\python.exe'
    if (Test-Path -LiteralPath $venv) {
        if ((Test-Path -LiteralPath $python -PathType Leaf) -and (Invoke-Python $python @('-c', $canCreate))) {
            $creationPython = $python
        } else {
            $venv = Join-Path $cv 'venv\seatsense'
            $python = Join-Path $venv 'Scripts\python.exe'
        }
    }
    Add-Content -LiteralPath $logFile -Value "Creating CV environment: $venv"
    if (-not (Invoke-Python $creationPython @('-m', 'venv', $venv))) {
        throw 'Khong tao duoc moi truong Python trong cv\.venv.'
    }
    if (-not (Invoke-Python $python @('-m', 'pip', '--disable-pip-version-check', '--no-input', 'install', '-r', 'requirements.txt'))) {
        throw 'Khong cai duoc thu vien CV. Hay xem log de biet loi cu the.'
    }
    foreach ($delay in 0, 5, 10) {
        if ($delay) {
            Add-Content -LiteralPath $logFile -Value "Retrying CV imports in $delay seconds"
            Start-Sleep -Seconds $delay
        }
        if (Invoke-Python $python @('-c', $probe)) {
            Add-Content -LiteralPath $logFile -Value "CV environment ready: $venv"
            return $python
        }
    }
    throw 'Khong nap duoc thu vien CV da cai. Hay xem log de biet loi cu the.'
}

function Get-CVConfig($url, $token) {
    try {
        Invoke-RestMethod -Uri "${url}api/config" -Headers @{'X-CV-Launch-Token' = $token} -TimeoutSec 2
    } catch {}
}

function Find-FreePort {
    foreach ($port in 8001..8010) {
        $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $port)
        try {
            $listener.Start()
            return $port
        } catch [Net.Sockets.SocketException] {
        } finally {
            $listener.Stop()
        }
    }
    throw 'Cac cong tu 8001 den 8010 dang ban.'
}

$mutex = New-Object System.Threading.Mutex($false, 'Local\UTH-SeatSense-CVLauncher')
$locked = $false
try {
    try { $locked = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $locked = $true }
    if (-not $locked) { return }
    New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
    Set-Content -LiteralPath $logFile -Value "UTH-SeatSense CV $(Get-Date -Format s)" -Encoding utf8
    $state = $null
    if (Test-Path -LiteralPath $stateFile -PathType Leaf) {
        try { $state = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json } catch {}
    }
    $project = Find-Project (Split-Path -Parent $env:SEATSENSE_BATCH) $state.project
    $cv = Join-Path $project 'cv'
    Set-Location -LiteralPath $cv
    Add-Content -LiteralPath $logFile -Value "CV: $cv"
    $model = Initialize-Model $cv 'yolo26n-p2-fullbody.pt' '1mlQyjTcuNxUUb5Am8en3Ht_wp0pT_V5H' 'c28e56721cc7a4b9ebcf44920a5f3ecc0a401b5f4100ea1091b9e9ae114b74fa' $env:CV_MODEL_PATH
    $env:CV_HEAD_MODEL_PATH = Initialize-Model $cv 'head-local.pt' '1bDTGQj0Wwd0fGynMLDF_aWlZ1VSUWIhR' '4a2782ac9d4e9d1b5dec2145221a76d70ed61a4926a9a565654db5a8dff7dc4e' $env:CV_HEAD_MODEL_PATH

    if ($state.project -eq $project -and $state.port -in (8001..8010) -and $state.token -match '^[a-f0-9]{32}$') {
        $url = "http://127.0.0.1:$($state.port)/"
        $config = Get-CVConfig $url $state.token
        if ($config.autostart_webcam -and $config.model_available) {
            Add-Content -LiteralPath $logFile -Value "Reusing CV: $url"
            Start-Process -FilePath "${url}#webcam=$($state.token)"
            return
        }
    }

    $python = Find-Python $cv $project
    $port = Find-FreePort
    $url = "http://127.0.0.1:$port/"
    $token = [guid]::NewGuid().ToString('N')
    $env:CV_LAUNCH_TOKEN = $token
    $env:CV_MODEL_PATH = $model
    if (-not $env:CV_DEVICE -and (Invoke-Python $python @('-c', 'import torch,sys;sys.exit(0 if torch.cuda.is_available() else 1)'))) {
        $env:CV_DEVICE = 'cuda:0'
    }
    $stdout = Join-Path $logDirectory "server-$port.log"
    $stderr = Join-Path $logDirectory "server-$port-error.log"
    $server = Start-Process -FilePath $python -WorkingDirectory $cv -ArgumentList @(
        '-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', $port, '--no-access-log'
    ) -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru

    $deadline = [DateTime]::UtcNow.AddSeconds(90)
    do {
        $config = Get-CVConfig $url $token
        if ($config.model_available) {
            if ($null -eq $config.autostart_webcam) {
                Add-Content -LiteralPath $logFile -Value 'This project copy does not support webcam auto-start.'
                Start-Process -FilePath $url
                return
            }
            if ($config.autostart_webcam) {
                @{project = $project; port = $port; token = $token} | ConvertTo-Json |
                    Set-Content -LiteralPath $stateFile -Encoding utf8
                Add-Content -LiteralPath $logFile -Value "CV ready: $url"
                Start-Process -FilePath "${url}#webcam=$token"
                return
            }
        }
        if ($server.HasExited) { break }
        Start-Sleep -Milliseconds 350
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Dich vu CV chua san sang. Log may chu: $stderr"
} catch {
    $message = $_.Exception.Message
    if (Test-Path -LiteralPath $logDirectory) {
        Add-Content -LiteralPath $logFile -Value $message -ErrorAction SilentlyContinue
    }
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show(
        "$message`r`n`r`nLog: $logFile", 'UTH-SeatSense CV', 'OK', 'Error'
    )
} finally {
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
