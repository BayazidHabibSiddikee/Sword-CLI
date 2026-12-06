#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${SWORD_REPO_URL:-https://github.com/BayazidHabibSiddikee/Sword-CLI.git}"
INSTALL_DIR="${SWORD_HOME:-$HOME/.sword-cli}"
BIN_DIR="${SWORD_BIN_DIR:-$HOME/.local/bin}"
WORKBENCH_URL="http://127.0.0.1:3553"
INITIAL_PATH="${PATH:-}"

info() { printf "\033[1;32m[sword]\033[0m %s\n" "$*"; }
warn() { printf "\033[1;33m[sword]\033[0m %s\n" "$*"; }
err()  { printf "\033[1;31m[sword]\033[0m %s\n" "$*" >&2; }

run_as_root() {
  if [ "$(id -u)" -eq 0 ]; then
    "$@"
  elif command -v sudo >/dev/null 2>&1; then
    sudo "$@"
  else
    err "Administrator privileges are required to install Linux build prerequisites."
    err "Run this installer with sudo available, or install the listed packages manually."
    return 1
  fi
}

missing_build_tools() {
  local tool
  for tool in git python3 make cc c++; do
    if ! command -v "$tool" >/dev/null 2>&1; then
      return 0
    fi
  done
  return 1
}

install_system_prereqs() {
  if ! missing_build_tools; then
    info "Linux build prerequisites are already available."
    return 0
  fi

  local distro="${ID:-unknown}"
  local distro_like="${ID_LIKE:-}"
  info "Installing missing Linux build prerequisites for ${distro}..."

  case " ${distro} ${distro_like} " in
    *" debian "*|*" ubuntu "*)
      run_as_root apt-get update
      run_as_root apt-get install -y git python3 build-essential ca-certificates
      ;;
    *" fedora "*)
      run_as_root dnf install -y git python3 make gcc gcc-c++ ca-certificates
      ;;
    *" rhel "*|*" centos "*|*" rocky "*|*" almalinux "*)
      if command -v dnf >/dev/null 2>&1; then
        run_as_root dnf install -y git python3 make gcc gcc-c++ ca-certificates
      else
        run_as_root yum install -y git python3 make gcc gcc-c++ ca-certificates
      fi
      ;;
    *" arch "*|*" manjaro "*)
      run_as_root pacman -Syu --needed --noconfirm git python base-devel ca-certificates
      ;;
    *opensuse*|*suse*|*sles*)
      run_as_root zypper --non-interactive install git python3 make gcc gcc-c++ ca-certificates
      ;;
    *" alpine "*)
      run_as_root apk add --no-cache git python3 make g++ build-base ca-certificates
      ;;
    *)
      err "Automatic prerequisite installation is not configured for '${distro}'."
      err "Install Git, Python 3, make, a C compiler, and a C++ compiler, then rerun this command."
      return 1
      ;;
  esac

  local tool
  for tool in git python3 make cc c++; do
    if ! command -v "$tool" >/dev/null 2>&1; then
      err "Required build tool '$tool' is still missing after package installation."
      return 1
    fi
  done
  info "Linux build prerequisites installed."
}

check_runtime_prereqs() {
  if ! command -v node >/dev/null 2>&1; then
    err "Node.js 22+ is required but not installed. Install Node.js 22 or newer, then rerun this command."
    return 1
  fi

  local major
  major="$(node -p "process.versions.node.split('.')[0]")"
  if [ "$major" -lt 22 ]; then
    err "Node.js 22+ is required (found v$(node -v))."
    return 1
  fi

  if ! command -v npm >/dev/null 2>&1; then
    err "npm is required but not installed. Install the npm package matching your Node.js installation."
    return 1
  fi
}

check_prereqs() {
  local install_system_tools="${1:-yes}"
  if [ "$install_system_tools" = "yes" ]; then
    install_system_prereqs
  else
    if missing_build_tools; then
      warn "One or more native build prerequisites are missing (Git, Python 3, make, C/C++ compiler)."
    fi
  fi
  check_runtime_prereqs
}

install_npm_project() {
  local project_dir="$1"
  local project_name="$2"

  if [ ! -f "$project_dir/package.json" ]; then
    err "$project_name package.json was not found at $project_dir"
    return 1
  fi
  if [ ! -f "$project_dir/package-lock.json" ]; then
    err "$project_name package-lock.json was not found at $project_dir"
    return 1
  fi

  info "Installing $project_name dependencies..."
  npm ci --prefix "$project_dir"
}

install_deps() {
  # The repository contains three independent npm projects. The companion
  # server and client are workspaces and must be installed together from
  # swordcli/ so private @swordcli/shared resolves locally instead of from
  # the public npm registry (which fails with E404).
  install_npm_project "$INSTALL_DIR" "root CLI"
  install_npm_project "$INSTALL_DIR/sword-server" "minimal backend"
  install_npm_project "$INSTALL_DIR/swordcli" "companion workspace"

  info "Building companion API and Web UI..."
  npm run build --prefix "$INSTALL_DIR/swordcli"
}

