#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${SWORD_REPO_URL:-https://github.com/BayazidHabibSiddikee/Sword-CLI.git}"
REPO_REF="${SWORD_REPO_REF:-}"
INSTALL_DIR="${SWORD_HOME:-$HOME/.sword-cli}"
BIN_DIR="${SWORD_BIN_DIR:-$HOME/.local/bin}"
WORKBENCH_PORT="${SWORD_BACKEND_PORT:-${SWORD_WEB_PORT:-3553}}"
WORKBENCH_URL="http://127.0.0.1:${WORKBENCH_PORT}/"

info() { printf "\033[1;32m[sword]\033[0m %s\n" "$*"; }
warn() { printf "\033[1;33m[sword]\033[0m %s\n" "$*"; }
err()  { printf "\033[1;31m[sword]\033[0m %s\n" "$*" >&2; }

check_prereqs() {
  if ! command -v git >/dev/null 2>&1; then
    err "git is required but not installed."
    exit 1
  fi
  if ! command -v node >/dev/null 2>&1; then
    err "Node.js 22+ is required but not installed."
    exit 1
  fi
  local major
  major="$(node -p "process.versions.node.split('.')[0]")"
  if [ "$major" -lt 22 ]; then
    err "Node.js 22+ is required (found v$(node -v))."
    exit 1
  fi
  if ! command -v npm >/dev/null 2>&1; then
    err "npm is required but not installed."
    exit 1
  fi
}

install_deps() {
  info "Installing root CLI dependencies..."
  npm ci --prefix "$INSTALL_DIR"
  if [ -f "$INSTALL_DIR/swordcli/package-lock.json" ]; then
    info "Installing companion workspace dependencies from its lockfile..."
    npm ci --prefix "$INSTALL_DIR/swordcli"
    info "Building companion server and Web UI..."
    npm run build --prefix "$INSTALL_DIR/swordcli"
  fi
}

register_bin() {
  mkdir -p "$BIN_DIR"
  cat > "$BIN_DIR/sword" <<EOF
#!/usr/bin/env bash
exec node "$INSTALL_DIR/sword.mjs" "\$@"
EOF
  chmod +x "$BIN_DIR/sword"
  if [[ ":$PATH:" != *":$BIN_DIR:"* ]]; then
    warn "Add $BIN_DIR to your PATH (e.g. export PATH=\"$BIN_DIR:\$PATH\")."
  fi
  info "Registered 'sword' at $BIN_DIR/sword"
}

init_env() {
  local env_file="$INSTALL_DIR/swordcli/.env"
  if [ ! -f "$env_file" ]; then
    mkdir -p "$(dirname "$env_file")"
    if [ -f "$INSTALL_DIR/.env" ]; then
      chmod 600 "$INSTALL_DIR/.env"
      cp "$INSTALL_DIR/.env" "$env_file"
    elif [ -f "$INSTALL_DIR/swordcli/.env.example" ]; then
      cp "$INSTALL_DIR/swordcli/.env.example" "$env_file"
    else
      : > "$env_file"
    fi
    chmod 600 "$env_file"
    info "Created initial $env_file"
  fi
}

