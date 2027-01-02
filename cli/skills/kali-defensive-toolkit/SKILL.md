---
name: kali-defensive-toolkit
description: Select and use Kali Linux tools for authorized defensive inventory, configuration review, local code and dependency checks, packet evidence, and incident triage.
---

# Kali defensive toolkit

The skill bundles `catalog.json`, a snapshot of all 778 package entries and
2,334 command names linked from Kali's All Tools index on 2026-12-21. Search
that file by package or command name when the user names a Kali tool; then open
its official package page to verify current purpose and behavior. The snapshot
is a lookup aid and can age. Check the live index for packages added or renamed
since that date. Package and command names are kept distinct so you do not try
to invoke a source package as an executable.

Use Kali tools to reduce risk in systems the user owns or is explicitly authorized to assess. The SwordCLI defensive mode is artifact-first: analyze local files, configuration, package metadata, operator-supplied reports, and packet captures. It does not launch live network probes or captures. State scope, environment, and evidence source. Do not scan public or third-party targets, exploit findings, evade monitoring, persist, exfiltrate, crack credentials, phish, or disrupt services. If the request needs an active check, ask for a narrowly scoped report from an authorized operator or offer an offline configuration review.

## Find the right tool

Use `search_kali_tools` to find package and command names in the bundled index. Kali's package and tool set changes over time. The bundled index provides broad package and command coverage, while the [official Kali Tools catalog](https://www.kali.org/tools/all-tools/) remains authoritative for current entries. The catalog links a package entry to its description and upstream project. Use Kali's [tool documentation](https://www.kali.org/docs/tools/kali-tools/) to resolve local manuals, help output, and online use cases. The [Kali metapackage reference](https://www.kali.org/docs/general-use/metapackages/) explains purpose-specific package groups. Do not install packages, change repositories, or run elevated commands unless the user requests that change.

Kali groups packages into metapackages. Prefer a narrow category selected by the operator over `kali-linux-everything`; the [metapackage reference](https://www.kali.org/docs/general-use/metapackages/) describes current groups. A package being present does not prove its service, privileges, data source, or hardware are ready.

## Resolve any catalog entry

Use this process for any Kali package, including tools not named in the examples below:

1. Search the official all-tools page by the package name. Read the linked Kali entry to understand its purpose, supported inputs, outputs, and upstream documentation.
2. Distinguish the source package from its binary package and executable. A catalog `$` marker identifies a command; a package may expose several commands or none. Confirm the local command with `command -v`, then inspect `man COMMAND` or `COMMAND --help` where available.
3. Classify the requested operation as offline file analysis, local configuration inspection, passive evidence review, active network traffic, credential handling, destructive change, or exploit-like behavior. Never infer safety from a tool's name or category.
4. For offline analysis, use only the exact supplied file or report and preserve the original. For this defensive mode, do not launch active network checks, live capture, credential attacks, exploits, or destructive actions. Request output from an authorized operator when that evidence is needed.
5. If the entry or its effects cannot be established, say what is unknown and stop at read-only evidence review. Do not guess an invocation or substitute a similarly named tool.

## Defensive workflows

| Need | Kali examples | Safe evidence and use |
| --- | --- | --- |
| Local network inventory | `nmap`, `arp-scan`, `netdiscover`, `nbtscan` | Review an operator-supplied inventory report or an isolated lab report. Do not infer authorization from network reachability. Keep exact scope, timing, and scan options with the evidence. |
| DNS and public exposure review | `dnsrecon`, `amass`, `theHarvester`, `whois` | Review supplied results for domains the user owns or is authorized to assess. Minimize collection and redact personal data. Prefer supplied DNS exports. |
| TLS and service configuration | `testssl.sh`, `sslscan`, `sslyze`, `whatweb` | Review a saved report. These can send traffic, so the defensive CLI must not launch them against an endpoint. |
| Web application configuration | OWASP ZAP, `nikto`, `wapiti` | Review reports from a local test instance or authorized assessment. These are active probes; the defensive CLI must not launch them against an endpoint. No exploit payloads or authentication bypass. |
| Source and dependency hygiene | `gitleaks`, `trivy`, `syft`, `trufflehog` | Run against user-provided source, images, or SBOMs. Keep scanning local where possible. Redact secrets from output and verify advisories against current authoritative sources. |
| Packet evidence | `tshark`, `tcpdump`, Wireshark | Analyze a user-supplied capture. Preserve the original and note its source, filter, and time range. Do not start live capture from defensive mode. |
| Host and file triage | `lynis`, `chkrootkit`, `rkhunter`, `clamav`, `yara`, `binwalk`, `exiftool` | Review output from an owned host or inspect local files. Scanners can produce false positives; report signatures and versions. Do not delete or quarantine evidence automatically. |
| Disk and file forensics | `sleuthkit`, Autopsy, `foremost`, `bulk_extractor`, `testdisk`, `exiftool`, `ewf-tools` | Work from a copy or forensic image, hash inputs, retain provenance, and avoid mounting evidence read-write. Explain format limitations. |
| Wireless visibility | `Kismet`, `iw`, `btmon` | Review supplied passive captures and inventory reports. Do not deauthenticate, impersonate access points, capture credentials, or transmit to nearby devices. |
| Reporting | `faraday`, `dradis`, `cherrytree` | Import only authorized, redacted findings. Separate confirmed evidence, inference, and unverified leads. Avoid including secrets or unnecessary personal data. |

Names above are examples of Kali catalog entries, not guarantees that a command is installed or that its current flags match an older guide. Confirm availability and help output before describing a command. Never guess flags. This mode reviews the resulting evidence and does not run active network checks. When a report is missing, state that the check was not performed.

## Tool selection and execution sequence

1. Restate the allowed assets and the question the check must answer. Prefer local, read-only evidence.
2. Identify the relevant tool from the current Kali catalog and verify its installed version and documented flags.
3. Identify whether the operator-supplied check was active or privileged and record its scope and likely side effects. Do not launch it from this mode.
4. Use a narrow input, bounded runtime, and output file in the project evidence directory. Do not place credentials in command arguments or logs.
5. Preserve raw output with timestamp, tool version, command, and scope. Redact secrets in the report, not the retained original.
6. Classify results as confirmed finding, likely finding, false positive, unavailable check, or not assessed. A clean scanner result is not proof that a system is secure.
7. Recommend the smallest hardening change and verify it with a local validator, test, or repeat check. Do not deploy changes without the existing approval path.

For every finding include affected asset, evidence path, severity rationale, confidence, remediation, and verification method. State coverage gaps, stale signatures, unsupported formats, and data that was not inspected.

## Boundaries for high-impact tool families

Kali also distributes tools for exploitation, credential attacks, wireless disruption, social engineering, persistence, and evasion. This defensive skill does not provide procedures for those uses. Do not chain scanners into exploitation or turn discovered access into a foothold. For training, use an isolated, intentionally vulnerable lab with no external network and follow that lab's rules; keep the task to explaining the defensive lesson, evidence, and mitigation.
