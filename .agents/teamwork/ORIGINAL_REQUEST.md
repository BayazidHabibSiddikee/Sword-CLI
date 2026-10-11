# Original User Request

## 2026-10-05T08:11:10Z

Perform a deep, adversarial QA pass on the **SwordCLI / character-flow** CLI agent project and fix every defect found — covering CLI flags, subcommands, interactive commands, tab-completion, session handling, provider fallback, tool routing, and edge cases. (Note: the `mcp list` and some tab completion bugs were fixed in a previous pass, but a degraded-provider text glitch was observed).

Working directory: /home/sword/Documents/Characters
Integrity mode: development

## Requirements

### R1. Comprehensive Adversarial QA
Thoroughly test all CLI interactions as a user would: flags (e.g., `--json`, `--prompt`, `--session`, `--local`, `--shared`), interactive REPL commands (`/status`, `/clear`, `/team`, `/undo`, `/model`, etc.), invalid inputs, missing configurations, and subcommands (`mcp`, `routine`). Specifically check the degraded-provider fallback output which was seen producing garbled text ("then re-run sword").

### R2. Fix Every Observable Bug
For every bug found during the QA pass, trace the root cause, plan a fix, and implement the fix. Ensure no regressions are introduced.

### R3. Write Regression Tests
For every bug fixed, write at least one automated regression test ensuring the bug remains fixed. Ensure the full test suite (`npm test`) passes.

### R4. Git Push Each Fix Separately
Commit and push each fix individually (using `git commit` and `git push`) with clear, descriptive commit messages.

## Acceptance Criteria

### QA and Fixes
- [ ] A comprehensive QA report is generated in the workspace documenting tested scenarios and bugs found.
- [ ] Every bug identified in the QA phase has been fixed in the codebase.
- [ ] No existing tests fail after the fixes (all 330+ tests passing).

### Testing & Delivery
- [ ] Every fix has a corresponding passing regression test added to the test suite.
- [ ] Each fix is committed and pushed to the repository separately.
