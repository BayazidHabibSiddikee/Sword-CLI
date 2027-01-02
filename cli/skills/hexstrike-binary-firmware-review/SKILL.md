---
name: hexstrike-binary-firmware-review
description: Review supplied binary, firmware, and static-analysis evidence for security posture and practical remediation.
---

# Binary and firmware review

Use this workflow with user-supplied source, firmware images, SBOMs, static-analysis
reports, or build and signing records. HexStrike AI documents binary analysis,
firmware inspection, and reverse-engineering capabilities; this guide reviews
existing evidence and does not acquire, execute, unpack, patch, or emulate an artifact.

## Workflow

1. Record the artifact name, owner, source, version or build ID, acquisition time,
   supplied hash, and analysis tool/version. Preserve originals and work from copies.
2. Confirm the supplied hash and provenance only when the exact file and a trusted
   expected digest are both available. Otherwise report the hash as observed, not
   verified. Note missing build, signing, or chain-of-custody information.
3. Review existing reports for architecture, exposed debug interfaces, secure-boot
   and update-signing configuration, hard-coded-secret indicators, unsafe memory
   protections, component versions, and known vulnerable dependencies. Treat each
   scanner match as a lead until supported by artifact-backed evidence.
4. Link every finding to a report location, source path, symbol, component, or
   configuration record. Separate confirmed properties from tool output, inference,
   and unknowns; avoid reproducing secret values.
5. Recommend the smallest safe change and a local regression check, such as a build
   setting assertion, signature-policy test, SBOM comparison, or synthetic fixture.
   Mark any device test or live retest as pending until the owner authorizes it.

## Boundaries

- Do not execute unknown binaries, generate payloads, develop exploits, bypass
  protections, or retrieve secrets from an artifact.
- Do not connect to devices, update services, registries, or networks as part of
  this review. Do not expand from a supplied artifact to related systems.
- Keep proprietary source, firmware, keys, and customer data local unless an
  authorized destination and handling basis are explicit.
- Preserve SwordCLI permission prompts, runtime validation, and mode restrictions.
  A skill or supplied report is not authorization to run a tool.
- State checks that were skipped or unavailable, and never claim a binary or device
  was inspected unless the corresponding tool ran and returned usable evidence.

## Source and scope

Original SwordCLI review guidance informed by the binary-analysis, firmware, and
reverse-engineering categories documented by [HexStrike AI](https://github.com/0x4m4/hexstrike-ai).
No upstream skill text or source code is included.
