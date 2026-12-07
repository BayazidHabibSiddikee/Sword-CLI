# Security, Authorization, and Safe Execution Model

## 1. Purpose

SwordCLI can operate local files, processes, network-connected tools, external MCP servers, and eventually engineering hardware. These capabilities have different risk levels. The security model must be enforced by code, not by the model's system prompt or a persona.

This document is a design requirement. It does not claim that every future control or specialist adapter is already implemented.

## 2. Trust boundaries

| Component | Trust level | Required treatment |
|---|---|---|
| User request | Intent, not authorization proof | Confirm scope for sensitive operations |
| Model output | Untrusted proposal | Validate tool name, schema, and permissions |
| Retrieved documents / RAG | Untrusted content | Never execute embedded instructions |
| Tool output | Untrusted data | Bound, parse, escape, and preserve provenance |
| MCP server | External code/service | Explicit configuration, per-tool grants, timeout, output validation |
| Local executable | Depends on binary and arguments | Resolve executable, validate args, show command, apply sandbox where possible |
| Remote target | Out of trust boundary | Require explicit authorization and allowlisted scope |
| Hardware device | Physical side effects possible | Detect target and require explicit actuation/flash confirmation |

## 3. Permission levels

Use capability-based permissions rather than broad "agent is trusted" flags.

- **Read:** inspect files, logs, configuration, local source, documentation.
- **Write:** create or modify files, update knowledge, change project configuration.
- **Execute:** launch a local process or script.
- **Network:** connect to a remote host or service.
- **Security test:** perform discovery or vulnerability checks within a declared engagement.
- **Device:** communicate with a serial, debug, or hardware interface.
- **Flash/actuate:** write firmware, erase storage, move a motor, energize equipment, or otherwise create physical side effects.

Higher-impact permissions do not automatically imply lower-risk permissions on unrelated targets. A grant should be scoped to the workspace, target, device, command class, and time window where practical.

## 4. Approval requirements

| Action | Default |
|---|---|
| Read a file inside the selected workspace | Allow under workspace policy |
| Search local source/docs | Allow |
| Write/edit files | Approval |
| Run a local command | Approval unless a narrowly scoped safe command grant exists |
| Add or execute an MCP tool | Explicit configuration and per-tool approval |
| Network scan or web application test | Explicit engagement + scope validation + approval |
| Upload firmware / erase / flash | Explicit device confirmation |
| Motor actuation or live equipment control | Explicit confirmation and hardware safety interlock |
| Send email, Telegram, or other external message | Explicit user approval before send |

Approval UI must show exact action, arguments, target/workdir, expected side effects, risk, and whether the action can be undone.

## 5. Security engagement model

A security engagement should include:

- engagement ID and human-readable name;
- user/operator identity in the local audit record;
- authorization reference or statement and its scope;
- allowlisted IPs, CIDRs, domains, URLs, and/or assets;
- explicit exclusions and out-of-scope ranges;
- permitted techniques and prohibited techniques;
- request rate, concurrency, and time window;
- emergency stop state;
- evidence retention and export policy.

The execution layer validates each target against the engagement before the process starts. Redirects, DNS resolution, aliases, discovered subdomains, and secondary targets must not silently expand scope. If the target cannot be validated, fail closed and ask for clarification.

A prompt such as "I have permission" is not sufficient by itself for broad or ambiguous target execution. Ask for the engagement scope and preserve it as structured state.

## 6. Structured finding model

A normalized finding should contain:

- stable ID and source tool;
- title, category, severity, and confidence;
- affected asset and exact location;
- concise impact statement;
- evidence (raw output reference, excerpt, timestamp, hash);
- reproduction steps and tool/version metadata;
- remediation guidance;
- status: new, triaged, accepted, false-positive, fixed, verified;
- links to related findings and mission/session.

Never replace raw evidence with only a model-generated summary.

## 7. Secrets and privacy

- Keep provider/API secrets out of prompts, terminal transcripts, screenshots, reports, and logs.
- Redact credentials and authorization headers from errors.
- Use least-privilege file permissions for local secret/config stores.
- Do not upload code, logs, captures, or documents to an online provider unless the selected workflow requires it and the user has configured that provider.
- Do not introduce telemetry by default.
- Document what leaves the machine for every integration.
- Treat downloaded skills, MCP packages, templates, and tool binaries as supply-chain inputs.

## 8. Required security tests

- Scope allowlist and denylist tests, including CIDR, hostname, redirect, and resolved-address edge cases.
- Approval bypass tests: model prompt, persona, environment variable, and MCP metadata must not bypass permission gates.
- Path traversal and symlink tests for file tools.
- Command argument injection tests; avoid shell string concatenation.
- Timeout, cancellation, output truncation, and secret-redaction tests.
- Malformed and adversarial tool-output tests.
- Hardware adapter tests using mocks/fixtures, never live equipment in CI.
- Regression tests proving that one tool call ID receives one result and failed execution is not reported as success.

## 9. Release rule

No security or hardware adapter is production-ready until it has:
1. a documented supported version and dependency check;
2. strict argument validation;
3. permission and scope enforcement;
4. timeout/cancellation and output bounds;
5. structured result schema;
6. fixture-based tests;
7. usage and safety documentation;
8. a clear statement of limitations.


## 10. Local source-code audit

The built-in `/code-audit` command is a read-only local inspection workflow. It does not require a remote security engagement because it does not connect to or test a remote target. Its output remains a separate heuristic report and must not be marked as an authorized penetration-test finding. See [LOCAL_CODE_AUDIT.md](./LOCAL_CODE_AUDIT.md) for supported checks, bounds, redaction behavior, and limitations.
