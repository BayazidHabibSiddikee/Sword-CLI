# Sword Platform Guide

## Product model

Sword is one local-first agent platform with two intentionally different interfaces.

### Web workbench — control plane

Use the browser to prepare and administer the environment agents will use:

- Configure model providers, API endpoints, and credentials.
- Create and configure agents/personas and their working profiles.
- Add documents and knowledge sources for retrieval.
- Configure APIs, MCP servers, and external integrations.
- Manage skills, projects, and platform settings.
- Inspect the platform's available configuration and persisted resources.

The web workbench should be the control plane, not the primary place for interactive agent execution. The current web Workbench page still includes a tool-enabled chat surface; aligning that page with the control-plane role is also part of the release-preparation work.

### TUI — operational workspace

Use the terminal to perform the actual agentic work:

- Start and direct agent sessions.
- Give agents tasks, constraints, and context.
- Review tool requests and approve or deny actions.
- Work with files, shell commands, web research, MCP tools, and available engineering adapters.
- Track missions and inspect task outputs.

The TUI is the operator-facing execution surface. The web workbench prepares the environment that the TUI consumes.

## Shared platform

The target is one platform with shared configuration and services. The MCP editor now writes the machine-wide `~/.config/sword/mcp.json` file, which the root TUI reads after checking the current project's `.sword/mcp.json`; project-specific configuration intentionally takes precedence. Existing companion-only MCP configuration is migrated on first read. Provider credentials, knowledge documents, agent profiles, and skills still have distinct persistence paths or incomplete cross-interface contracts. Do not assume every web setting is already consumed by the root TUI; each remaining domain needs an explicit bridge and integration test.

A typical local installation exposes:

| Service | Default port | Responsibility |
|---|---:|---|
| Root Sword API | 3101 | Lightweight fallback API/service path |
| Companion API + web workbench | 3553 | Production Express API and built browser control plane on one origin |

Ports can be overridden through the environment variables documented in [SETUP.md](SETUP.md).

## Install and launch

Follow [SETUP.md](SETUP.md) for Node.js requirements, dependency installation, environment setup, startup, and verification.

In short:

```bash
npm install
npm install --prefix swordcli
node sword.mjs up
```

Open `http://localhost:3553` to configure the platform, then run `sword` or `sword tui` to operate agents.

## Preview boundaries

This release target is a complete platform preview, not a claim that every roadmap item is finished.

- The current Working Team implementation includes specialist profiles, resource-aware scheduling, persistent goal/job records, and planning/status commands.
- Independent background worker execution, per-worker Git worktree isolation, live agent-to-agent progress synchronization, integration review, and controlled merge workflows remain roadmap work.
- The release launcher now builds the companion workspace when required, starts the compiled API in production mode, and serves the built web client from Express on the same origin. Cross-platform CI smoke tests verify this launch path.
- Tool availability depends on local dependencies and configured credentials. Use `sword doctor` and the relevant status commands before relying on a tool.
- Cross-interface configuration synchronization is partial. MCP now uses a shared machine-wide file with project-level TUI overrides; providers, knowledge, skills, and agent profiles still require a domain-by-domain audit and integration tests.
- The web Workbench still exposes an agent chat/tool surface even though the intended primary execution interface is the TUI. Re-aligning the Workbench navigation and removing or demoting that execution surface remains a product polish item.

See [KNOWN_ISSUES.md](KNOWN_ISSUES.md) and the [master roadmap](../plan.md) for verified gaps and planned work.
