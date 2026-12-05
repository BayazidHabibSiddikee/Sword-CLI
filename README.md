# Sword-CLI

Local-first AI coding & engineering terminal agent with multi-provider routing, hybrid RAG, dual-MCP, and a companion Web UI.

## Platform Status (Testing Preview)

| Platform | Status | Notes |
|---|---|---|
| **Linux** | Passed | Root tests, companion API, Web UI build, and full-stack smoke test green |
| **Windows** | Testing | Dependency installation verified; full test matrix in progress |
| **macOS** | Experimental | Path canonicalization and BSD `script` compatibility fixes pending |

## Requirements

- **Node.js 22+** (`>=22`)
- **Git**

## Installation

### Linux / macOS (Preview)
```bash
bash <(curl -fsSL https://raw.githubusercontent.com/BayazidHabibSiddikee/Sword-CLI/main/scripts/install.sh)
```
Installer management commands:
```bash
~/.sword-cli/scripts/install.sh --doctor
~/.sword-cli/scripts/install.sh --update
~/.sword-cli/scripts/install.sh --uninstall
```

### Windows (PowerShell)
```powershell
irm https://raw.githubusercontent.com/BayazidHabibSiddikee/Sword-CLI/main/scripts/install.ps1 | iex
```

### Manual Setup
```bash
git clone https://github.com/BayazidHabibSiddikee/Sword-CLI.git
cd Sword-CLI
npm install
npm install --prefix swordcli/server
npm install --prefix swordcli/client && npm run build --prefix swordcli/client
npm link
```

## Quick Start

```bash
# Start full stack (Companion API + Web UI on http://127.0.0.1:3553)
./sword.mjs up

# Start interactive CLI / TUI
sword
sword tui
```

## Key Features

- **Multi-Provider Routing**: OpenAI-compatible endpoints (DeepSeek, OpenRouter, Ollama, LM Studio) + built-in `g4f` fallback.
- **Dual MCP**: Connect external MCP servers (`sword mcp add <name> <cmd>`) or expose Sword-CLI's RAG & skills (`sword mcp serve`).
- **Hybrid RAG**: Local BM25 + SQLite FTS5 + TF-IDF index over skills and docs (`npm run rag:index`).
- **Companion Web UI**: Manage API keys (`/keys`), conversations (`/agent`), channels & MCP connectors (`/connections`), and knowledge (`/knowledge`) at `http://127.0.0.1:3553`.

## Configuration

Set variables in `.env` or your environment:
- `OPENAI_API_KEY` / `OPENAI_BASE_URL` — LLM provider credentials
- `SWORD_PERSONA` — Default character persona
- `SWORDCLI_PORT` — Companion server port (default `3553`)

## License

MIT
