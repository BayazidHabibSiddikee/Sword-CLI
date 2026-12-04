# SwordCLI — Setup Guide

> Release target: complete source-based platform preview. CI verifies Ubuntu 22.04+ with Node.js 22. macOS may work but is not yet a release-tested platform.

## Requirements

| Dependency | Version | Notes |
|---|---|---|
| Node.js | ≥ 22 | `node --version` |
| npm | ≥ 10 | bundled with Node 22 |
| Git | any | for session checkpoints |
| Chromium | any | Optional; used by browser-backed workflows |
| ffmpeg + ffprobe | recent | Required for video-editing tools |
| espeak-ng | recent | Required for generated voice notifications |

## 1. Clone and install

```bash
git clone https://github.com/BayazidHabibSiddikee/Sword-CLI.git
cd Sword-CLI
npm install
```

This installs the **TUI and root agent runtime**. The web control plane and companion API have a separate dependency set:

```bash
npm install --prefix swordcli
```

## 2. Make `sword` available globally

```bash
npm link
source ~/.bashrc   # adds ~/.npm-global/bin to PATH
sword --version    # should print 1.0.0
```

If `~/.npm-global/bin` is already on your PATH, `npm link` is enough.

## 3. Start the complete local platform

```bash
sword up           # starts API services and web control plane
sword status       # verify all services are up
sword doctor       # diagnose any problems
```

Open **http://localhost:3366** in your browser. Use the web workbench to configure the companion platform's providers, agents/personas, documents and knowledge, APIs, MCP servers, skills, integrations, and projects. Use the TUI (`sword` or `sword tui`) to direct agents and execute work. Important: some settings still use separate stores. In particular, MCP servers configured in the web UI are not automatically loaded by the root TUI yet; see [Platform Guide](PLATFORM_GUIDE.md) before assuming a setting is shared.

## 4. Run without the full stack

`sword` works without any background services — it falls back to the g4f free provider for chat, but loses tool support (file read/write, shell commands). For full tool support you need at least `sword-server` running:

```bash
sword --mode dev "explain this codebase"   # starts sword-server automatically
```

## 5. Configure a provider (optional but recommended)

Add an API key in the web UI at **http://localhost:3366/keys**, or set env vars:

```bash
export OPENAI_API_KEY=sk-...            # any OpenAI-compatible key
export OPENAI_BASE_URL=https://api.openai.com/v1
export OPENAI_MODEL=gpt-4o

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
| `sword: command not found` | `npm link && source ~/.bashrc` |
| `Cannot access 'cwd' before initialization` | Update to latest main: `git pull && npm link` |
| `No provider available` | Run `sword doctor` for exact steps |
| `sword -c` finds no sessions | Sessions are saved in `PROJECT/.sword/*.json` — only appear after you use `--session NAME` |
| swordcli tests fail | Run `npm install --prefix swordcli` first |
| TypeScript errors in swordcli | Run `cd swordcli/server && npx tsc --noEmit` to see them |
| Web UI blank at :3366 | Run `sword up` first, then `sword web` |

## 9. Environment variables reference

| Variable | Default | Purpose |
|---|---|---|
| `OPENAI_BASE_URL` | — | LLM provider endpoint |
| `OPENAI_API_KEY` | — | LLM provider key |
| `OPENAI_MODEL` | auto | Pin a specific model |
| `SWORD_MODEL` | — | Same as `--model` for all sessions |
| `SWORD_PERSONA` | — | Default persona (same as `--persona`) |
| `SWORD_WEB_PORT` | 3366 | Web UI port |
| `SWORD_API_PORT` | 3101 | sword-server port |
| `SWORD_BACKEND_PORT` | 3553 | swordcli API port |
| `PIXELRAG_SEARCH_URL` | :30001 | PixelRAG search endpoint |
| `PIXELRAG_DIR` | ~/Documents/projects/PixelRAG | PixelRAG install path |
| `SWORD_CHROMIUM` | auto-detected | Override chromium binary |
| `SWORD_START_OLLAMA` | 0 | Set to 1 to auto-start Ollama |