ensure_encryption_key() {
  local env_file="$INSTALL_DIR/swordcli/.env"
  node - "$env_file" <<'NODE'
const fs = require('node:fs');
const crypto = require('node:crypto');
const envFile = process.argv[2];
const lines = fs.readFileSync(envFile, 'utf8').split(/\r?\n/);
const keyLines = lines
  .map((line, index) => ({ line, index }))
  .filter(({ line }) => /^\s*ENCRYPTION_KEY\s*=/.test(line));

if (keyLines.length > 1) {
  throw new Error(`Multiple ENCRYPTION_KEY entries found in ${envFile}`);
}

const current = keyLines[0]?.line.match(/^\s*ENCRYPTION_KEY\s*=\s*(.*?)\s*$/)?.[1]
  ?.replace(/^(['"])(.*)\1$/, '$2');
if (current && current !== 'your-64-char-hex-key-here' && !/^[a-f0-9]{64}$/i.test(current)) {
  throw new Error(`Invalid ENCRYPTION_KEY in ${envFile}; expected 64 hexadecimal characters`);
}

if (!current || current === 'your-64-char-hex-key-here') {
  const key = crypto.randomBytes(32).toString('hex');
  if (keyLines.length) {
    lines[keyLines[0].index] = lines[keyLines[0].index].replace(/=.*/, `=${key}`);
  } else {
    lines.push(`ENCRYPTION_KEY=${key}`);
  }
  fs.writeFileSync(envFile, lines.join('\n'), { mode: 0o600 });
  console.log('Generated a local encryption key.');
}

fs.chmodSync(envFile, 0o600);
NODE
}

cmd_doctor() {
  info "Running Sword-CLI diagnostics..."
  check_prereqs
  info "Node.js: $(node -v) | npm: $(npm -v) | git: $(git --version)"
  if [ -d "$INSTALL_DIR" ]; then
    info "Install dir: $INSTALL_DIR (OK)"
  else
    warn "Install dir missing: $INSTALL_DIR"
  fi
  if [ -x "$BIN_DIR/sword" ]; then
    info "Binary: $BIN_DIR/sword (OK)"
  else
    warn "Binary missing: $BIN_DIR/sword"
  fi
  if [ -f "$INSTALL_DIR/swordcli/client/dist/index.html" ]; then
    info "Web UI build: OK"
  else
    warn "Web UI not built"
  fi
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
  ensure_encryption_key
  register_bin
  info "Update complete."
  if [[ "${SWORD_INSTALL_SKIP_START:-0}" != "1" ]]; then
    (cd "$INSTALL_DIR" && ./sword.mjs up) || warn "Run '$BIN_DIR/sword up' to start the platform."
    open_workbench
  else
    info "Platform startup skipped (SWORD_INSTALL_SKIP_START=1)."
  fi
}

open_workbench() {
  local url="$WORKBENCH_URL"
  local ready=0
  info "Waiting for the local Workbench..."
  for _ in {1..30}; do
    if node -e "fetch('http://127.0.0.1:' + (process.env.SWORD_BACKEND_PORT || process.env.SWORD_WEB_PORT || '3553') + '/api/ping').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" >/dev/null 2>&1; then
      ready=1
      break
    fi
    sleep 1
  done

  info "Workbench URL: $url"
  if [ "$ready" -ne 1 ]; then
    warn "The Workbench is still starting. Open the URL above in your browser when ready."
    return
  fi
  if [ "${SWORD_OPEN_BROWSER:-1}" = "0" ]; then
    info "Browser launch disabled (SWORD_OPEN_BROWSER=0)."
    return
  fi

  if [ -n "${WSL_DISTRO_NAME:-}" ] && command -v cmd.exe >/dev/null 2>&1; then
    cmd.exe /c start "" "$url" >/dev/null 2>&1 &
    info "Opened the Workbench in your Windows browser."
  elif [ "$(uname -s)" = "Darwin" ] && command -v open >/dev/null 2>&1; then
    open "$url" >/dev/null 2>&1 &
    info "Opened the Workbench in your browser."
  elif [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] && command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$url" >/dev/null 2>&1 &
    info "Opened the Workbench in your browser."
  else
    warn "No graphical browser detected. On a headless/SSH system, open this URL from a browser on the same machine or use an SSH tunnel."
    info "SSH tunnel example: ssh -L ${WORKBENCH_PORT}:127.0.0.1:${WORKBENCH_PORT} user@host"
  fi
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
    if [[ -n "$REPO_REF" ]]; then
      git clone --branch "$REPO_REF" "$REPO_URL" "$INSTALL_DIR"
    else
      git clone "$REPO_URL" "$INSTALL_DIR"
    fi
  fi
  install_deps
  register_bin
  init_env
  ensure_encryption_key
  if [[ "${SWORD_INSTALL_SKIP_START:-0}" != "1" ]]; then
    info "Starting Sword-CLI platform..."
    (cd "$INSTALL_DIR" && ./sword.mjs up) || warn "Run '$BIN_DIR/sword up' to start the platform."
  else
    info "Platform startup skipped (SWORD_INSTALL_SKIP_START=1)."
  fi
  info "Installation complete!"
  if [[ "${SWORD_INSTALL_SKIP_START:-0}" != "1" ]]; then open_workbench; fi
  info "After configuring and testing a provider, start the agent with: sword"
  info "Workbench: $WORKBENCH_URL"
  info "CLI / TUI: sword | sword tui"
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
