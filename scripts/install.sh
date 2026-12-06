#!/usr/bin/env bash
set -euo pipefail

REPO_URL="\${SWORD_REPO_URL:-https://github.com/BayazidHabibSiddikee/Sword-CLI.git}"
INSTALL_DIR="\${SWORD_HOME:-$HOME/.sword-cli}"
BIN_DIR="\${SWORD_BIN_DIR:-$HOME/.local/bin}"
WORKBENCH_URL="http://127.0.0.1:3553"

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
  if [ ! -f "$INSTALL_DIR/.env" ] && [ -f "$INSTALL_DIR/swordcli/.env.example" ]; then
    cp "$INSTALL_DIR/swordcli/.env.example" "$INSTALL_DIR/.env"
    info "Created initial $INSTALL_DIR/.env"
  fi
}

cmd_doctor() {
  info "Running Sword-CLI diagnostics..."
  check_prereqs
  info "Node.js: $(node -v) | npm: $(npm -v) | git: $(git --version)"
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
}

case "\${1:-install}" in
  --doctor|doctor)       cmd_doctor ;;
  --update|update)       cmd_update ;;
  --uninstall|uninstall) cmd_uninstall ;;
  install|"")            cmd_install ;;
  *)
    echo "Usage: $0 [install|--update|--doctor|--uninstall]"
    exit 1
    ;;
esac
