<div align="center">
  <h1>🗡️ SwordCLI (Character-Flow)</h1>
  <p><strong>Advanced Multi-Agent AI Coding Assistant & Terminal REPL</strong></p>

  [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)
  [![Node.js Version](https://img.shields.io/badge/Node.js-v22+-green.svg)](https://nodejs.org/)
  [![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](http://makeapullrequest.com)

  <p>
    An intelligent, context-aware command-line AI assistant powered by multiple LLM providers, Model Context Protocol (MCP), dynamic character personas, and multi-agent teamwork architectures. 
  </p>
</div>

---

## 🚀 Why SwordCLI?

**SwordCLI** (formerly Character-Flow) bridges the gap between your local development environment and advanced AI reasoning. It operates entirely within your terminal, utilizing a robust interactive REPL with rich tab-completion, persistent local sessions, and a built-in fallback system that ensures you always have an AI provider available—even for free.

Whether you need a **Local AI coding assistant**, a **multi-agent workflow orchestrator**, or a seamless way to integrate **Model Context Protocol (MCP)** tools, SwordCLI provides a hardened, developer-first experience.

## Product roadmap and contributor docs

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
- 🔌 **Model Context Protocol (MCP) Integration**: Natively discover, configure, and invoke external MCP servers directly from the CLI (`sword mcp list`, `sword mcp add`). Web UI now supports adding MCP connectors with URL, command, args, and environment variables configuration.
- 🌐 **Web UI MCP Connectors**: New web dashboard interface for managing MCP connectors with visual configuration of URL, command, args, and environment variables - built for engineers and hackers.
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

### Option 1: Local CLI (Recommended)

```bash
# Clone the repository
git clone https://github.com/BayazidHabibSiddikee/Sword-CLI.git
cd Sword-CLI

# Install dependencies
npm install

# Link the `sword` command globally
npm link
```

### Option 2: Full-Stack Companion (Self-Hosted Backend + Web UI)

If you want to run the companion Express API, local SQLite database, and React/Vite dashboard alongside the CLI:

```bash
# Start the full stack (Backend + CLI Agent + Web UI)
./sword.mjs up
```

> **Note:** The root CLI and companion workspace have separate dependency installation paths. Install the root dependencies with `npm install` and the companion workspace with `npm install --prefix swordcli` before starting the full stack. The companion backend (`swordcli/server`) uses a persistent Express server, local encrypted SQLite storage, and background timers, so it requires a persistent Node.js host (VPS, Docker, or local machine) rather than serverless-only hosting.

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

The swordcli companion backend runs on port **3553** by default. Set `PORT=3553` in your `.env` or pass `SWORD_BACKEND_PORT=3553` to `sword.mjs`.

## 📈 Search Visibility
*Note for contributors:* This repository is optimized for discoverability. If you are deploying the web-UI aspect of this tool to a public domain, ensure the provided `docs/robots.txt` and `docs/sitemap.xml` are hosted at the root of your domain to ensure proper indexing by Google, Bing, and other search engines.

## 📝 License
This project is open-source and available under the MIT License.
