# Changelog

All notable changes to Sword are documented here.

## Unreleased — Platform Preview 1 preparation

### Product direction
- Clarify the web workbench as the control plane for provider, agent, document, API, MCP, skill, integration, and project setup.
- Clarify the TUI as the operational interface for directing agents and performing agentic work.
- Document the intended shared-platform contract and explicitly record configuration domains that still use separate stores.

### Reliability and release engineering
- Fix MCP timeout handling so awaited timeout promises keep the Node.js event loop alive until their deadline.
- Standardize the error message when removing an MCP server from a missing configuration.
- Bridge web-managed MCP servers to `~/.config/sword/mcp.json`, with legacy config migration and project-level TUI override semantics.
- Add ffmpeg and espeak-ng to the companion CI environment for media integration tests.
- Make companion server and web client production builds mandatory CI gates.

### Documentation
- Update README and setup instructions for the complete platform installation.
- Add a platform guide and release checklist.
- Remove stale hard-coded test counts from setup instructions.

### Known preview limitations
- Independent background worker execution, per-worker Git worktree isolation, agent progress synchronization, integration review, and controlled merging are not complete.
- Release remains blocked until the full CI workflow and clean-install smoke test pass.
