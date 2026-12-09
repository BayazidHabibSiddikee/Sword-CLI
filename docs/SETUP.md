# SwordCLI — Setup Guide

> Release target: complete source-based platform preview on Windows, macOS, and Linux with Node.js 22+. The Platform Compatibility workflow tests clean installs, test suites, production builds, and startup on all three operating systems. Do not treat the separate Electron desktop shell as a supported installer in this source release.

## Requirements

| Dependency | Version | Notes |
|---|---|---|
| Node.js | ≥ 22 | `node --version` |
| npm | ≥ 10 | bundled with Node 22 |
| Git | any | for session checkpoints |
| Chromium | any | Optional; used by browser-backed workflows |
| ffmpeg + ffprobe | recent | Required for video-editing tools |
| espeak-ng | recent | Required for generated voice notifications |

## Quick install (Linux)\n\nThe recommended native installation uses the official SwordCLI installer hosted on the product domain. It installs the CLI/TUI and local Workbench; Docker is not required.\n\n```bash\ncurl -fsSL https://cli.swordhall.tech/install | bash\n```\n\nThe installer requires Git, Node.js 22 or newer, and npm. Some systems may need Python 3, `make`, and a C/C++ compiler for native dependencies. It creates a local encryption key for the companion service and starts the Workbench for provider setup.\n\nFor updates, diagnostics, and removal, use the installed installer at `~/.sword-cli/scripts/install.sh` with `--update`, `--doctor`, or `--uninstall`.\n\n## Manual source installation\n\n### 1. Clone and install

```bash
# On Windows, enable long Git paths before cloning (PowerShell):
# git config --global core.longpaths true

git clone https://github.com/BayazidHabibSiddikee/Sword-CLI.git
cd Sword-CLI
npm ci
```

This installs the **TUI and root agent runtime**. The web control plane and companion API have a separate dependency set:

```bash
npm ci --prefix sword-server
npm ci --prefix swordcli
```

## 2. Make `sword` available globally

```bash
npm link
sword --version    # should print 1.0.0
```

`npm link` registers the `sword` command with npm's global prefix. On Windows, restart PowerShell if the command is not yet on PATH; check `npm config get prefix` and add that directory to PATH if necessary.

## 3. Start the local platform and complete first-run setup

The Linux/macOS installer starts the companion API and Workbench, then attempts to open the local setup page in your browser. The browser launch is optional: on a headless or SSH host, use the printed URL or create an SSH tunnel.

For a manual source install:

```bash
node sword.mjs up
node sword.mjs status
node sword.mjs doctor
```

Open **http://127.0.0.1:3553/**. A fresh installation is routed to the first-run setup guide until at least one enabled provider passes a health check. In the Workbench:

1. Open **Configure provider** and add an API key, a supported keyless provider, or a custom OpenAI-compatible endpoint.
2. Return to setup and select **Test providers**.
3. Confirm that at least one provider reports **Healthy**.
4. Then launch the agent with `sword` (or `sword tui`).

Provider credentials are saved by the companion API and encrypted at rest. Web UI and TUI use the same local provider configuration; do not add the same key to a second CLI configuration file. The Workbench stays bound to loopback by default. Do not expose it directly to the public internet.

The Workbench also manages models, documents and knowledge, APIs, MCP servers, skills, integrations, and projects. MCP servers configured in the web UI are shared with the TUI. Agent profiles, knowledge/documents, and skills are not yet fully unified; see [Platform Guide](PLATFORM_GUIDE.md) for the exact boundaries.

For SSH access, run this on your local computer:

```bash
ssh -L 3553:127.0.0.1:3553 user@host
```

Then open **http://127.0.0.1:3553/** locally.

## 4. Run the agent

The agent requires a working provider. If no enabled provider has passed its health check, `sword` and `sword tui` direct you back to the Workbench instead of starting a chat-only session with no usable tools.

```bash
sword --mode dev "explain this codebase"
```

