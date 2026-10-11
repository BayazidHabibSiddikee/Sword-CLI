# SwordCLI Architecture & Context

## 🏗️ System Architecture
SwordCLI is a local coding assistant system split into a terminal client and a local proxy backend.

*   **Client (`sword`):** The command-line interface tool that handles user interactions and local tool executions.
*   **Backend Server (`swordcli/server`):** A Node.js backend (running on `tsx watch src/index.ts`) that acts as an API proxy (`/v1/chat/completions`) for various upstream LLM providers.
    *   **Path:** `~/Documents/Characters/character-flow/swordcli/server`
    *   **Port:** Default is `3001` (binds to `http://[::]:3001` / `127.0.0.1:3001`).
*   **Database:** Uses `better-sqlite3` to store local configurations and API keys. The DB is generated at `server/data/freeapi.db`.
*   **Authentication & Security:**
    *   The server generates a local `ENCRYPTION_KEY` to securely persist upstream API keys in the SQLite database.
    *   The client authenticates to the local server using a unified API key prefixed with `swordcli-`.
*   **Web UI:** A local React web interface is exposed on port `3001` to allow users to easily input and manage their LLM provider API keys.
*   **Fallback Mechanism:** If the primary proxy server fails to fulfill a request, the CLI automatically falls back to free community providers (like `g4f`).
