# SwordCLI

**Built for hackers and engineers. Open to everyone.**

A local-first AI command center for builders, researchers, students, makers, and curious people who want to understand and improve technology.

SwordCLI is an extensible terminal-based AI agent and companion platform designed to help technical people think, build, investigate, automate, and learn. It brings AI models, engineering workflows, coding tools, knowledge retrieval, and agent integrations into one workspace that you control.

It is designed for people who work close to real systems: software developers, mechatronics and electronics engineers, robotics builders, researchers, students, makers, system administrators, and security practitioners.

Security features are intended only for systems you own or are explicitly authorized to assess.

## Project status

SwordCLI is preparing its **0.2.1-rc1 release candidate**. It remains a testing preview, not a stable production release. Breaking changes may occur.

| Platform | Status | Notes |
| --- | --- | --- |
| Linux | Primary preview target | Native CLI/TUI and optional Docker deployment |
| Windows | Compatibility testing | Platform-specific behavior and support may vary |
| macOS | Compatibility testing | Platform-specific behavior and support may vary |

See [swordcli/RC1-RELEASE-MANIFEST.md](swordcli/RC1-RELEASE-MANIFEST.md) and [swordcli/DEPLOYMENT.md](swordcli/DEPLOYMENT.md) for the exact release evidence and known limitations.

## What SwordCLI is for

- **Engineering and making:** workflows around electronics, embedded systems, robotics, automation, simulation, and technical problem-solving.
- **Software development:** understand repositories, write and review code, debug failures, and run tests.
- **Ethical security research:** organize authorized reconnaissance, security checks, findings, and reports.
- **Knowledge and research:** search local documentation and project knowledge through hybrid retrieval.
- **Agentic workflows:** connect tools and MCP servers, delegate bounded tasks, and organize work from the terminal.
- **Local-first control:** use compatible model providers while keeping the companion service bound to localhost by default.

## Key features

### Agent workspace

- Interactive CLI and TUI agent.
- Shared agent sessions between the terminal and companion Web UI.
- Persistent conversation history and session synchronization.
- Session model and tool allow/deny policy synchronization.
- Explicit local-only session mode when Web synchronization is not needed.
- Tool approval gates for sensitive operations.

### Cron scheduler

- Persistent scheduled jobs and execution history.
- Timezone-aware scheduling.
- Pause, resume, cancel, and manual execution controls.
- Scheduled agent turns are text-only and do not receive interactive tool permissions.

### Provider management

- Support for compatible hosted and local model providers.
- Interactive `/provider setup` wizard.
- Provider credentials stored through the companion API's encrypted credential store.
- Masked credential input and provider management from the TUI.

### Security Lab

- Local security-tool inventory and scan history.
- Security findings with file and scan evidence.
- Isolated execution for supported local scanners.
- Scoped security engagements with explicit authorization and separate scan confirmation.
- Bounded Nmap engagement support; other detected tools may be inventory-only rather than executable integrations.

Scanner availability depends on the installed tools and supported isolation environment. The production Docker deployment does not mount the host Docker socket or bundle a scanner execution service.

### Development and integrations

- Multi-provider routing, including OpenAI-compatible endpoints.
- MCP integrations: connect external servers using `sword mcp add <name> <cmd>` or expose SwordCLI capabilities using `sword mcp serve`.
- Hybrid RAG using local BM25, SQLite FTS5, and TF-IDF indexing.
- Companion Web UI for sessions, provider management, connections, Cron, and Security Lab.
- Approval-aware technical workflows and structured findings/report exports.

## Requirements

For native Linux installation:

- Git
- Node.js 22 or newer
- npm

Some Linux systems may also require Python 3, `make`, and a C/C++ compiler when a native dependency such as `better-sqlite3` cannot use a prebuilt binary.

The native installer does not provision operating-system packages. Install required system dependencies before running it.

Docker Engine and the Docker Compose plugin are required only for the optional container deployment.

## Installation

### Linux native installation

```sh
bash <(curl -fsSL https://raw.githubusercontent.com/BayazidHabibSiddikee/Sword-CLI/main/scripts/install.sh)
```

The native installation provides the CLI/TUI and companion workspace without requiring Docker.

For updates:

```sh
~/.sword-cli/scripts/install.sh --update
```

For installation diagnostics:

```sh
~/.sword-cli/scripts/install.sh --doctor
```

### Optional Docker deployment

The companion API and built Web UI can also run through Docker Compose:

```sh
cd swordcli
docker compose up -d --build
docker compose ps
```

The production service binds to host loopback by default. Do not expose the unauthenticated agent API directly to a public network.

Read [swordcli/DEPLOYMENT.md](swordcli/DEPLOYMENT.md) for environment configuration, backup and recovery, volumes, scanner limitations, upgrades, and rollback.

## Quick start

Start the companion API and Web UI:

```sh
./sword.mjs up
```

Start the interactive agent:

```sh
sword
```

The TUI can also be started explicitly:

```sh
sword tui
```

Resume an existing shared Web/TUI session:

```sh
sword --shared-session <SESSION_ID>
```

Force a local-only session:

```sh
sword --local
```

Configure or manage provider credentials from the TUI:

```text
/provider setup
/provider list
/provider remove <key-id>
```

The optional legacy Character Flow interface remains available:

```sh
sword character-flow
```

## Security and deployment boundaries

SwordCLI is designed around local-first operation.

- Keep the companion API bound to localhost.
- Do not expose the unauthenticated API directly to the internet.
- Keep `ENCRYPTION_KEY` stable and backed up securely. Production requires a 64-character hexadecimal key.
- Protect `.env` files and database backups.
- Restrict access to the host Docker daemon.
- Use Security Lab functionality only with explicit authorization.
- Scanner execution fails closed when required isolation or prerequisites are unavailable.

The Security Lab and scheduled agent workflows have intentionally limited execution permissions. Tool detection does not imply that every detected tool can be executed by SwordCLI.

## Configuration

Provider credentials can be configured through the TUI provider wizard and stored in the companion server's encrypted credential store.

Common environment settings include:

- `OPENAI_API_KEY` and `OPENAI_BASE_URL` — optional provider configuration.
- `SWORD_PERSONA` — default character persona.
- `SWORDCLI_PORT` — companion server port, default `3553`.
- `ENCRYPTION_KEY` — required in production; keep it stable and back it up separately from application data.

Never commit API keys, access tokens, passwords, private keys, or other credentials.

## Documentation

- [Deployment and backup guide](swordcli/DEPLOYMENT.md)
- [RC1 release manifest](swordcli/RC1-RELEASE-MANIFEST.md)
- [Contributing guide](CONTRIBUTING.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [MIT License](LICENSE)
- [Issue tracker](https://github.com/BayazidHabibSiddikee/Sword-CLI/issues)
- [Discussions](https://github.com/BayazidHabibSiddikee/Sword-CLI/discussions)

## License

SwordCLI is released under the MIT License.
