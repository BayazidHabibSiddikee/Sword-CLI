---
name: hexstrike-forensics-review
description: Organize supplied endpoint, memory, disk, or network forensic findings while preserving evidence provenance and uncertainty.
---

# Forensic result review

Use this guide to interpret supplied forensic exports or investigation notes. The HexStrike AI public catalog names memory, disk, binary, and network analysis tools; this skill does not acquire evidence or run forensic commands.

## Workflow

1. Establish who collected the material, from which authorized system, when, with what tool and version, and whether the acquisition or export completed. Preserve originals and work on a copy.
2. Record available hashes, time zone, clock assumptions, source path, and any transfer or transformation steps. If provenance is missing, call it out instead of implying chain of custody.
3. Build a timeline only from supplied timestamps and identify clock skew, duplicate events, parser assumptions, and gaps. Cite the artifact and location for every claimed observation.
4. Separate direct artifacts from analyst interpretation and tool-generated conclusions. Correlate independent evidence where available; do not infer attribution or intent from a single indicator.
5. Suggest preservation and containment steps that avoid altering the original evidence. Mark any validation that would require access to a live system or additional collection as pending authorization.

## Boundaries and output

- Do not collect data from a device, account, or network that is not explicitly authorized.
- Do not extract, expose, or reproduce secrets, personal content, or unrelated user data. Minimize and redact evidence in summaries.
- Do not modify original evidence or claim a forensic acquisition, hash verification, or tool run occurred unless there is recorded execution evidence.
- Report artifact-backed observations, hypotheses, limitations, and unperformed checks in separate sections.

## Source

Original SwordCLI workflow informed by the forensics and analysis categories listed in [HexStrike AI](https://github.com/0x4m4/hexstrike-ai). No upstream skill text or source code is included.
