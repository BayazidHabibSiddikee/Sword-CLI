---
name: hexstrike-threat-intel-review
description: Triage supplied vulnerability and threat intelligence with freshness, applicability, and evidence checks.
---

# Threat intelligence review

Use this workflow for supplied advisories, indicators, vulnerability intelligence exports, and incident context. HexStrike AI documents vulnerability intelligence capabilities; this guide reviews supplied material and does not fetch exploit code or initiate activity against a target.

## Workflow

1. Record the source, collection time, source publication and update dates, tool or feed version, and whether the export is complete. Preserve the supplied artifact.
2. For each advisory or indicator, record its exact identifier, affected product or context, confidence, source, expiration or review date, and evidence location.
3. Check applicability against supplied asset, package, version, configuration, or event evidence. A name match, severity score, or indicator hit alone does not establish exposure or compromise.
4. Look for withdrawn, superseded, duplicated, stale, disputed, or context-dependent intelligence. Record feed coverage and unavailable enrichment as limitations.
5. Separate an observed event from an analyst hypothesis. Do not infer attribution, intent, or successful exploitation from a single indicator.
6. Recommend proportionate defensive actions such as monitoring, version verification, containment planning, or a reversible configuration change. Define how each action can be checked using local or authorized evidence.

## Boundaries and reporting

- Do not retrieve, generate, or execute exploit material as part of intelligence triage.
- Do not contact listed infrastructure, test credentials, or scan systems based on an indicator.
- Do not upload private logs, package inventories, or customer data to an external service without an authorized destination and handling basis.
- Report confirmed evidence, source-reported intelligence, assumptions, false-positive rationale, and skipped checks separately. Avoid claiming a system is safe or compromised without supporting evidence.

## Source

Original SwordCLI review guidance informed by the vulnerability intelligence categories documented by [HexStrike AI](https://github.com/0x4m4/hexstrike-ai). No upstream skill text or source code is included.
