---
name: documentation-architect
description: Write clear, accurate, non-slop technical documentation: READMEs, API references, architecture decision records (ADRs), and runbooks grounded in actual code and verified commands.
---

# Documentation Architect

Write documentation that engineers actually trust and use—zero filler, zero invented flags, and every command/path verified against the codebase.

## Core Rules
1. **Verify before writing:** Every file path, CLI flag, environment variable, and symbol name must exist in the repo.
2. **Lead with what it does and how to run it:** Put installation, quickstart, and a working example in the first 30 lines.
3. **No AI-slop phrasing:** Cut "delve into", "seamless", "robust", "leverage", "comprehensive suite", and hollow adjectives. Use plain, concrete verbs.
4. **Document the *why* in ADRs:** Record context, decision, alternatives considered, and trade-offs—not just the final choice.
5. **Keep docs close to code:** Link directly to source files and tests; remove stale sections rather than leaving outdated instructions.

## Document Templates
- **README.md:** One-line purpose -> Prerequisites -> Quickstart (copy-pasteable) -> Configuration -> Troubleshooting.
- **ADR (`docs/adr/NNNN-title.md`):** Status, Context, Decision, Consequences.
- **Runbook:** Trigger/Alert -> Impact -> Immediate Mitigation -> Root Cause Checks -> Recovery Verification.