configure_bash_path() {
  local bashrc="$HOME/.bashrc"
  local path_line

  mkdir -p "$(dirname "$bashrc")"
  touch "$bashrc"
  path_line="export PATH=\"$BIN_DIR:\$PATH\""

  if ! grep -Fqx "$path_line" "$bashrc"; then
    {
      printf '\n# SwordCLI command path\n'
      printf '%s\n' "$path_line"
    } >> "$bashrc"
    info "Added $BIN_DIR to ~/.bashrc."
  else
    info "$BIN_DIR is already configured in ~/.bashrc."
  fi

  # Source the updated Bash configuration for this installer process too.
  # A child installer cannot change the environment of the terminal that
  # launched it; new interactive Bash shells will load this PATH automatically.
  # shellcheck disable=SC1090
  source "$bashrc" || warn "Some commands in ~/.bashrc returned a non-zero status."
  case ":${PATH:-}:" in
    *":$BIN_DIR:"*) ;;
    *) export PATH="$BIN_DIR:${PATH:-}" ;;
  esac
  hash -r 2>/dev/null || true
}

register_bin() {
  mkdir -p "$BIN_DIR"
  cat > "$BIN_DIR/sword" <<EOF
#!/usr/bin/env bash
exec node "$INSTALL_DIR/sword.mjs" "\$@"
EOF
  chmod +x "$BIN_DIR/sword"
  configure_bash_path
  info "Registered 'sword' at $BIN_DIR/sword"
}

init_env() {
  if [ ! -f "$INSTALL_DIR/.env" ] && [ -f "$INSTALL_DIR/swordcli/.env.example" ]; then
    cp "$INSTALL_DIR/swordcli/.env.example" "$INSTALL_DIR/.env"
    info "Created initial $INSTALL_DIR/.env"
  fi
}

cmd_doctor() {
  info "Running Sword-CLI diagnostics..."
  check_prereqs no
  info "Node.js: $(node -v) | npm: $(npm -v) | git: $(git --version 2>/dev/null || echo missing)"
  [ -d "$INSTALL_DIR" ] && info "Install dir: $INSTALL_DIR (OK)" || warn "Install dir missing: $INSTALL_DIR"
  [ -x "$BIN_DIR/sword" ] && info "Binary: $BIN_DIR/sword (OK)" || warn "Binary missing: $BIN_DIR/sword"
  [ -f "$INSTALL_DIR/swordcli/server/dist/index.js" ] && info "Companion API build: OK" || warn "Companion API not built"
  [ -f "$INSTALL_DIR/swordcli/client/dist/index.html" ] && info "Web UI build: OK" || warn "Web UI not built"
}

cmd_update() {
  check_prereqs
  if [ ! -d "$INSTALL_DIR/.git" ]; then
    err "Sword-CLI is not installed at $INSTALL_DIR"
    exit 1
  fi
  info "Updating Sword-CLI (preserving .env and user data)..."
  git -C "$INSTALL_DIR" pull --ff-only
  install_deps
  register_bin
  info "Update complete. Workbench: $WORKBENCH_URL"
}

cmd_uninstall() {
  rm -f "$BIN_DIR/sword"
  if [ -d "$INSTALL_DIR" ]; then
    rm -rf "$INSTALL_DIR"
    info "Removed $INSTALL_DIR and $BIN_DIR/sword"
  else
    info "Sword-CLI is not installed at $INSTALL_DIR"
  fi
}

cmd_install() {
  check_prereqs
  if [ -d "$INSTALL_DIR/.git" ]; then
    info "Existing installation found at $INSTALL_DIR — updating..."
    git -C "$INSTALL_DIR" pull --ff-only
  else
    info "Cloning Sword-CLI into $INSTALL_DIR..."
    git clone "$REPO_URL" "$INSTALL_DIR"
  fi
  install_deps
  register_bin
  init_env
  info "Starting Sword-CLI platform..."
  (cd "$INSTALL_DIR" && ./sword.mjs up) || warn "Run '$BIN_DIR/sword up' to start the platform."
  info "Installation complete!"
  info "Workbench URL: $WORKBENCH_URL"
  info "CLI / TUI:     sword | sword tui"
  if [[ ":$INITIAL_PATH:" != *":$BIN_DIR:"* ]]; then
    warn "PATH was saved in ~/.bashrc. The current parent terminal cannot inherit changes from this installer; use \"$BIN_DIR/sword\" now or open a new terminal to run \"sword\" directly."
  fi
}

case "${1:-install}" in
  --doctor|doctor)       cmd_doctor ;;
  --update|update)       cmd_update ;;
  --uninstall|uninstall) cmd_uninstall ;;
  install|"")            cmd_install ;;
  *)
    echo "Usage: $0 [install|--update|--doctor|--uninstall]"
    exit 1
    ;;
esac
