# Parallel Agent Workstreams

> Use this file when multiple coding agents work on SwordCLI at the same time. The goal is parallel progress without overlapping edits, contradictory APIs, or unreviewed security changes.

## 1. Shared rules for every agent

1. Read `plan.md`, this file, `docs/ARCHITECTURE.md`, and `docs/DEFINITION_OF_DONE.md` before coding.
2. Inspect the current branch and current source. Never assume an old QA report describes current code.
3. Work only inside the assigned workstream and owned paths unless the coordinator explicitly approves a cross-cutting change.
4. Do not overwrite unrelated user changes or reset files to an older commit.
5. Add or update tests with every behaviour change.
6. Do not add dependencies without explaining why, maintenance cost, licence, runtime impact, and alternatives.
7. Never weaken approvals, scope checks, path validation, sandboxing, or audit logging to make a test pass.
8. Do not claim tests passed unless you ran them and can report the exact command and result.
9. Do not commit secrets, tokens, personal data, generated databases, or local machine paths.
10. Finish with a concise handoff: files changed, behaviour changed, tests run, known limitations, and next dependency.

## 2. Workstream assignments

| ID | Workstream | Primary ownership | Must coordinate with |
|---|---|---|---|
| A | Core runtime and reliability | `cli/agent.js`, `cli/executor.js`, `cli/provider*.js`, related `test/*` | Tool runtime, Security |
| B | Tool registry and execution | `cli/tools.js`, `cli/batch.js`, `cli/sandbox.js`, new `cli/tools/*`, tool tests | Core runtime, Security |
| C | Security Lab | new `cli/security/*`, security schemas, engagement/finding tests, security docs | Tool runtime, UX |
| D | Engineering Lab | new `cli/engineering/*`, hardware adapter tests, engineering docs | Tool runtime, UX |
| E | Memory and knowledge | `cli/brain/*`, retrieval/ingestion modules, knowledge tests | Core runtime, API |
| F | API and persistence | `sword-server/*`, `swordcli/server/*`, `swordcli/shared/*`, API tests | Core runtime, UX |
| G | UI/UX | `swordcli/client/src/*`, UI tests, `docs/UI_UX_SPEC.md` | API, Security |
| H | Documentation and release | root/docs markdown, package docs, CI/release docs | All workstreams |

**Ownership is a default, not an excuse to edit another lane silently.** If a change crosses boundaries, write a short interface proposal and ask the coordinator to sequence it.

## 3. Parallelization plan

### Safe to run in parallel after Phase 0 baseline
- H: documentation reconciliation and repository map.
- G: UI information architecture and component inventory (design/spec only).
- A: core runtime contract audit and missing regression tests.
- E: retrieval architecture audit without changing persistence formats.

### Requires shared contract first
- B tool registry and C/D specialist adapters.
- F API/persistence changes and G UI integration.
- A agent orchestration changes and B permission/runtime changes.
- E memory schema changes and F database/API changes.

### Must not run concurrently on the same files
- Two agents modifying the same package manifest or lockfile.
- Two agents modifying the same database schema/migration chain.
- UI agent and API agent independently renaming the same route or response fields.
- Security agent and tool agent independently implementing permission checks.
- Any agent changing session serialization while another changes session restore/migration.

## 4. Agent task template

Copy this into the task prompt for each agent:

```text
You are working on SwordCLI workstream <ID / NAME>.

Read:
- plan.md
- docs/AGENT_WORKSTREAMS.md
- docs/ARCHITECTURE.md
- docs/DEFINITION_OF_DONE.md
- the files directly related to your assigned task

Goal:
<one measurable outcome>

Allowed paths:
<explicit file/folder allowlist>

Do not edit:
<other workstream paths, package manifests, lockfiles, data schemas unless authorized>

Constraints:
- preserve existing public CLI/API behaviour unless the task explicitly changes it;
- add regression tests;
- preserve approvals, scope enforcement, path safety, and auditability;
- no broad refactor or dependency addition without approval;
- do not claim unrun tests passed.

Deliver:
1. concise findings and design;
2. implementation;
3. tests run with exact output;
4. files changed;
5. known risks and follow-up work;
6. handoff notes for dependent workstreams.
```

## 5. Integration protocol

1. Coordinator chooses one bounded issue from `plan.md`.
2. Agent inspects source and writes a short implementation plan.
3. Coordinator confirms interfaces and file ownership.
4. Agent implements and tests locally.
5. Agent reports exact diff and test results.
6. Coordinator reviews security implications and cross-workstream compatibility.
7. Merge one workstream at a time; rerun affected suites after integration.
8. Update `plan.md` only after verifying the result on the integration branch.

## 6. Priority order

1. Baseline and docs truth.
2. Runtime/permission contracts.
3. Tool registry and diagnostics.
4. Missions, sessions, and memory.
5. Security and engineering vertical slices.
6. Unified UI.
7. Plugin ecosystem and advanced autonomy.

Avoid assigning every agent a vague instruction such as "improve SwordCLI". Every task must have a bounded outcome, owned paths, dependencies, and acceptance criteria.
