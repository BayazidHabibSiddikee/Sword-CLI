# SwordCLI Phase 6+ — Self-Maintaining Multi-Agent Architecture

> This document records the agreed architecture for Phase 6 and beyond.
> It is a design document, not an implementation status report.
> See `plan.md` for what is actually implemented and what is planned.

---

## Core principle

**Agents should be able to forget their conversation, but never lose their work.**

A conversation is temporary. A project decision, tested solution, task checkpoint,
approved skill, and Git commit are durable assets.

---

## The four systems

```
Thinking Team      → decides WHAT to do and WHY (persona, reasoning, voice)
Working Team       → decides HOW to execute the assigned task (tools, permissions)
Knowledge Manager  → maintains what agents know and remember
Gateway            → controls how agents and humans communicate
```

These are separate concerns. A worker combines:
- A **persona** identity (thinking style, reasoning approach)
- A **specialist profile** (tool permissions, execution capabilities)

---

## 1. Working Team — 15 specialists

Working roles, not personalities. The same thinking persona can fill different roles.

| # | Specialist            | Primary responsibility                        |
|---|----------------------|-----------------------------------------------|
| 1 | Architect            | System architecture and technical decisions   |
| 2 | Developer            | General implementation                        |
| 3 | Frontend Engineer    | UI, frontend and interaction                  |
| 4 | Backend Engineer     | APIs, services and application logic          |
| 5 | Database Engineer    | Schemas, storage and data management          |
| 6 | DevOps Engineer      | Deployment, CI/CD and infrastructure          |
| 7 | QA Engineer          | Testing and validation                        |
| 8 | Debugger             | Root-cause analysis                           |
| 9 | Security Engineer    | Security reviews and threat analysis          |
|10 | Researcher           | Technical research and documentation          |
|11 | Documentation Eng.   | Technical docs, diagrams, READMEs             |
|12 | UI/UX Designer       | Interface design and usability                |
|13 | Embedded Engineer    | Firmware, MCUs, electronics, KiCad            |
|14 | Robotics Engineer    | Robotics, control systems, simulation         |
|15 | Integration Engineer | Cross-system integration, merge verification  |

**CAD/Mechanical:** add as a 16th profile or assign to Embedded Engineer depending on project.

**Selection rule:** the Team Leader selects only the specialists needed for a given goal.
A simple CAD task needs 2 workers; a full robotics stack might need 5.
Never launch all 15 simultaneously.

---

## 2. Agent identity and isolated workspace

Each active working agent has its own:

```
.sword/agents/<specialistId>/
├── identity.json         — id, title, persona, current goal/job
├── sessions/             — conversation history (per job)
├── memory/
│   ├── long-term.md      — persistent knowledge across projects
│   ├── lessons.md        — what worked, what didn't
│   └── decisions.md      — choices made and rationale
├── context/
│   ├── current-state.md  — what am I working on right now
│   ├── last-checkpoint.md — what was completed and committed
│   ├── next-actions.md   — what should happen next
│   └── unresolved.md     — open questions and blockers
└── knowledge/
    └── rag-index/        — agent-private RAG index
```

Git: each agent works in an isolated worktree on its own branch:
`agent/<specialistId>/<goalId-short>`

---

## 3. Knowledge layers

Three layers with explicit promotion gates:

### A. Personal agent memory (private)
Each agent remembers its own experiences, approaches, mistakes, and unfinished work.
Example: Embedded Engineer remembers a recurring ESP32 PWM configuration fix.

### B. Project knowledge (shared selectively)
Shared architecture, requirements, decisions, interfaces, known bugs, test results.
Example: All RoboSim agents can retrieve current simulation architecture.

### C. General engineering knowledge (reusable)
Verified procedures, API knowledge, engineering patterns, approved skills.
Example: A tested Modbus RTU configuration procedure reusable across projects.

**Promotion process (no agent rewrites its own KB without review):**
1. Agent proposes a memory/RAG update or skill update
2. Another agent (or Integration Engineer) verifies correctness
3. Automated tests validate executable skills
4. Team Leader approves or rejects
5. Versioned storage; previous version kept for rollback

**Maintenance triggers:**

