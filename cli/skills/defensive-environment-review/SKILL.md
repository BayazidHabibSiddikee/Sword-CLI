---
name: defensive-environment-review
description: Review local configuration, dependency reports, access controls, private logs, and exported evidence. Use when redacting sensitive data, hardening a system from supplied artifacts, or verifying a local fix without probing live targets.
---

# Defensive environment review

Start with the project files or exported evidence the user has supplied. If the
request names an environment but supplies no access or evidence, explain which
artifacts would let you answer. For a change request, record the current state
before editing so you can verify the difference and explain how to revert it.

| Question | First evidence | Tool choice |
| --- | --- | --- |
| What is exposed? | Service manifests, bind addresses, published ports, and ingress policy | Read the relevant config and compare effective values with deployments or inventory supplied by the user |
| Who can do what? | Role bindings, service identities, and filesystem or container permissions | Search for broad grants, then read the surrounding rules and distinguish inherited from explicit access |
| What needs patching? | Lockfile, image digest, SBOM, or existing scanner report | Use an available local dependency checker or analyze the report. Record the tool version and advisory data age when available |
| What happened? | Exported logs, timestamps, and provenance | Correlate records on stable identifiers and normalize time zones. Preserve originals and redact sensitive values |

Use project file tools before a command when they can answer the question. For
a local checker, verify availability and supported flags, pass explicit file
arguments, and prefer machine-readable output. Distinguish a missing tool, an
incomplete run, findings, and a clean run. If a check needs an advisory download
or an external service, disclose that dependency and avoid sending private
files, raw secrets, or logs. Use existing reports or manual review when the
checker cannot run.

For each finding include the affected component, evidence location, impact,
recommended change, and a check that would demonstrate the fix. State what
was excluded from the review and what is inferred from configuration. Verify
remediation with a configuration validator, a focused regression test, or a
repeat of the same local check. Reserve live configuration changes for
explicitly requested work and use the existing approval mechanism.
