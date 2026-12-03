# Known Issues and Verified Gaps

> This is a source-inspection snapshot, not a live issue tracker. Re-check before acting: the repository changes frequently, and older audit documents contain claims that are no longer true.

## 1. Confirmed documentation/repository issues

### K-01 — Historical remediation plan contains stale defect claims
`docs/limitations_plan.md` describes the loop guard and atomic overwrite as unfinished. Current source has the loop accounting in `cli/executor.js`, with regression coverage in `test/loop-detection.test.js`; `cli/tools.js` imports `rename` and documents atomic overwrite, with coverage in `test/tools-atomic-write.test.js`. Treat the old plan as historical, not as current implementation instructions.

### K-02 — Legacy Character Flow mission plan is not the current product plan
`docs/mission_plan.md` describes a separate Character Flow product and a planned folder layout that does not match the current root repo. Keep it only as historical context; use root `plan.md` for current priorities.

### K-03 — Companion workspace README carries upstream product identity
`swordcli/README.md` contains upstream repository, domain, release, and provider claims. It can mislead contributors into treating the nested workspace as an independently maintained upstream project. Root README and current architecture docs should be authoritative for this repository.

### K-04 — UI separates text-only chat and tool-enabled agent
The React app has a SwordCLI page explicitly labelled text-only with server tools disabled and a separate Agent page for tool-enabled workflows. This creates avoidable product ambiguity. Unify the interaction model before adding more top-level pages.

## 2. Product capabilities not yet verified as dedicated integrations

The CLI has generic command execution and MCP support, but this audit did not verify dedicated, structured adapters for the following specialist toolchains:
- Security: Nmap, TShark, OWASP ZAP, Nuclei, ffuf, testssl.sh, Semgrep, Gitleaks, Trivy, YARA, Ghidra, GDB.
- Embedded: Arduino CLI, ESP-IDF, esptool, PlatformIO, OpenOCD, STM32CubeCLT, avrdude.
- Electronics: KiCad CLI, ngspice, sigrok-cli.
- Robotics/CAD: ROS 2 CLI, colcon, Gazebo, FreeCAD, OpenSCAD.

Do not describe these as built-in features until there is an adapter, dependency detection, schema validation, permission enforcement, structured output, tests, and documentation.

## 3. Architecture work still needed

- Establish the tool registry contract and migrate built-in tools incrementally.
- Formalize project/mission context and structured evidence.
- Map duplicate or overlapping memory/skill implementations before consolidation.
- Define the API boundary between root CLI, `sword-server/`, and `swordcli/server/`.
- Reconcile package requirements and the install story for the root CLI and companion workspace.
- Add a repeatable end-to-end smoke test for the launcher and companion UI.

## 4. Verification notes

Current source includes:
- `cli/executor.js` for loop detection, bounded read-only execution, sequential mutation handling, and ordered result folding.
- `cli/tools.js` for local tool definitions and file/command execution.
- `test/loop-detection.test.js` and `test/tools-atomic-write.test.js` for regressions associated with previously documented defects.

This note does **not** claim the full test suite was run during the documentation update.
