# SwordCLI Local Code Audit

## What it does

Run `/code-audit` from an initialized SwordCLI session to inspect a local source tree using built-in, read-only heuristic checks.

```text
/code-audit
/code-audit ./src
/code-audit ./src --out source-audit.json
```

The report is written under the selected workspace's `.sword/` directory when `--out` is supplied. Output files are created with owner-only permissions where supported.

## Current checks

| Rule | Check | Default severity |
|---|---|---|
| SWORD001 | Possible hardcoded credentials | High |
| SWORD002 | Private-key marker | Critical |
| SWORD003 | Dynamic code evaluation | High |
| SWORD004 | TLS certificate verification disabled | High |
| SWORD005 | Python subprocess with `shell=True` | High |
| SWORD006 | Potentially unsafe shell command construction | Medium |
| SWORD007 | MD5/SHA-1 usage | Medium |
| SWORD008 | Potentially unsafe YAML deserialization | Medium |
| SWORD009 | Unsafe C string functions | High |
| SWORD010 | Debug mode enabled in configuration | Low |

## Safety and privacy

- The scanner reads local files only. It does not execute project code or make network requests.
- Symbolic links are skipped; dependency, build, cache, and SwordCLI state directories are excluded.
- Files larger than 1 MiB are skipped by default; the scan is bounded to 4,000 files.
- Detected credential values and private-key markers are redacted from evidence.
- The report contains relative file paths, line numbers, rule IDs, severity, confidence, evidence excerpts, and remediation guidance.
- The report is not automatically inserted into the authorized penetration-testing findings store. A local source-code heuristic is not proof of an authorized remote assessment.

## Limitations

This is an initial pattern-based scanner. It does not perform semantic analysis, taint tracking, dependency vulnerability matching, secret-history scanning, binary analysis, or runtime testing. Pattern matches can be false positives or false negatives. Verify every result manually.

For deeper analysis, integrate maintained tools such as Semgrep, Gitleaks, OSV-Scanner, and language-native analyzers through explicit, version-checked adapters. Do not silently download or execute tools.
