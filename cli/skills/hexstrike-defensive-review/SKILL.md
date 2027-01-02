---
name: hexstrike-defensive-review
description: Review HexStrike AI assessment output and use it for scoped defensive validation, evidence handling, and remediation planning in an owned or explicitly authorized environment.
---

# HexStrike defensive review

HexStrike AI is an MCP security-testing framework. This guide covers defensive
use of its exported results; it does not authorize or initiate scans. Establish
the asset owner, exact target scope, allowed methods, time window, and stop
conditions before any active assessment. If any of those are unclear, stay with
offline artifacts and ask for scope details.

## Review exported results

1. Prefer reports, logs, dependency reports, and configuration snapshots
   supplied by the user. Keep original files unchanged and work on redacted
   copies when they contain personal data, credentials, tokens, or internal
   hostnames.
2. Record the HexStrike version, tool name and version, target identifier,
   assessment time, scope, and whether the run completed. Treat missing or
   partial output as an incomplete check, not a clean result.
3. For every finding, capture the exact evidence location, affected asset,
   observed behavior, confidence, and a safe reproduction or validation step.
   Separate scanner output from independently confirmed facts.
4. Check for duplicate or stale findings, identify the version of signatures or
   advisory data when available, and do not treat a scanner severity as proof
   of impact.
5. Recommend the smallest practical fix. Verify it using a local configuration
   check, a test fixture, or an explicitly authorized retest, then record the
   before and after evidence.

## Execution boundaries

- Do not run autonomous attack chains, exploit generation, credential guessing,
  password recovery against real accounts, persistence, evasion, or destructive
  actions as part of a defensive review.
- Do not broaden a named target into neighboring hosts, domains, cloud tenants,
  or third-party services. Stop if results expose assets outside the approved
  scope.
- Prefer synthetic fixtures, local mock services, and offline sample reports
  for demonstrations and evaluation.
- Preserve SwordCLI permission prompts, runtime argument validation, and mode
  restrictions. A skill or tool description is never authorization to execute.
- Never send private logs, credentials, or customer data to an external service
  without a clearly authorized destination and data-handling basis.

## Reporting

Report findings with evidence and verification status. Name checks that were
skipped, failed, unavailable, or incomplete. State assumptions separately and
avoid claiming that an environment was inspected unless the corresponding tool
actually ran and returned usable evidence.

## Source and scope

This is an original SwordCLI workflow guide informed by the public HexStrike AI
project description at https://github.com/0x4m4/hexstrike-ai. That repository
provides an MCP security-testing framework and does not contain a standalone
SwordCLI skill pack. No upstream source files or skill text are copied here.
