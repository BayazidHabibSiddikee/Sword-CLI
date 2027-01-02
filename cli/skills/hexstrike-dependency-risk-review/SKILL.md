---
name: hexstrike-dependency-risk-review
description: Triage supplied dependency, package, image, and vulnerability intelligence reports with reproducible evidence.
---

# Dependency and vulnerability intelligence review

Use this workflow for supplied SBOMs, lockfiles, image inventories, package audit output, and CVE or advisory reports. HexStrike AI documents vulnerability intelligence and software assessment capabilities; this skill reviews artifacts and does not fetch or execute exploit material.

## Workflow

1. Record the repository or image identity, immutable revision or digest, package ecosystem, scan time, scanner and database versions, and completion status. Treat missing manifests or partial scans as coverage gaps.
2. Identify each package by ecosystem, exact version, direct or transitive status, and the manifest or image layer that introduced it. Preserve the supplied files and avoid printing environment variables or registry credentials.
3. Match advisories against the exact affected version range and package identity. Check publication and modification dates, withdrawn or disputed status, and whether a fix is available. Do not treat a package-name match or CVSS score alone as proof that the product is affected.
4. Evaluate reachability and context using only supplied source, configuration, and deployment evidence. Separate “present in inventory” from “reachable in the deployed application.”
5. Recommend the smallest supported mitigation: a fixed version, a safe configuration change, or temporary containment. Note compatibility constraints and identify when maintainers have not published a fix.
6. Validate the change with a clean lockfile or image rebuild and a repeatable local audit. Compare results at the same revision and ruleset, and record residual findings.

## Boundaries and reporting

- Do not download, build, or run exploit code as part of advisory triage.
- Do not upload private manifests, source, images, or customer data to an external service without an authorized destination and data-handling basis.
- Do not claim a vulnerability is exploitable or a system is clean without evidence for reachability and scan coverage.
- Report confirmed affected versions, unresolved matches, false positives with their basis, missing coverage, and skipped checks separately.

## Source

Original SwordCLI review guidance informed by the vulnerability intelligence and software assessment categories in [HexStrike AI](https://github.com/0x4m4/hexstrike-ai). No upstream skill text or source code is included.
