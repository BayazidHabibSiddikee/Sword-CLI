# Known Issues and Verified Gaps

> This is a source-inspection snapshot, not a live issue tracker. Re-check before acting: the repository changes frequently, and older audit documents contain claims that are no longer true.

## 1. Confirmed documentation/repository issues

### K-01 — Historical remediation plan contains stale defect claims
`docs/limitations_plan.md` describes the loop guard and atomic overwrite as unfinished. Current source has the loop accounting in `cli/executor.js`, with regression coverage in `test/loop-detection.test.js`; `cli/tools.js` imports `rename` and documents atomic overwrite, with coverage in `test/tools-atomic-write.test.js`. Treat the old plan as historical, not as current implementation instructions.

### K-02 — Legacy Character Flow mission plan is not the current product plan
`docs/mission_plan.md` describes a separate Character Flow product and a planned folder layout that does not match the current root repo. Keep it only as historical context; use root `plan.md` for current priorities.

### K-03 — Companion workspace README carries upstream product identity
`swordcli/README.md` contains upstream repository, domain, release, and provider claims. It can mislead contributors into treating the nested workspace as an independently maintained upstream project. Root README and current architecture docs should be authoritative for this repository.

### K-04 — Persistent global agent profiles are not yet implemented
The Workbench has been changed to a configuration dashboard, and the separate Agents page edits existing session settings (model, system prompt, turn limits, denied tools) and shared MCP configuration without exposing the chat execution surface. New sessions and agentic execution remain TUI-first. What is still missing is a durable, global agent-profile resource that can be created and managed independently of an execution session, then consumed consistently by the TUI.

### K-05 — Cross-platform launcher still needs full release-matrix verification
The release branch now starts the compiled companion API in production mode and serves the built client from Express on the same origin (default port 3553). The launcher also uses Windows process-tree termination and Windows-aware executable lookup. The Platform Compatibility workflow is the release gate for clean Windows, macOS, and Linux installs and full-stack startup; do not claim an OS supported until its matrix job is green.

### K-06 — Agent profiles are not yet a shared control-plane resource
The companion web agent API stores per-session model, system prompt, tool allow/deny, character, and voice settings in its own database. The root TUI loads personas and working specialists from its own source/config paths. There is not yet a durable agent-profile contract that the web control plane can configure and the root TUI can consume. Separate persistent agent profiles from execution sessions and add cross-interface tests.

### K-07 — MCP configuration bridge is implemented; cross-platform verification remains
The release branch writes web-managed MCP servers to the machine-wide Sword MCP config, which the root TUI reads after project `.sword/mcp.json`. Legacy companion config is migrated on first read. The bridge has a regression test; the Windows/macOS/Linux release matrix must also pass.

## 2. Product capabilities not yet verified as dedicated integrations

The CLI has generic command execution and MCP support, but this audit did not verify dedicated, structured adapters for the following specialist toolchains:
- Security: Nmap, TShark, OWASP ZAP, Nuclei, ffuf, testssl.sh, Semgrep, Gitleaks, Trivy, YARA, Ghidra, GDB.
- Embedded: Arduino CLI, ESP-IDF, esptool, PlatformIO, OpenOCD, STM32CubeCLT, avrdude.
- Electronics: KiCad CLI, ngspice, sigrok-cli.
- Robotics/CAD: ROS 2 CLI, colcon, Gazebo, FreeCAD, OpenSCAD.

Do not describe these as built-in features until there is an adapter, dependency detection, schema validation, permission enforcement, structured output, tests, and documentation.

## 3. Architecture work still needed

- Establish the tool registry contract and migrate built-in tools incrementally.
- Formalize project/mission context and structured evidence.
- Map duplicate or overlapping memory/skill implementations before consolidation.
- Define the API boundary between root CLI, `sword-server/`, and `swordcli/server/`.
- Unify configuration and profile contracts across web and TUI for providers, agent profiles, documents/knowledge, MCP, and skills; verify each domain with integration tests.
- Reconcile package requirements and the install story for the root CLI and companion workspace.
- Add a repeatable end-to-end smoke test for the launcher and companion UI.

## 4. Cross-platform and packaging notes

- The supported distribution target for this preview is a Node.js source install (Node 22+) with the TUI, companion API, and browser workbench.
- The Electron desktop shell is experimental, has no committed desktop lockfile, and currently configures macOS ARM64 and Windows x64 only; there is no Linux desktop installer. Do not advertise Electron installers as part of this release.
- Windows Git checkout needs `core.longpaths=true`; the compatibility workflow sets this before checkout. Machine-specific absolute symlinks have been removed from the release branch.
- Native SQLite dependencies must install and load on each supported OS; the compatibility workflow verifies this by running tests and starting the real services.

## 5. Verification notes

Current source includes:
- `cli/executor.js` for loop detection, bounded read-only execution, sequential mutation handling, and ordered result folding.
- `cli/tools.js` for local tool definitions and file/command execution.
- `test/loop-detection.test.js` and `test/tools-atomic-write.test.js` for regressions associated with previously documented defects.

This note is a source-inspection snapshot. The release candidate is not ready until the latest CI and Platform Compatibility workflow runs are green on all three operating systems.
