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
  for tool in git python3 make cc c++ curl; do
    if ! command -v "$tool" >/dev/null 2>&1; then
      return 0
    fi
  done
  return 1
}

node_is_22_plus() {
  command -v node >/dev/null 2>&1 || return 1
  local major
  major="$(node -p "process.versions.node.split('.')[0]" 2>/dev/null)" || return 1
  [ "$major" -ge 22 ]
}

install_nodesource_node22() {
  local manager="$1"
  local setup_script
  setup_script="$(mktemp)"

  info "Installing Node.js 22 or newer..."
  local setup_url=""
  case "$manager" in
    apt) setup_url="https://deb.nodesource.com/setup_22.x" ;;
    dnf) setup_url="https://rpm.nodesource.com/setup_22.x" ;;
  esac

  if ! curl -fsSL "$setup_url" -o "$setup_script"; then
    rm -f "$setup_script"
    err "Could not download the Node.js 22 repository setup."
    return 1
  fi

  if ! run_as_root bash "$setup_script"; then
    rm -f "$setup_script"
    return 1
  fi
  rm -f "$setup_script"

  case "$manager" in
    apt) run_as_root apt-get install -y nodejs ;;
    dnf) run_as_root dnf install -y nodejs ;;
  esac
}

install_system_prereqs() {
  local distro="unknown"
  if [ -r /etc/os-release ]; then
    # shellcheck disable=SC1091
    . /etc/os-release
    distro="${PRETTY_NAME:-${ID:-unknown}}"
  fi

  local manager=""
  if command -v apt-get >/dev/null 2>&1; then
    manager="apt"
  elif command -v dnf >/dev/null 2>&1; then
    manager="dnf"
  elif command -v pacman >/dev/null 2>&1; then
    manager="pacman"
  else
    err "Unsupported Linux package manager. SwordCLI's installer supports apt, dnf, and pacman."
    return 1
  fi

  info "Detected $distro using $manager."

  case "$manager" in
    apt)
      if missing_build_tools || ! node_is_22_plus || ! command -v npm >/dev/null 2>&1; then
        info "Installing Linux build tools..."
        run_as_root apt-get update
        run_as_root apt-get install -y git python3 build-essential curl ca-certificates
      fi
      if ! node_is_22_plus || ! command -v npm >/dev/null 2>&1; then
        install_nodesource_node22 "$manager"
      fi
      ;;
    dnf)
      if missing_build_tools || ! node_is_22_plus || ! command -v npm >/dev/null 2>&1; then
        info "Installing Linux build tools..."
        run_as_root dnf install -y git python3 make gcc gcc-c++ curl ca-certificates
      fi
      if ! node_is_22_plus; then
        install_nodesource_node22 "$manager"
      fi
      ;;
    pacman)
      if missing_build_tools || ! node_is_22_plus || ! command -v npm >/dev/null 2>&1; then
        info "Installing Linux build tools and Node.js..."
        run_as_root pacman -Syu --needed --noconfirm git python base-devel curl ca-certificates nodejs npm
      fi
      ;;
  esac

  local tool
  for tool in git python3 make cc c++ curl; do
    if ! command -v "$tool" >/dev/null 2>&1; then
      err "Required tool '$tool' is still missing after package installation."
      return 1
    fi
  done

  if ! node_is_22_plus; then
    err "Node.js 22+ could not be installed automatically on this system."
    return 1
  fi
  if ! command -v npm >/dev/null 2>&1; then
    err "npm is still missing after Node.js installation."
    return 1
  fi

  info "System ready: Node.js $(node -v), npm $(npm -v), native build tools installed."
}

check_runtime_prereqs() {
  if ! command -v node >/dev/null 2>&1; then
    err "Node.js 22+ is required."
    return 1
  fi

  local major
  major="$(node -p "process.versions.node.split('.')[0]")"
  if [ "$major" -lt 22 ]; then
    err "Node.js 22+ is required (found v$(node -v))."
    return 1
  fi

  if ! command -v npm >/dev/null 2>&1; then
    err "npm is required."
    return 1
  fi
}

check_prereqs() {
  local install_system_tools="${1:-yes}"
  if [ "$install_system_tools" = "yes" ]; then
    install_system_prereqs
  else
    if missing_build_tools; then
      warn "One or more native build prerequisites are missing."
    fi
    check_runtime_prereqs
  fi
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
  local dependency_installer="$INSTALL_DIR/scripts/install-dependencies.sh"
  if [ ! -x "$dependency_installer" ]; then
    chmod +x "$dependency_installer" 2>/dev/null || true
  fi
  if [ ! -f "$dependency_installer" ]; then
    err "Dependency installer is missing: $dependency_installer"
    return 1
  fi
  bash "$dependency_installer" --npm-only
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
  local env_file="$INSTALL_DIR/.env"
  if [ ! -f "$env_file" ] && [ -f "$INSTALL_DIR/swordcli/.env.example" ]; then
    cp "$INSTALL_DIR/swordcli/.env.example" "$env_file"
    info "Created initial $env_file"
  fi
  if [ ! -f "$env_file" ]; then
    touch "$env_file"
  fi

  # Generate a key only when it is absent or still the repository placeholder.
  # Never rotate a valid existing key: encrypted provider credentials depend on it.
  node --input-type=module - "$env_file" <<'NODE'
import fs from 'node:fs';
import crypto from 'node:crypto';
const file = process.argv[2];
let content = fs.readFileSync(file, 'utf8');
const match = content.match(/^\s*ENCRYPTION_KEY\s*=\s*(.*?)\s*$/m);
const current = match?.[1]?.replace(/^['"]|['"]$/g, '') ?? '';
if (/^[a-fA-F0-9]{64}$/.test(current)) {
  console.log('[sword] Existing encryption key preserved.');
} else if (!current || current === 'your-64-char-hex-key-here') {
  const key = crypto.randomBytes(32).toString('hex');
  if (match) content = content.replace(match[0], 'ENCRYPTION_KEY=' + key);
  else content += (content.endsWith('\n') || !content ? '' : '\n') + 'ENCRYPTION_KEY=' + key + '\n';
  fs.writeFileSync(file, content, { mode: 0o600 });
  console.log('[sword] Generated a secure local encryption key.');
} else {
  console.error('[sword] Invalid ENCRYPTION_KEY in ' + file + '. It must be exactly 64 hexadecimal characters; existing value was not overwritten.');
  process.exit(1);
}
NODE
  chmod 600 "$env_file"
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
  init_env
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
