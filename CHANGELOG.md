# Changelog

All notable changes to SwordCLI are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

---

## [Unreleased] — Platform Preview 1 (release/platform-preview-1)

> This is a source preview release. The CLI is stable. The companion web
> workbench and multi-agent working team runtime are functional but incomplete.
> See `docs/KNOWN_ISSUES.md` for the documented gaps.

### Added

**Core CLI and agent engine**
- Interactive REPL with persistent sessions, approval gates, tool execution, and git checkpoints
- Multi-provider LLM routing with fallback (OpenAI-compatible, sword-server, swordcli API, g4f)
- Domain modes: `--mode security | sysadmin | dev | embedded | robotics | design | iot`; `/mode` live switch
- `-c / --continue` flag to resume the most recently modified session
- `/goal` command: creates persistent Goal+Job records with resource-aware scheduling
- `/mission` command: persistent task tracking with findings, artifacts, and Markdown export
- Animated sword banner on startup; bottom bar shows mode, team, session, active workers

**Tool registry and contracts (Phase 1)**
- `cli/tool-registry.js`: 40 built-in tools with category, capabilities, risk, permissions, timeout
- `cli/tool-result.js`: canonical `{ ok, tool, durationMs, payload, error, truncated, sandbox }` shape
- Session versioning (v1 → v2 migration), atomic writes, path-traversal guards
- `cli/engagement.js`: Engagement Manager with CIDR scope enforcement, time windows, emergency stop

**Engineering Lab (Phase 4)**
- KiCad CLI 10: DRC, ERC, Gerber/drill, STEP, BOM, PDF export
- Arduino CLI: board discovery, compile, upload (approval-gated)
- esptool: chip-info, flash-id, read/write flash (approval-gated), erase flash
- ngspice 45: batch netlist simulation with vector parsing
- ROS 2 CLI: doctor, node/topic/service/param/pkg inspection
- FreeCAD 1.1 headless: open-info, STEP/STL export, Python script execution
- Serial port: discovery, udevadm metadata
- `sword lab status` / `sword lab <adapter> <action>` subcommands
- Hardware safety: `requiresHardwareApproval` gate for upload/flash/erase

**Web search**
- Priority chain: PixelRAG (`:30001`) → headless Chromium → DuckDuckGo HTML
- No API key required at any tier

**Working Team foundations (Phase 6)**
- 16 specialist profiles (software-dev, frontend-eng, backend-eng, … cad-mechanical)
- RAM/CPU-aware scheduler reading `/proc/meminfo`; respects `SYSTEM_RESERVE_MB = 512`
- Persistent `Goal` and `Job` store in `.sword/goals/` and `.sword/jobs/`
- Team Leader: `planGoal()` selects specialists by mode + domain keywords

**Companion web workbench (Phase 5)**
- Collapsible sidebar: Workbench, Agents, Missions, Security Lab, Engineering Lab, Knowledge, Connections, Settings
- Workbench is the configuration control plane; agent session configuration is separated from the chat execution surface
- Command palette (Ctrl+K) with fuzzy search
- Connections page: Telegram, Discord, Slack, Webhook, Gmail, MCP connectors
- Obsidian + electric-blue design tokens, consistent across light and dark modes

**MCP configuration bridge**
- Web workbench MCP editor writes to `~/.config/sword/mcp.json`
- Root TUI reads that file as machine-wide fallback after project `.sword/mcp.json`

**Security and engineering skills (21 total)**
- network-recon, web-security, forensics-ir, reverse-engineering, exploit-dev, code-security
- sysadmin, devops-cloud, iot-wireless
- unslop-anything, web-design-craft, documentation-architect
- REA skills: rea-analysis-optimization, rea-changelog-update, rea-ci-tests-audit, rea-tool-design

**Documentation**
- `docs/SETUP.md`: Windows/macOS/Linux source setup, troubleshooting table, env var reference
- `docs/CONTRACTS.md`: tool, session, provider, MCP, and RAG contracts
- `docs/PHASE6_ARCHITECTURE.md`: full design for Phases 6–15 (planning document)
- `docs/KNOWN_ISSUES.md`: verified gaps and integration work remaining
- `plan.md`: 46 completed items, 30 remaining across 7 phases

### Fixed

- CI: OpenBot ghost submodule removed (caused checkout failure)
- CI: `sword-server/node_modules` now installed in root CI job
- CI: generated Sword tokens suppressed in test environments
- CI: PTY integration tests skip on GitHub Actions (`process.env.CI`)
- Banner animation awaited before REPL starts (fixed PTY output corruption)
- `initBottomBar` guards against `undefined` rows (fixed `\x1b[1;NaNr` escape)
- `labResult`: null exit code is now `ok: false, killed: true` (not success)
- `spawnTool`: inherits full `process.env` so ROS 2 / KiCad env vars work
- `sword lab` hardware-write actions require explicit "YES" confirmation
- `fetch_web` / `fetch_web_rendered` enforce engagement scope in security mode
- `sword -c` TDZ crash (used `cwd` before its declaration)
- Swordcli shared package: exports point to compiled JS for production Node
- Media tests: skip gracefully when `ffmpeg` / `espeak-ng` are absent

### Changed

- Production web workbench and companion API now share port `3553`; the launcher builds the client and serves static assets through Express
- Source-install compatibility workflow targets Windows, macOS, and Linux
- API token prefix: `freellmapi-` / `swordcli-` → `sword-`
- Generated tokens suppressed in test environments (`NODE_ENV=test`)
- CI now mandatory for client build and production server smoke test
- CI runs on `push` to `release/**` branches as well as `main`

### Known limitations (see `docs/KNOWN_ISSUES.md`)

- Working Team background worker runtime is not yet implemented (planning only)
- Git worktree isolation per worker is planned, not implemented
- Agent profiles are not yet a shared control-plane resource across web + TUI
- Web Workbench still exposes an agent chat/tool surface although the TUI is the intended primary execution interface
- Agent profiles, knowledge/documents, and skills are not yet fully unified between web control plane and TUI
- Electron desktop shell remains experimental; no Linux installer is configured
- Context compression and self-maintaining RAG are planned features (Phases 10–12)

---

## Previous development (pre-release)

All development prior to `release/platform-preview-1` was committed directly to `main`
as the project was built. See `git log main` for the full history.
