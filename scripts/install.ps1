param(
  [switch]$Update,
  [switch]$Doctor,
  [switch]$Uninstall
)

$ErrorActionPreference = "Stop"
$RepoUrl = if ($env:SWORD_REPO_URL) { $env:SWORD_REPO_URL } else { "https://github.com/BayazidHabibSiddikee/Sword-CLI.git" }
$InstallDir = if ($env:SWORD_HOME) { $env:SWORD_HOME } else { Join-Path $env:USERPROFILE ".sword-cli" }
$BinDir = Join-Path $env:USERPROFILE ".local\bin"
$WorkbenchUrl = "http://127.0.0.1:3553"

function Test-Prereqs {
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw "git is required." }
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Node.js 22+ is required." }
  $major = [int](node -p "process.versions.node.split('.')[0]")
  if ($major -lt 22) { throw "Node.js 22+ is required (found $(node -v))." }
  if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { throw "npm is required." }
}

function Install-Deps {
  Write-Host "[sword] Installing root CLI dependencies..."
  npm install --prefix $InstallDir
  if (Test-Path (Join-Path $InstallDir "swordcli\server")) {
    Write-Host "[sword] Installing companion server dependencies..."
    npm install --prefix (Join-Path $InstallDir "swordcli\server")
  }
  if (Test-Path (Join-Path $InstallDir "swordcli\client")) {
    Write-Host "[sword] Installing & building companion Web UI..."
    npm install --prefix (Join-Path $InstallDir "swordcli\client")
    npm run build --prefix (Join-Path $InstallDir "swordcli\client")
  }
}

function Register-Bin {
  New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
  $cmdPath = Join-Path $BinDir "sword.cmd"
  "@echo off`r`nnode `"$InstallDir\sword.mjs`" %*" | Set-Content -Path $cmdPath -Encoding ASCII
  $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
  if ($userPath -notlike "*$BinDir*") {
    [Environment]::SetEnvironmentVariable("Path", "$userPath;$BinDir", "User")
    Write-Host "[sword] Added $BinDir to User PATH (restart terminal to use 'sword')."
  }
  Write-Host "[sword] Registered $cmdPath"
}

if ($Doctor) {
  Test-Prereqs
  Write-Host "[sword] Node: $(node -v) | npm: $(npm -v)"
  Write-Host "[sword] InstallDir exists: $(Test-Path $InstallDir)"
  exit 0
}

if ($Uninstall) {
  Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $BinDir "sword.cmd")
  if (Test-Path $InstallDir) { Remove-Item -Recurse -Force $InstallDir }
  Write-Host "[sword] Uninstalled Sword-CLI."
  exit 0
}

Test-Prereqs
if (Test-Path (Join-Path $InstallDir ".git")) {
  Write-Host "[sword] Updating Sword-CLI at $InstallDir..."
  git -C $InstallDir pull --ff-only
} else {
  Write-Host "[sword] Cloning Sword-CLI into $InstallDir..."
  git clone $RepoUrl $InstallDir
}

Install-Deps
Register-Bin

$envFile = Join-Path $InstallDir ".env"
$envExample = Join-Path $InstallDir "swordcli\.env.example"
if (-not (Test-Path $envFile) -and (Test-Path $envExample)) {
  Copy-Item $envExample $envFile
}

if (-not $Update) {
  Push-Location $InstallDir
  try { node sword.mjs up } finally { Pop-Location }
}

Write-Host "[sword] Done! Workbench URL: $WorkbenchUrl"
