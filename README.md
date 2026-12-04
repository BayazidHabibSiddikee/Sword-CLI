<div align="center">
  <h1>🗡️ SwordCLI</h1>
  <p><strong>Local-First AI Agent Platform · Web Control Plane + Agentic TUI</strong></p>

  [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)
  [![Node.js Version](https://img.shields.io/badge/Node.js-v22+-green.svg)](https://nodejs.org/)
  [![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](http://makeapullrequest.com)

  <p>
    A local-first agent platform with a web control plane for configuring agents and integrations, and a terminal workbench for directing real agentic work. 
  </p>
</div>

---

## 🚀 Why SwordCLI?

**Sword** (formerly Character-Flow) is a local-first AI agent platform. It separates configuration from execution: the browser is the control room, while the TUI is where the operator directs agents and performs technical work.

The platform combines multiple LLM providers, project-aware knowledge, documents, APIs, MCP servers, skills, permissions, persistent sessions, and specialist agent workflows. It is designed to run on a developer's own machine or persistent server; the web interface is not a hosted cloud service.


## The two interfaces

| Interface | Purpose | Typical work |
|---|---|---|
| **Web workbench** | Configure and administer the agent environment | Providers and API keys, agent/persona setup, documents and knowledge, MCP servers, skills, integrations, projects, and platform settings |
| **TUI** | Operate the agents and execute work | Prompting and steering agents, coding, debugging, tool approvals, missions, engineering workflows, and agentic task execution |

The intended product contract is one platform: configure the environment in the browser, then use the TUI as the primary operational surface. MCP configuration is shared with the TUI through the machine-wide Sword MCP file. Agent profiles, knowledge/documents, and skills are not yet fully unified across interfaces; see the [Known Issues](docs/KNOWN_ISSUES.md) page.

## Product roadmap and contributor docs

- [Platform guide — web control plane vs. agentic TUI](docs/PLATFORM_GUIDE.md)
- [Complete platform setup](docs/SETUP.md)

SwordCLI is being developed as a local-first technical workbench for software development, authorized security research, and engineering workflows. Dedicated adapters for specialist security and engineering tools are planned; generic shell/MCP access should not be mistaken for a verified first-party adapter.

- [Master roadmap](plan.md)
- [Current architecture](docs/ARCHITECTURE.md)
- [Parallel agent workstreams](docs/AGENT_WORKSTREAMS.md)
- [Security and authorization model](docs/SECURITY_MODEL.md)
- [UI/UX specification](docs/UI_UX_SPEC.md)
- [Definition of done](docs/DEFINITION_OF_DONE.md)
- [Known issues and verified gaps](docs/KNOWN_ISSUES.md)

## ✨ Key Features

- 🤖 **Multi-Provider LLM Routing**: Supports OpenAI-compatible endpoints, custom remote Sword backends, and includes a **free built-in fallback provider (g4f)** so you are never left without AI.
- 👥 **Multi-Agent Teamwork Mode**: Enable `/team` to spin up a round-robin discussion between specialized agent personas to tackle complex architectural problems.
- 🔌 **Model Context Protocol (MCP) Integration**: Configure and invoke stdio MCP servers from the CLI (`sword mcp list`, `sword mcp add`). The companion web UI also has a visual stdio MCP configuration editor (command, args, environment, and working directory). The web editor writes the machine-wide `~/.config/sword/mcp.json` file, which the root TUI reads after checking for a project-specific `.sword/mcp.json`; project config takes precedence.
- 🧠 **RAG & Web Search Engine**: Built-in retrieval-augmented generation and live DuckDuckGo web search to pull in current documentation and internet context without leaving the terminal.
- 🛡️ **Hardened Interactive REPL**: Features dynamic tab-completion for commands, models, characters, and routines. Robust crash handling protects your persistent `.flow` sessions.
- 🎭 **Dynamic Character Personas**: Inject custom system prompts and behaviors using the `--persona` flag to tailor the AI's coding style and personality.
- ⏰ **Automated Routines & Cron**: Schedule persistent tasks and automated workflows directly via the CLI (`/routine schedule`).


## 🖼️ Media & Previews

Here is a glimpse of SwordCLI in action!

<table>
  <tr>
    <td><img src="docs/media/1791196752.png" width="100%" alt="CLI Interface 1"></td>
    <td><img src="docs/media/1791196755.png" width="100%" alt="CLI Interface 2"></td>
    <td><img src="docs/media/1791196895.png" width="100%" alt="CLI Interface 3"></td>
  </tr>
  <tr>
    <td><img src="docs/media/1791196899.png" width="100%" alt="CLI Interface 4"></td>
    <td><img src="docs/media/1791205804.png" width="100%" alt="CLI Interface 5"></td>
    <td><img src="docs/media/1791205808.png" width="100%" alt="CLI Interface 6"></td>
  </tr>
</table>

### Video Demo
Watch the compressed demo video below:<br>
▶️ **[Watch Demo Video](docs/media/demo.mp4)**

## 📦 Installation & Setup

Ensure you have **Node.js (v22+)** installed.

### Option 1: TUI-only runtime (minimal installation)

```bash
# Clone the repository
git clone https://github.com/BayazidHabibSiddikee/Sword-CLI.git
cd Sword-CLI

# Install dependencies
npm ci
npm ci --prefix sword-server

# Link the `sword` command globally
npm link
```

### Option 2: Complete Platform (Recommended)

Install both dependency sets, then start the local API, agent services, and web control plane:

```bash
# Root TUI / agent runtime
npm ci
npm ci --prefix sword-server
npm ci --prefix swordcli

# Start the complete local stack (Windows PowerShell, macOS, or Linux)
node sword.mjs up
```

Open **http://localhost:3553** for setup and administration. Configure the environment in the web control plane, then use `sword` / `sword tui` in the terminal for agentic work. MCP servers configured in the web UI are available to the TUI; agent profiles, knowledge/documents, and skills still have incomplete cross-interface synchronization. See the [Platform Guide](docs/PLATFORM_GUIDE.md) for the current boundaries. The stack uses persistent local services and encrypted SQLite storage, so it needs a persistent Node.js host (local machine, VPS, or Docker), not a serverless-only deployment.

## 💻 Usage & Commands

Start an interactive session simply by running:
```bash
sword
```

**Launch the Character Flow TUI** (multi-character interactive terminal):
```bash
sword tui
# or via the swordcli server CLI:
sword-cli tui
```

Or pass a direct prompt:
```bash
sword --prompt "Refactor this python script to use async/await" --cwd ./my-project
```

### ⚡ Interactive REPL Slash Commands
Inside the interactive prompt (`sword>`), you can use slash commands with full tab-completion:

| Command | Description |
|---|---|
| `/status` | View current token budget, context limits, active MCP servers, and workspace diff. |
| `/model <name>` | Switch the active LLM provider on the fly. |
| `/team` | Toggle the multi-agent teamwork discussion mode for complex problem solving. |
| `/clear` | Clear the current context window and session history. |
| `/routine add` | Define a new automated routine or cron job. |
| `/provider add` | Add a new OpenAI-compatible API endpoint and key. |

### 🛠️ Managing MCP Servers
SwordCLI is a fully-featured MCP client. Manage your local tools easily from the CLI:
```bash
sword mcp add sqlite node /path/to/mcp-sqlite/index.js
sword mcp list
sword mcp test sqlite
```

### 🌐 Web UI MCP Connectors (New)
The web dashboard now supports adding MCP connectors with full configuration:
- **MCP Server URL** - The endpoint address (e.g., `http://localhost:8000/sse`)
- **Command** - Command to execute for stdio-based MCP servers (e.g., `python server.py`)
- **Arguments** - Command-line arguments (e.g., `--port 8080`)
- **Environment Variables** - Key-value pairs for server configuration (e.g., `KEY=VALUE`)

To add an MCP connector via the web UI:
1. Navigate to the "Channels" page
2. Select "MCP" from the platform dropdown
3. Enter the server URL, command, args, and environment variables
4. Save the connection

This complements the CLI-based MCP management, providing a visual interface for engineers and hackers who prefer a web-based approach.

## ⚙️ Configuration & Environment Variables

Configure SwordCLI securely using environment variables or a `.env` file:

- `OPENAI_API_KEY` / `OPENAI_BASE_URL`: For standard OpenAI or custom endpoints (LMStudio, Ollama, vLLM).
- `SWORD_PERSONA`: Default character persona (e.g., `izuku`).
- `SWORD_BUDGET_TOKENS`: Customize the max token context window (default prevents large context crashes).
- `SWORDCLI_TOKEN`: Secure **Sword token** (prefix: `sword-…`) for the swordcli backend. Printed on first boot at `:3553`.
- `PORT`: Override the swordcli server port (default: `3553`).

The companion API and production web workbench share port **3553** by default. Override it with `SWORD_BACKEND_PORT` (or the compatibility alias `SWORD_WEB_PORT`).

## 📈 Search Visibility
*Note for contributors:* This repository is optimized for discoverability. If you are deploying the web-UI aspect of this tool to a public domain, ensure the provided `docs/robots.txt` and `docs/sitemap.xml` are hosted at the root of your domain to ensure proper indexing by Google, Bing, and other search engines.

## 📝 License
This project is open-source and available under the MIT License.
