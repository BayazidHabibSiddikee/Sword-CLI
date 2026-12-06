# Platform capability detection

SwordCLI detects the host platform and the tools actually available on that host.
The detector is descriptive, not an authorization mechanism: discovering a command
does not grant an agent permission to execute it.

## First increment

- Normalize Node platform identifiers to linux, windows, and macos.
- Resolve executable dependencies from PATH without running them.
- Support optional dependencies and per-tool platform declarations.
- Return a JSON-serializable report for agent context and diagnostics.
- Keep the detector independent from orchestration and platform adapters.

## Contract

detectPlatformCapabilities({ platform, arch, env, tools, probeExecutable }) returns
host metadata, per-tool availability, missing required dependencies, and summary
counts. Tools without a platforms declaration are treated as portable. A tool with
platforms is unsupported outside that list.

The report must never be used as a permission grant. Tool execution continues to
enforce approvals, project boundaries, engagement scope, and hardware safety rules.

## Planned extraction boundaries

- sword-core: orchestration, model/provider interfaces, memory, agent logic,
  capability report contract, and platform-neutral tool registry.
- sword-tools-linux, sword-tools-windows, sword-tools-macos: platform adapters
  and native integrations, each reporting dependencies and capabilities.
- Capability detector: host facts plus detected executable/service/device support.

These are logical boundaries first. Do not split packages or repositories until
imports, runtime dependencies, configuration, tests, and migration paths are mapped.
