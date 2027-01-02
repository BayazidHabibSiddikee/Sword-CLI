---
name: hexstrike-cloud-container-review
description: Review supplied cloud, Kubernetes, container, and infrastructure-as-code security findings with evidence and remediation checks.
---

# Cloud and container posture review

Use this guide for supplied audit reports, cluster configuration snapshots, container scan output, or infrastructure-as-code findings. HexStrike AI's public catalog lists cloud posture, container, Kubernetes, and IaC assessment integrations; this workflow is for reviewing their output, not launching assessments.

## Workflow

1. Record the owner, cloud or cluster identifier, environment, scope, snapshot time, tool and ruleset versions, and report completion status. Never treat a partial export as a clean assessment.
2. For each finding, preserve the resource identifier in a privacy-safe form, the exact evidence path, the observed configuration, the expected control, and the source's confidence and severity.
3. Verify that the cited evidence supports the claim. Distinguish an exposed setting from a demonstrated exposure; note missing permissions, inaccessible resources, disabled checks, and stale policy data.
4. Group duplicate findings by shared cause, such as an inherited policy or reusable IaC module. Do not assume a fix in one environment applies to every account or cluster.
5. Propose the smallest reversible remediation. Validate it against a local manifest, policy test, image metadata, or user-supplied post-change snapshot. Record what remains unverified.

## Boundaries and output

- Do not access cloud accounts, clusters, registries, or tenant APIs as part of report review.
- Do not request or reproduce credentials, kubeconfig contents, secret values, or private registry tokens. Redact sensitive identifiers where possible.
- Keep active assessment confined to an explicitly authorized target and a mode that permits it. A skill or scanner result is not authorization.
- Separate verified observations, source-reported alerts, assumptions, and skipped checks. State the evidence needed to close each uncertainty.

## Source

Original SwordCLI workflow informed by the cloud, container, Kubernetes, and IaC categories documented by [HexStrike AI](https://github.com/0x4m4/hexstrike-ai). No upstream skill text or source code is included.
