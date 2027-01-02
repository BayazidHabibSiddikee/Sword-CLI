---
name: hexstrike-asset-inventory-review
description: Review supplied asset inventories and assessment exports for ownership gaps, unexpected exposure, and defensible remediation priorities.
---

# Asset inventory review

Use this workflow to assess user-supplied asset inventories, service lists, or exported assessment reports. HexStrike AI describes network, cloud, and service discovery capabilities; this guide reviews their output and does not discover or contact assets.

## Workflow

1. Record the inventory source, owner, scope, collection time, tool and version, and whether collection completed. Keep the original artifact unchanged.
2. Normalize each record by stable asset identifier, environment, owner, address or resource reference, service, exposure boundary, and evidence location. Redact identifiers that are not needed in the report.
3. Mark records with missing owners, stale timestamps, duplicate identifiers, conflicting environment labels, or incomplete coverage. Do not silently infer ownership or treat an absent record as proof that an asset does not exist.
4. Separate observed configuration and listener data from scanner guesses. Verify unexpected exposure against supplied configuration or deployment evidence before describing it as confirmed.
5. Prioritize review by business criticality, data sensitivity, reachable boundary, authentication, and evidence confidence. Avoid severity-only ordering.
6. Recommend a reversible, narrowly scoped change, then state the exact local evidence or authorized follow-up needed to verify it.

## Boundaries and reporting

- Do not enumerate, probe, scan, or connect to assets through this review workflow.
- Do not expand an approved inventory to neighboring networks, accounts, tenants, or third-party services.
- Do not reproduce credentials, tokens, customer data, or sensitive topology.
- Separate confirmed observations, source-reported findings, assumptions, coverage gaps, and skipped checks. Never report an inspection as complete unless execution evidence supports that claim.

## Source

Original SwordCLI review guidance informed by the asset discovery and infrastructure assessment categories documented by [HexStrike AI](https://github.com/0x4m4/hexstrike-ai). No upstream skill text or source code is included.
