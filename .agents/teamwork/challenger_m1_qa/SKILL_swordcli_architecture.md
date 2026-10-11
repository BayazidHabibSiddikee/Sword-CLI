# SwordCLI Architecture & Context (Local Copy)

Source: /home/sword/.gemini/config/skills/auto-skill-swordcli-architecture-and-context/SKILL.md

## System Architecture
SwordCLI is a local coding assistant system split into a terminal client and a local proxy backend.
- Client (`sword`): CLI tool handling user interaction and local tool executions.
- Backend Server (`swordcli/server`): Node.js backend (`tsx watch src/index.ts`) acting as API proxy (`/v1/chat/completions`) for upstream LLM providers. Path: `~/Documents/Characters/character-flow/swordcli/server`, default port: 3001.
- Database: `better-sqlite3` at `server/data/freeapi.db`.
- Auth: Local `ENCRYPTION_KEY` persists keys in SQLite. Client uses `swordcli-` token.
- Fallback: Falls back to free providers / community providers when primary proxy fails.

## Known Quirks
- SQLite bindings compilation (`better-sqlite3`).
- Port 3001 collisions / ghost processes.
- Fallback trigger on empty DB / missing API keys.
