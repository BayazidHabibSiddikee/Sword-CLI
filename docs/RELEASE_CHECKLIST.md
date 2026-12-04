# Platform Preview Release Checklist

This checklist applies to the complete Sword platform source release: root TUI/agent runtime, companion API, and web workbench.

## Product scope

- [ ] README explains that the web workbench is the setup/control plane.
- [ ] README explains that the TUI is the operational agentic workspace.
- [ ] Web and TUI are documented as interfaces to the same local platform.
- [ ] Preview limitations are documented without presenting roadmap work as shipped.
- [ ] Installation instructions cover both root and `swordcli/` dependency trees.

## Build and test gates

- [ ] Clean Node.js 22 install succeeds from a fresh clone on Windows, macOS, and Linux.
- [ ] Windows Git checkout succeeds with long paths enabled and no machine-specific symlinks.
- [ ] Root CLI tests pass.
- [ ] Root coverage and package smoke checks pass.
- [ ] Companion API tests pass.
- [ ] Companion server production build passes.
- [ ] Web client production build passes.
- [ ] Media integration tests run with ffmpeg/ffprobe and espeak-ng installed.
- [ ] GitHub Actions is green for the release candidate commit.
- [ ] Platform Compatibility matrix is green on `windows-latest`, `macos-latest`, and `ubuntu-latest`.
- [ ] A cross-platform launcher smoke test starts the root API, companion API, and production web workbench.
- [ ] The documented launch path serves the production-built web client, not Vite's development server.
- [ ] A clean install can build and launch the full platform without relying on developer-only tooling.

## Security and reliability

- [ ] No API keys, access tokens, private documents, or user database files are committed.
- [ ] Logs redact provider credentials and Sword tokens.
- [ ] First-run token handling and local database permissions are reviewed.
- [ ] MCP tools remain behind explicit approval and are documented as external capabilities.
- [ ] Network and hardware operations retain their scope/approval checks.
- [ ] Errors and missing optional dependencies are reported honestly.

## Packaging and documentation

- [ ] Source archive includes the root app, companion workspace, required lockfiles, and documentation.
- [ ] npm package publishing is not used as the complete-platform distribution until the companion workspace is included and installable through that package.
- [ ] SETUP.md matches actual startup commands, ports, and environment variables.
- [ ] CHANGELOG.md describes the exact release candidate contents.
- [ ] Known issues and supported platforms are reviewed.
- [ ] Electron desktop installers are explicitly excluded from this source release unless macOS, Windows, and Linux packaging is separately verified.
- [ ] License and third-party notices are present.

## Release operation

- [ ] Choose the preview version/tag only after the release gates pass.
- [ ] Create an annotated tag from the verified commit.
- [ ] Publish GitHub Release notes with installation and upgrade instructions.
- [ ] Verify the published source archive and install instructions.
- [ ] Announce only after the public release page is live.
