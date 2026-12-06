# SwordCLI Linux Preview

SwordCLI's first public preview is scoped to Linux.

## Included

- CLI and interactive TUI
- Local companion API and browser workbench
- Provider configuration and local-first operation
- MCP integrations and local knowledge retrieval
- Account/device authentication foundation
- Existing approval and workspace safeguards

## Not included

- Windows or macOS support
- Remote shared sessions
- Remote agent execution
- Publicly exposed companion API

Remote `/api/sword` and `/api/agent` requests remain fail-closed. Account/device authentication is not a substitute for the still-unimplemented shared-session ownership, event synchronization, tool-approval, and workspace-allowlist system.

## Requirements

- Linux
- A Linux distribution using `apt`, `dnf`, or `pacman`
- The installer automatically installs Node.js 22+, npm, Git, Python 3, `make`, and C/C++ build tools when missing (administrator privileges may be requested)

## Install

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/BayazidHabibSiddikee/Sword-CLI/main/scripts/install.sh)
```

## Validation

The latest main-branch Linux source-install job passed root CLI tests, companion API tests, production API/client build, and production smoke. This is a public testing preview, not a stable 1.0 release. Back up your data and review changes before updating.
