---
name: hexstrike-network-exposure-review
description: Review supplied network discovery, service inventory, DNS, and TLS assessment results for an owned environment.
---

# Network exposure review

Use this workflow to review exported network assessment results and configuration snapshots. HexStrike AI documents network reconnaissance and scanning integrations; this skill does not initiate probes or connect to a target.

## Workflow

1. Record the asset owner, exact authorized range or hostname, environment, collection time, tool and version, and whether the collection completed. Do not infer scope from discovered neighbors.
2. Normalize the supplied inventory by asset, address, port, protocol, service identification, and evidence location. Preserve the original export and redact public or internal identifiers in summaries when they are not needed.
3. Separate observed listeners and DNS records from scanner guesses. Service fingerprints, banners, and inferred versions are leads; verify them against supplied package, host, or configuration evidence before asserting a vulnerability.
4. Check for stale records, NAT or load-balancer effects, duplicate assets, clock skew, partial reachability, and missing credentials. Report blind spots as unassessed.
5. Prioritize unexpected exposure by business purpose, reachable boundary, authentication, data sensitivity, and evidence confidence. Recommend a minimal change such as removing an unused listener, restricting an ingress rule, or correcting a TLS configuration.
6. Validate a proposed fix with a local configuration test or a new explicitly authorized snapshot. Keep before-and-after evidence and note any unverified paths.

## Boundaries and reporting

- Do not run scans, port probes, DNS enumeration, brute-force checks, or service interactions through this review workflow.
- Do not expand a supplied target to adjacent address ranges, domains, cloud accounts, or third-party networks.
- Do not expose credentials, session material, customer data, or sensitive topology in the report.
- Distinguish evidence-backed observations, scanner hypotheses, assumptions, and skipped checks. A report title or severity is not proof of impact.

## Source

Original SwordCLI review guidance informed by the network reconnaissance categories in [HexStrike AI](https://github.com/0x4m4/hexstrike-ai). No upstream skill text or source code is included.
