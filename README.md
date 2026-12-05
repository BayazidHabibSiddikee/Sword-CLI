# SwordCLI

**Built for hackers and engineers. Open to everyone.**

A local-first AI command center for builders, researchers, students, makers, and curious people who want to understand and improve technology.

SwordCLI is an extensible terminal-based AI agent and companion platform designed to help technical people think, build, investigate, automate, and learn. It brings AI models, engineering workflows, coding tools, knowledge retrieval, and agent integrations into one workspace that you control.

The project exists to make capable AI assistance more useful to people who work close to real systems: software developers, mechatronics and electronics engineers, robotics builders, researchers, students, makers, system administrators, and security practitioners.

SwordCLI is built for **engineers and hackers** in the constructive sense: curious people who take systems apart to understand them, improve them, and build something better. Security and penetration-testing features are intended only for systems you own or are explicitly authorized to assess.

## Release status — Linux preview

SwordCLI is available as a **preview release for Linux**. The Linux source-install workflow and production companion build pass on the current main branch. Expect breaking changes while the project remains in preview.

This is not yet a stable 1.0 release. Please review the release notes and limitations before relying on it for important work.

| Platform | Release status |
|---|---|
| **Linux** | Preview release; Ubuntu CI verified |
| Windows | Not included in this release |
| macOS | Not included in this release |

## What SwordCLI is for

- **Engineering and making:** support workflows around electronics, embedded systems, robotics, automation, simulation, documentation, and technical problem-solving.
- **Software development:** understand repositories, write and review code, debug failures, run tests, and work through implementation tasks.
- **Ethical security research:** organize authorized reconnaissance, security checks, findings, and reports while keeping scope and permission explicit.
- **Knowledge and research:** search local documentation and project knowledge through hybrid retrieval.
- **Agentic workflows:** connect tools and MCP servers, delegate bounded tasks, and keep work organized from the terminal.
- **Local-first control:** use compatible model providers and keep the companion service bound to localhost by default.

SwordCLI is a technical workspace, not a replacement for engineering judgment, professional review, laboratory safety procedures, or explicit authorization for security testing.

## Key features

- **Multi-provider routing:** OpenAI-compatible providers and local endpoints such as Ollama and LM Studio.
- **Interactive terminal workspace:** run conversations, commands, tools, and agent workflows from the CLI.
- **MCP integrations:** connect external MCP servers with `sword mcp add <name> <cmd>`, or expose SwordCLI capabilities with `sword mcp serve`.
- **Hybrid RAG:** local BM25, SQLite FTS5, and TF-IDF indexing for skills and documentation.
- **Companion Web UI:** manage provider keys, conversations, connections, and knowledge from a local browser.
- **Auditable technical workflows:** approval gates for sensitive actions and structured security findings/report exports.

## Requirements

- Linux
- **Node.js 22+** (`>=22`)
- **Git** and npm

## Installation

Run the Linux installer:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/BayazidHabibSiddikee/Sword-CLI/main/scripts/install.sh)
```

Installer management commands:

```bash
~/.sword-cli/scripts/install.sh --doctor
~/.sword-cli/scripts/install.sh --update
~/.sword-cli/scripts/install.sh --uninstall
```

### Manual setup

```bash
git clone https://github.com/BayazidHabibSiddikee/Sword-CLI.git
cd Sword-CLI
npm install
npm install --prefix swordcli/server
npm install --prefix swordcli/client
npm run build --prefix swordcli/client
npm link
```

## Quick start

```bash
# Start the local companion API and Web UI
./sword.mjs up

# Start the interactive CLI
sword
sword tui
```

The companion service is intended for local use. Keep it bound to localhost; do not expose it to a public network.

## Remote access status

Account and device authentication foundations are present, but **remote shared sessions are not part of this release**. Remote `/api/sword` and `/api/agent` requests remain fail-closed until explicit session ownership and sharing, synchronized events, tool approvals, and workspace allowlists are implemented and tested.

Do not interpret device pairing or account login as enabling remote agent execution.

## Configuration

Set variables in `.env` or your environment:

- `OPENAI_API_KEY` / `OPENAI_BASE_URL` — model provider credentials and endpoint
- `SWORD_PERSONA` — default character persona
- `SWORDCLI_PORT` — companion server port (default `3553`)

Never commit API keys, access tokens, passwords, private keys, or other credentials.

## Development and validation

```bash
npm test
npm run test:coverage
npm run build --prefix swordcli/server
npm test --prefix swordcli
npm run build --prefix swordcli/client
```

## Community and project documents

- [Contributing guide](CONTRIBUTING.md) — development setup, bug reports, tests, and pull requests.
- [Code of Conduct](CODE_OF_CONDUCT.md) — expectations for a safe, respectful technical community.
- [Linux preview release notes](docs/release-linux-preview.md)
- [MIT License](LICENSE) — permissions and conditions for using this software.
- [Issue tracker](https://github.com/BayazidHabibSiddikee/Sword-CLI/issues) — bugs and feature requests.
- [Discussions](https://github.com/BayazidHabibSiddikee/Sword-CLI/discussions) — questions and project ideas.

## License

SwordCLI is released under the [MIT License](LICENSE).
