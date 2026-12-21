---
name: ethics-footprint-spiderfoot
description: Interpret SpiderFoot results or plan a privacy-conscious asset inventory for domains and infrastructure the user owns. Use when reviewing a SpiderFoot export, checking exposed organizational assets, or comparing passive OSINT evidence with an asset inventory. Keywords: SpiderFoot, OSINT, passive DNS, domain inventory, asset exposure. Do not use to profile people or enumerate third-party targets.
---

# SpiderFoot defensive inventory and report review

SwordCLI does not bundle or launch SpiderFoot. Work from a user-supplied
SpiderFoot export, or help the user plan a narrow inventory for assets they
own. SpiderFoot modules can query third-party data providers, disclose target
identifiers, or perform active network checks. Treat module names as a data
flow and scope boundary, not as a blanket guarantee that a scan is passive.

## Review an existing export

1. Ask what asset the scan was authorized to cover, when it ran, and which
   modules were enabled. Redact API keys, email addresses, personal details,
   and internal hostnames before sharing the export.
2. Group observations by the exact domain, IP, certificate, or organization
   identifier. Keep provider and timestamp with every finding.
3. Separate direct observations from provider inferences. Corroborate
   high-impact findings against an authoritative inventory or a source the
   organization controls.
4. Prioritize unexpected exposed services, stale records, leaked secrets, and
   ownership mismatches. Do not treat a mention in a third-party database as
   proof that the asset is vulnerable or belongs to the user.
5. Recommend a concrete control owner and verification step. Preserve the
   original export and report uncertainty and coverage gaps.

## Plan an authorized inventory

- Set an explicit list of owned domains and ranges, excluded assets, data
  handling rules, and a time window before using SpiderFoot.
- Prefer passive modules and inspect each module's network behavior and data
  providers first. Never enable port scanning, banner grabbing, vulnerability
  checks, or other active modules in SwordCLI defensive mode.
- Minimize lookups involving personal identities. Don't use this workflow for
  doxxing, stalking, or profiling employees or unrelated people.
- Do not submit private logs or exports to external services without explicit
  user direction and an explanation of what data leaves the environment.

The upstream application is not included. The source collection is tracked in
the local Ethics Footprint folder; this guide is original SwordCLI material.
