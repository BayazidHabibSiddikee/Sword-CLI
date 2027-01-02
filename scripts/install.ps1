param(
  [switch]$Update,
  [switch]$Doctor,
  [switch]$Uninstall
)

$ErrorActionPreference = "Stop"
$RepoUrl = if ($env:SWORD_REPO_URL) { $env:SWORD_REPO_URL } else { "https://github.com/BayazidHabibSiddikee/Sword-CLI.git" }
$RepoRef = $env:SWORD_REPO_REF
$InstallDir = if ($env:SWORD_HOME) { $env:SWORD_HOME } else { Join-Path $env:USERPROFILE ".sword-cli" }
$BinDir = if ($env:SWORD_BIN_DIR) { $env:SWORD_BIN_DIR } else { Join-Path $env:USERPROFILE ".local\bin" }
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
  & npm.cmd ci --prefix $InstallDir
  if ($LASTEXITCODE -ne 0) { throw "Root npm ci failed with exit code $LASTEXITCODE" }
  $workspace = Join-Path $InstallDir "swordcli"
  if (Test-Path (Join-Path $workspace "package-lock.json")) {
    Write-Host "[sword] Installing companion workspace from its lockfile..."
    & npm.cmd ci --prefix $workspace
    if ($LASTEXITCODE -ne 0) { throw "SwordCLI workspace npm ci failed with exit code $LASTEXITCODE" }
    Write-Host "[sword] Building companion server and Web UI..."
    & npm.cmd run build --prefix $workspace
    if ($LASTEXITCODE -ne 0) { throw "SwordCLI workspace build failed with exit code $LASTEXITCODE" }
  }
}

function Ensure-EncryptionKey($EnvFile) {
  $code = @'
const fs = require('node:fs');
const crypto = require('node:crypto');
const file = process.argv[1];
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
const keys = lines.map((line, index) => ({ line, index })).filter(x => /^\s*ENCRYPTION_KEY\s*=/.test(x.line));
if (keys.length > 1) throw new Error(`Multiple ENCRYPTION_KEY entries found in ${file}`);
const value = keys[0]?.line.match(/^\s*ENCRYPTION_KEY\s*=\s*(.*?)\s*$/)?.[1]?.replace(/^(['"])(.*)\1$/, '$2');
if (value && value !== 'your-64-char-hex-key-here' && !/^[a-f0-9]{64}$/i.test(value)) throw new Error(`Invalid ENCRYPTION_KEY in ${file}`);
if (!value || value === 'your-64-char-hex-key-here') {
  const key = crypto.randomBytes(32).toString('hex');
  if (keys.length) lines[keys[0].index] = lines[keys[0].index].replace(/=.*/, `=${key}`);
  else lines.push(`ENCRYPTION_KEY=${key}`);
  fs.writeFileSync(file, lines.join('\r\n'));
}
'@
  & node -e $code $EnvFile
  if ($LASTEXITCODE -ne 0) { throw "Could not validate or initialize ENCRYPTION_KEY" }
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
  $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
  $remaining = @($userPath -split ';' | Where-Object { $_ -and $_.TrimEnd('\') -ne $BinDir.TrimEnd('\') })
  [Environment]::SetEnvironmentVariable("Path", ($remaining -join ';'), "User")
  Write-Host "[sword] Uninstalled Sword-CLI."
  exit 0
}

Test-Prereqs
if (Test-Path (Join-Path $InstallDir ".git")) {
  Write-Host "[sword] Updating Sword-CLI at $InstallDir..."
  git -C $InstallDir pull --ff-only
  if ($LASTEXITCODE -ne 0) { throw "Git update failed with exit code $LASTEXITCODE" }
} else {
  Write-Host "[sword] Cloning Sword-CLI into $InstallDir..."
  if ($RepoRef) { git clone --branch $RepoRef $RepoUrl $InstallDir }
  else { git clone $RepoUrl $InstallDir }
  if ($LASTEXITCODE -ne 0) { throw "Git clone failed with exit code $LASTEXITCODE" }
}

Install-Deps
Register-Bin

$envFile = Join-Path $InstallDir "swordcli\.env"
$envExample = Join-Path $InstallDir "swordcli\.env.example"
if (-not (Test-Path $envFile) -and (Test-Path $envExample)) {
  Copy-Item $envExample $envFile
}
if (-not (Test-Path $envFile)) { New-Item -ItemType File -Force -Path $envFile | Out-Null }
Ensure-EncryptionKey $envFile

if ($env:SWORD_INSTALL_SKIP_START -eq '1') {
  Write-Host "[sword] Platform startup skipped (SWORD_INSTALL_SKIP_START=1)."
} else {
  Push-Location $InstallDir
  try { node sword.mjs up } finally { Pop-Location }
}

Write-Host "[sword] Done! Workbench URL: $WorkbenchUrl"
