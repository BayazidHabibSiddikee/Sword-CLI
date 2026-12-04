# Sword Platform Preview 1 — Release Notes

> **Status:** Source preview release. Not a stable production deployment.
> See the Known Limitations section before installing.

## What this release is

**Sword Platform Preview 1** is a source-install preview of the Sword Platform:
a local-first AI agent system with a web control plane and an agentic terminal workbench.

This is not a finished product. It is a substantial, working foundation made available for
developers who want to explore, contribute, or build on top of it. Every significant gap is
documented in `docs/KNOWN_ISSUES.md`.

## Two interfaces, one platform

| Interface | Role |
|---|---|
| **Web workbench + companion API** (`:3553`) | Configure providers, API keys, MCP servers, connections, knowledge, and platform settings |
| **TUI** (`sword`) | Direct agents, execute tasks, run engineering workflows, approve tool calls |

The web workbench and companion API run together on one local service. MCP servers configured in the browser are available to the root TUI through the shared machine-wide config. Provider credentials, agent profiles, knowledge/documents, and skills still have incomplete cross-interface contracts; do not assume every web setting is consumed by the TUI.

## Quick start

```bash
# Clone and install
git clone https://github.com/BayazidHabibSiddikee/Sword-CLI.git
cd Sword-CLI
npm install
npm install --prefix swordcli

# Make sword available globally
npm link
# Start the full local stack (PowerShell, macOS, or Linux)
node sword.mjs up  # builds if needed; starts sword-server :3101 and production companion API/web :3553
node sword.mjs doctor

# Open the web control plane
# Visit http://localhost:3553

# Use the TUI
sword              # interactive agent session
sword --mode security    # security lab
sword --mode embedded    # embedded/firmware mode
sword --mode design      # KiCad + FreeCAD mode
sword tui          # character-flow multi-agent TUI
```

## What works

**Terminal agent**
- Interactive REPL with file editing, command execution, web search, and tool approval
- 8 domain modes: dev, security, sysadmin, embedded, robotics, design, iot, marketing-video
- `/mode`, `/mission`, `/goal`, `/team`, `/copy`, `/web` commands
- `-c` flag to resume the latest session
- MCP server integration (stdio and SSE)

**Web search**
- Headless Chromium (primary, no API key)
- DuckDuckGo HTML fallback
- PixelRAG visual search when running locally

**Engineering Lab** (`sword lab`)
- KiCad CLI 10: DRC, ERC, Gerbers, STEP, BOM, PDF
- Arduino CLI: board discovery, compile, upload
- esptool: ESP32 chip info, flash operations
- ngspice: circuit simulation
- ROS 2 CLI: environment health, node/topic inspection
- FreeCAD: headless STEP/STL export
- Serial port discovery

**Security Lab**
- Engagement scope enforcement (CIDR, time windows, emergency stop)
- `/mission new --mode security` for tracked assessments
- code-security skill: semgrep, gitleaks, trivy, shellcheck, gh-audit, ansible-audit

**Working Team** (planning foundation)
- 16 specialist profiles with tool permissions and RAM estimates
- `/goal "objective"` creates a plan with specialist assignments and resource schedule
- Goals and jobs persist across restarts in `.sword/`

**Web workbench**
- Provider and API key management
- MCP server configuration (writes to `~/.config/sword/mcp.json`)
- Connections: Telegram, Discord, Slack, Webhook, Gmail
- Knowledge base management
- Usage analytics
- Settings

## Platform and packaging

- The supported release artifact is the complete source repository; install with Node.js 22+ on Windows, macOS, or Linux.
- The Electron desktop shell is experimental and not part of this source preview's installer distribution. It currently has no Linux target.
- On Windows, enable Git long paths before cloning: `git config --global core.longpaths true`.

## Known limitations

**Working Team runtime is not complete**
- `/goal` creates job records and schedules — workers do not yet execute independently
- No background worker runtime; no git worktree isolation
- The `/goal status` and `/goal list` commands work; actual parallel execution does not

**Web-to-TUI configuration not fully unified**
- MCP servers: bridged (web → `~/.config/sword/mcp.json` → TUI)
- Provider keys: shared via the backend DB
- Agent profiles, knowledge, and skills: not yet unified across interfaces

**Web workbench product boundaries**
- Production launcher serves the built web client from the companion Express API on port 3553
- Workbench is a configuration dashboard; the separate Agents page edits existing session settings and shared MCP configuration
- Durable global agent profiles independent of execution sessions are not yet implemented; the TUI remains the primary execution interface

**Media tools are optional**
- Some companion tests require `ffmpeg` and `espeak-ng`
- Tests skip gracefully when these are absent

## CI status

The release gates are defined in GitHub Actions:

- Root CLI tests, coverage gate, and package dry-run on Ubuntu
- Companion API tests and production builds on Ubuntu
- Production launcher smoke test on Windows, macOS, and Linux (Platform Compatibility workflow)
- Do not use historical fixed test counts; inspect the workflow runs attached to the exact release commit.

## Full changelog

See [CHANGELOG.md](../CHANGELOG.md) for the complete list of changes.

## Contributing

See [CONTRIBUTING.md](../CONTRIBUTING.md) and [docs/AGENT_WORKSTREAMS.md](AGENT_WORKSTREAMS.md)
for the parallel agent workstream assignments and contribution guidelines.