| Trigger | Action |
|---|---|
| Task completed | Extract decisions, results, reusable lessons |
| Major bug solved | Record root cause + verified solution |
| Skill used repeatedly | Evaluate for promotion to reusable skill |
| Context threshold reached (tokens) | Checkpoint + compact |
| Weekly | Review recent work, errors, discoveries |
| Monthly | Consolidate old memories, remove duplicates |
| Dependency/API changes | Mark affected knowledge as potentially outdated |

---

## 4. Context compression — the working notebook

When context grows, agents do NOT send the full history each time.
They maintain a compact working state:

**Context compression procedure:**
1. Active agent context approaches token threshold
2. Extract: current state, completed work, decisions, blockers
3. Generate compact summary (goal, task, progress, next actions, open issues)
4. Verify summary against project state (another agent spot-checks key facts)
5. Persist checkpoint to `.sword/agents/<id>/context/`
6. Start new context window seeded from summary + relevant RAG retrieval

**What goes in the new context:**
- Original goal and relevant constraints
- Current task and progress
- Key technical decisions (references, not full text)
- Relevant file paths and commit hashes
- Unresolved issues
- Next actions
- RAG retrieval pointers (fetch more only when needed)

**Never discard the original history.** Keep archived sessions so agents can recover
when a summary omits something important.

---

## 5. Project tracking — machine-readable, Mermaid-rendered

Machine-readable JSON is the source of truth. Mermaid diagrams are generated from it.

Maintained graphs:

| Graph | Purpose |
|---|---|
| Task dependency graph | What must happen before something else |
| Agent responsibility graph | Who owns each task |
| Architecture graph | How modules connect |
| Knowledge graph | Relationships between decisions, files, concepts |
| Git graph | Branches, commits, merge history |
| Issue graph | Bugs, blockers, dependencies |
| Timeline graph | Task progress and milestones |

The Integration Engineer updates these when APIs change or tasks complete.

---

## 6. Gateway and messaging (Phase 8)

```
SwordCLI Gateway
├── Identity & routing
├── Session management
├── Permission enforcement
└── Event bus

Channels:
├── Internal (agent ↔ agent)
├── Web UI
├── Telegram
├── Discord
├── Slack
└── WhatsApp (later)
```

**Addressing:** `agent:<agentId>:<platform>:<kind>:<target>`

Examples:
```
agent:rishad:internal:agent:bayazid      ← agent-to-agent
agent:nadia:discord:channel:engineering  ← agent posts to Discord
agent:bayazid:telegram:chat:123456789    ← user receives Telegram message
```

An address is a destination, not a permission grant. Every message carries:
- Sender identity
- Workspace and project ID
- Message type
- Permission scope
- Timestamp and correlation ID
- Task/goal reference (optional)

**Message queue modes:**

| Mode | Behavior |
|---|---|
| `steer` | Add instructions to the agent's active run |
| `followup` | Queue for the next turn |
| `collect` | Accumulate messages before processing |
| `interrupt` | Request graceful cancellation (uses AbortSignal + checkpoint) |

---

## 7. Sword Spaces — multi-user collaboration (Phase 11)

Each human member has their own agent. Agents exchange approved project updates
without exposing private memory or credentials.

```
Bayazid ↔ Bayazid's Agent ↔ Shared Project Events ↔ Shafiq's Agent ↔ Shafiq
```

Permissions are explicit: communication, file access, and execution are separate grants.

---

## 8. Development roadmap

| Phase | System | Deliverable |
|---|---|---|
| 6 | Working Team Runtime | Actual execution of specialists in background |
| 7 | Agent Identity + Workspace | Independent state, sessions, worktrees |
| 8 | Gateway + Messaging | Internal routing, external channels |
| 9 | Queue + Events | Steering, follow-ups, interrupts, checkpoints |
| 10 | Knowledge Manager | Private memory, shared KB, RAG |
| 11 | Context Intelligence | Automatic summarization, context recovery |
| 12 | Skill Evolution | Proposals, testing, approval, versioning |
| 13 | Project Intelligence | Mermaid graphs, dependency tracking |
| 14 | External Integrations | Telegram, Discord, Slack |
| 15 | Sword Spaces | Multi-user collaboration |

**Dependency:** build the real worker runtime (Phase 6) before autonomous memory
maintenance (Phase 10). Without a reliable execution history, there is nothing to learn from.
