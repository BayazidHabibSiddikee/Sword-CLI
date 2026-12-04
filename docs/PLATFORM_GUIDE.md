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

The web workbench is not intended to be the primary place for interactive agent execution.

### TUI — operational workspace

Use the terminal to perform the actual agentic work:

- Start and direct agent sessions.
- Give agents tasks, constraints, and context.
- Review tool requests and approve or deny actions.
- Work with files, shell commands, web research, MCP tools, and available engineering adapters.
- Track missions and inspect task outputs.

The TUI is the operator-facing execution surface. The web workbench prepares the environment that the TUI consumes.

## Shared platform

Both interfaces connect to the local Sword services and persisted configuration. A typical local installation exposes:

| Service | Default port | Responsibility |
|---|---:|---|
| Root Sword API | 3101 | Lightweight API/service path used by the launcher |
| Companion API | 3553 | Companion workspace API and persistent application services |
| Web workbench | 3366 | Browser-based control plane |

Ports can be overridden through the environment variables documented in [SETUP.md](SETUP.md).

## Install and launch

Follow [SETUP.md](SETUP.md) for Node.js requirements, dependency installation, environment setup, startup, and verification.

In short:

```bash
npm install
npm install --prefix swordcli
./sword.mjs up
```

Open `http://localhost:3366` to configure the platform, then run `sword` or `sword tui` to operate agents.

## Preview boundaries

This release target is a complete platform preview, not a claim that every roadmap item is finished.

- The current Working Team implementation includes specialist profiles, resource-aware scheduling, persistent goal/job records, and planning/status commands.
- Independent background worker execution, per-worker Git worktree isolation, live agent-to-agent progress synchronization, integration review, and controlled merge workflows remain roadmap work.
- Tool availability depends on local dependencies and configured credentials. Use `sword doctor` and the relevant status commands before relying on a tool.
- The web workbench and TUI share platform configuration, but their feature coverage is not necessarily identical for every subsystem.

See [KNOWN_ISSUES.md](KNOWN_ISSUES.md) and the [master roadmap](../plan.md) for verified gaps and planned work.