## 5. Configure a provider (required unless using an external endpoint)

Add a provider in the Workbench at **http://127.0.0.1:3553/keys**. Use **Get API key** beside a provider to open its official key-management page. You can also set environment variables for an external OpenAI-compatible endpoint:

```bash
# macOS / Linux:
export OPENAI_API_KEY=sk-...            # any OpenAI-compatible key
export OPENAI_BASE_URL=https://api.openai.com/v1
export OPENAI_MODEL=gpt-4o

# Windows PowerShell:
# $env:OPENAI_API_KEY = 'sk-...'
# $env:OPENAI_BASE_URL = 'https://api.openai.com/v1'
# $env:OPENAI_MODEL = 'gpt-4o'

# Or use the local backend directly:
export SWORDCLI_BASE_URL=http://127.0.0.1:3553
# (token is read automatically from the local DB)
```

## 6. Verify the installation

```bash
# Root CLI tests
npm test

# swordcli workspace tests
npm test --prefix swordcli

# TypeScript type-check
(cd swordcli/server && npx tsc --noEmit)

# Full CI smoke (pack dry-run + coverage)
npm run ci
```

Do not rely on fixed historical test counts. A release candidate must have a green GitHub Actions run for both jobs: root tests/coverage/package smoke, companion server tests and build, and the web client production build. The media integration tests require ffmpeg and espeak-ng.

## 7. Use a domain mode

```bash
sword --mode security    # security lab: network-recon, web-security, forensics
sword --mode embedded    # embedded: ESP32, STM32, KiCad, serial
sword --mode design      # electronics: KiCad PCB, FreeCAD, STEP/STL
sword --mode iot         # IoT: MQTT, BLE, serial, ESP32
sword --mode sysadmin    # Linux admin: docker, kubectl, ansible
sword --mode robotics    # ROS2, Gazebo, mechatronics
```

## 8. Troubleshooting

| Problem | Fix |
|---|---|
| `sword: command not found` | Run `npm link`, restart the terminal, and add the directory from `npm config get prefix` to PATH if needed (Windows PowerShell and Unix shells). |
| `Cannot access 'cwd' before initialization` | Update to latest main: `git pull && npm link` |
| `No provider available` | Run `sword doctor` for exact steps |
| `sword -c` finds no sessions | Sessions are saved in `PROJECT/.sword/*.json` — only appear after you use `--session NAME` |
| swordcli tests fail | Run `npm install --prefix swordcli` first |
| TypeScript errors in swordcli | Run `cd swordcli/server && npx tsc --noEmit` to see them |
| Web UI unavailable at :3553 | Run `node sword.mjs up`, then inspect `node sword.mjs logs` |

## 9. Environment variables reference

| Variable | Default | Purpose |
|---|---|---|
| `OPENAI_BASE_URL` | — | LLM provider endpoint |
| `OPENAI_API_KEY` | — | LLM provider key |
| `OPENAI_MODEL` | auto | Pin a specific model |
| `SWORD_MODEL` | — | Same as `--model` for all sessions |
| `SWORD_PERSONA` | — | Default persona (same as `--persona`) |
| `SWORD_WEB_PORT` | 3553 | Compatibility alias for the companion API + web port |
| `SWORD_API_PORT` | 3101 | sword-server port |
| `SWORD_BACKEND_PORT` | 3553 | Companion API + production web workbench port (takes precedence over `SWORD_WEB_PORT`) |
| `SWORD_OPEN_BROWSER` | 1 | Set to `0` to skip automatic browser launch after install/update |
| `PIXELRAG_SEARCH_URL` | :30001 | PixelRAG search endpoint |
| `PIXELRAG_DIR` | ~/Documents/projects/PixelRAG | PixelRAG install path |
| `SWORD_CHROMIUM` | auto-detected | Override chromium binary |
| `SWORD_START_OLLAMA` | 0 | Set to 1 to auto-start Ollama |
