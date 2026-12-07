#!/usr/bin/env bash
# SwordCLI dependency installer. Safe to rerun.
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="${1:---all}"
info(){ printf '\033[1;32m[sword-deps]\033[0m %s\n' "$*"; }
warn(){ printf '\033[1;33m[sword-deps]\033[0m %s\n' "$*" >&2; }
err(){ printf '\033[1;31m[sword-deps]\033[0m %s\n' "$*" >&2; }
as_root(){ if [ "$(id -u)" -eq 0 ]; then "$@"; elif command -v sudo >/dev/null 2>&1; then sudo "$@"; else err "sudo is required to install system packages."; return 1; fi; }

detect_manager(){
  if command -v apt-get >/dev/null 2>&1; then echo apt
  elif command -v dnf >/dev/null 2>&1; then echo dnf
  elif command -v pacman >/dev/null 2>&1; then echo pacman
  else err "Unsupported package manager. Supported: apt, dnf, pacman."; return 1; fi
}
node22(){ command -v node >/dev/null 2>&1 && [ "$(node -p 'Number(process.versions.node.split(".")[0])' 2>/dev/null || echo 0)" -ge 22 ]; }
install_node22(){
  local manager="$1" setup
  setup="$(mktemp)"
  case "$manager" in
    apt) curl -fsSL https://deb.nodesource.com/setup_22.x -o "$setup" ;;
    dnf) curl -fsSL https://rpm.nodesource.com/setup_22.x -o "$setup" ;;
    *) rm -f "$setup"; err "Automatic Node.js setup is not available for $manager."; return 1 ;;
  esac
  as_root bash "$setup"
  rm -f "$setup"
  if [ "$manager" = apt ]; then as_root apt-get install -y nodejs; else as_root dnf install -y nodejs; fi
}
install_system(){
  local manager
  manager="$(detect_manager)"
  info "Installing system dependencies using $manager..."
  case "$manager" in
    apt)
      as_root apt-get update
      as_root apt-get install -y git curl ca-certificates python3 make g++ build-essential
      ;;
    dnf)
      as_root dnf install -y git curl ca-certificates python3 make gcc gcc-c++
      ;;
    pacman)
      as_root pacman -Syu --needed --noconfirm git curl ca-certificates python base-devel
      ;;
  esac
  if ! node22; then
    if [ "$manager" = pacman ]; then as_root pacman -S --needed --noconfirm nodejs npm
    else install_node22 "$manager"; fi
  fi
  command -v npm >/dev/null 2>&1 || { err "npm is missing. Install npm for your Node.js distribution."; return 1; }
  node22 || { err "Node.js 22 or newer is required."; return 1; }
  info "System dependencies ready: Node $(node -v), npm $(npm -v), Git $(git --version | awk '{print $3}')."
}
install_npm(){
  command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1 || { err "Install Node.js 22+ and npm first (run this script without --npm-only)."; return 1; }
  node22 || { err "Node.js 22+ is required."; return 1; }
  local dir name
  for spec in "$ROOT|root CLI" "$ROOT/sword-server|minimal backend" "$ROOT/swordcli|companion workspace"; do
    dir="${spec%%|*}"; name="${spec#*|}"
    [ -f "$dir/package.json" ] && [ -f "$dir/package-lock.json" ] || { err "$name package files are missing at $dir."; return 1; }
    info "Installing $name dependencies..."
    npm ci --prefix "$dir"
  done
  info "Building companion API and Web UI..."
  npm run build --prefix "$ROOT/swordcli"
  info "All required npm dependencies installed."
}
case "$MODE" in
  --system-only) install_system ;;
  --npm-only) install_npm ;;
  --all) install_system; install_npm ;;
  -h|--help|help)
    cat <<'HELP'
Usage: scripts/install-dependencies.sh [--all|--system-only|--npm-only]
  --all          Install system prerequisites, npm dependencies, and build (default)
  --system-only  Install Git, Python, native build tools, Node.js 22+, and npm
  --npm-only     Install the three npm projects and build the companion app
HELP
    ;;
  *) err "Unknown option: $MODE"; exit 2 ;;
esac
