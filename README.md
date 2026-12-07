# SwordCLI

**Built for hackers and engineers. Open to everyone.**

A local-first AI command center for builders, researchers, students, makers, and curious people who want to understand and improve technology.

SwordCLI is an extensible terminal-based AI agent and companion platform designed to help technical people think, build, investigate, automate, and learn. It brings AI models, engineering workflows, coding tools, knowledge retrieval, and agent integrations into one workspace that you control.

The project exists to make capable AI assistance more useful to people who work close to real systems: software developers, mechatronics and electronics engineers, robotics builders, researchers, students, makers, system administrators, and security practitioners. Whether you are debugging a program, exploring an unfamiliar codebase, designing an embedded project, automating a repetitive task, documenting an experiment, or conducting an authorized security assessment, SwordCLI aims to give you a practical technical co-pilot.

SwordCLI is built for **engineers and hackers** in the constructive sense: curious people who take systems apart to understand them, improve them, and build something better. Security and penetration-testing features are intended only for systems you own or are explicitly authorized to assess.

## Project status — testing preview

SwordCLI is under active development. This is a Linux-first public testing preview, not a stable production release. Breaking changes may occur.

| Platform | Status | Notes |
|---|---|---|
| **Linux** | Public testing preview | Current supported release target; Node.js 22+ required |
| Windows | Planned | Not included in this preview |
| macOS | Planned | Not included in this preview |

Expect breaking changes while the project is in preview. Please review the current issues and release notes before relying on it for important work.

## What SwordCLI is for

- **Engineering and making:** support workflows around electronics, embedded systems, robotics, automation, simulation, documentation, and technical problem-solving.
- **Software development:** understand repositories, write and review code, debug failures, run tests, and work through implementation tasks.
- **Ethical security research:** organize authorized reconnaissance, security checks, findings, and reports while keeping scope and permission explicit.
- **Knowledge and research:** search local documentation and project knowledge through hybrid retrieval.
- **Agentic workflows:** connect tools and MCP servers, delegate bounded tasks, and keep work organized from the terminal.
- **Local-first control:** use compatible model providers and keep the companion service bound to localhost by default.

SwordCLI is a general technical workspace, not a replacement for engineering judgment, professional review, laboratory safety procedures, or explicit authorization for security testing.

## Key features

- **Multi-provider routing:** OpenAI-compatible providers and local endpoints such as Ollama and LM Studio.
- **Interactive terminal workspace:** run conversations, commands, tools, and agent workflows from the CLI.
- **MCP integrations:** connect external MCP servers with `sword mcp add <name> <cmd>`, or expose SwordCLI capabilities with `sword mcp serve`.
- **Hybrid RAG:** local BM25, SQLite FTS5, and TF-IDF indexing for skills and documentation.
- **Companion Web UI:** manage provider keys, conversations, connections, and knowledge from a local browser.
- **Auditable technical workflows:** approval gates for sensitive actions and structured security findings/report exports.

## Requirements

- Linux with `apt`, `dnf`, or `pacman`
- The installer automatically installs Node.js 22+, npm, Git, Python 3, and the native C/C++ build toolchain when missing. It uses the detected system package manager and may request administrator privileges.

## Installation

### Linux (preview)

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/BayazidHabibSiddikee/Sword-CLI/main/scripts/install.sh)
```

Installer management commands:

```bash
~/.sword-cli/scripts/install.sh --doctor
~/.sword-cli/scripts/install.sh --update
~/.sword-cli/scripts/install.sh --uninstall
```

The dependency installer can also be run independently from the installed copy:

```bash
~/.sword-cli/scripts/install-dependencies.sh --all
~/.sword-cli/scripts/install-dependencies.sh --system-only
~/.sword-cli/scripts/install-dependencies.sh --npm-only
```

`--all` installs system prerequisites, all three npm projects, and builds the companion API and web UI. The installer preserves an existing valid encryption key and generates one on first setup.

### Manual setup

```bash
git clone https://github.com/BayazidHabibSiddikee/Sword-CLI.git
cd Sword-CLI
npm ci
npm ci --prefix sword-server
npm ci --prefix swordcli
npm run build --prefix swordcli
npm link
```

## Quick start

```bash
# Start the companion API and Web UI on localhost
./sword.mjs up

# Start the interactive agent TUI (both commands open the same interface)
sword
sword tui

# Optional legacy Character Flow interface
sword character-flow
```

The companion service is intended for local use. Keep it bound to localhost; do not expose it to a public network. Remote session sharing and remote agent execution are not part of this preview.

## Configuration

Set variables in `.env` or your environment:

- `OPENAI_API_KEY` / `OPENAI_BASE_URL` — model provider credentials and endpoint
- `SWORD_PERSONA` — default character persona
- `SWORDCLI_PORT` — companion server port (default `3553`)

Never commit API keys, access tokens, passwords, private keys, or other credentials.

## Community and project documents

- [Contributing guide](CONTRIBUTING.md) — development setup, bug reports, tests, and pull requests.
- [Code of Conduct](CODE_OF_CONDUCT.md) — expectations for a safe, respectful technical community.
- [Linux preview release notes](docs/release-linux-preview.md) — included scope, limitations, and install instructions.
- [MIT License](LICENSE) — permissions and conditions for using this software.
- [Issue tracker](https://github.com/BayazidHabibSiddikee/Sword-CLI/issues) — bugs and feature requests.
- [Discussions](https://github.com/BayazidHabibSiddikee/Sword-CLI/discussions) — questions and project ideas.

## License

SwordCLI is released under the [MIT License](LICENSE).
