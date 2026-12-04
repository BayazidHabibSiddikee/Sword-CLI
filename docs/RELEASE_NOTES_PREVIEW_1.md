# Sword Platform Preview 1 — Release Notes

> **Status:** Source preview release. Not a stable production deployment.
> See the Known Limitations section before installing.

## What this release is

**Sword Platform Preview 1** is the first complete, installable release of the Sword Platform:
a local-first AI agent system with a web control plane and an agentic terminal workbench.

This is not a finished product. It is a substantial, working foundation made available for
developers who want to explore, contribute, or build on top of it. Every significant gap is
documented in `docs/KNOWN_ISSUES.md`.

## Two interfaces, one platform

| Interface | Role |
|---|---|
| **Web workbench** (`:3366`) | Configure providers, API keys, MCP servers, connections, knowledge, and platform settings |
| **TUI** (`sword`) | Direct agents, execute tasks, run engineering workflows, approve tool calls |

The web workbench and the TUI share the same backend. MCP servers configured in the browser
are available to the TUI. Provider keys set in the web UI are used by the TUI agent.

## Quick start

```bash
# Clone and install
git clone https://github.com/BayazidHabibSiddikee/Sword-CLI.git
cd Sword-CLI
npm install
npm install --prefix swordcli

# Make sword available globally
npm link
source ~/.bashrc   # or restart your terminal

# Start everything
sword up           # starts sword-server :3101, swordcli API :3553, web UI :3366
sword doctor       # diagnose any issues

# Open the web control plane
sword web          # or visit http://localhost:3366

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

## Known limitations

**Working Team runtime is not complete**
- `/goal` creates job records and schedules — workers do not yet execute independently
- No background worker runtime; no git worktree isolation
- The `/goal status` and `/goal list` commands work; actual parallel execution does not

**Web-to-TUI configuration not fully unified**
- MCP servers: bridged (web → `~/.config/sword/mcp.json` → TUI)
- Provider keys: shared via the backend DB
- Agent profiles, knowledge, and skills: not yet unified across interfaces

**Web workbench is not production-ready**
- Default launch uses Vite development server
- Production static serving via Express is documented but not the default launcher

**Media tools are optional**
- Some companion tests require `ffmpeg` and `espeak-ng`
- Tests skip gracefully when these are absent

## CI status

The following must pass before the PR is merged to main:

- ✅ Root CLI: 528+ tests, coverage gate, pack dry-run
- ✅ Companion server: 480+ tests including media tests (requires ffmpeg + espeak-ng)
- ✅ TypeScript type-check
- ✅ Companion server production build
- ✅ Web client production build
- ✅ Production server smoke test (starts, serves `/api/ping`, serves built client)

## Full changelog

See [CHANGELOG.md](../CHANGELOG.md) for the complete list of changes.

## Contributing

See [CONTRIBUTING.md](../CONTRIBUTING.md) and [docs/AGENT_WORKSTREAMS.md](AGENT_WORKSTREAMS.md)
for the parallel agent workstream assignments and contribution guidelines.
