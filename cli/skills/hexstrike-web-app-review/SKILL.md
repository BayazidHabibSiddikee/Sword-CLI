---
name: hexstrike-web-app-review
description: Triage supplied web security assessment results, validate evidence, and plan low-risk fixes for an owned application.
---

# Web application assessment review

Use this guide to review reports or artifacts produced by a web security assessment. The upstream HexStrike AI project documents web scanners, crawlers, browser inspection, and TLS analysis; this guide does not install or run those tools.

## Workflow

1. Confirm the application, owner, approved scope, assessment date, and whether the report is complete. If any are unknown, limit work to the supplied artifact and label the gap.
2. Inventory each result by affected route or component, evidence location, observed response, scanner/tool version, confidence, and severity assigned by the source.
3. Separate a scanner alert from a confirmed vulnerability. Check whether the supplied evidence actually demonstrates the claimed behavior; mark inaccessible routes, authentication gaps, and skipped checks explicitly.
4. Deduplicate related alerts and account for application version, environment, and stale signatures. Do not infer exploitability from a title or severity score alone.
5. Recommend a narrowly scoped change, such as correcting a security header or input validation issue. Prefer a local test or configuration check to validate the fix. Retesting a live system requires explicit scope and an allowed mode.

## Boundaries and output

- Do not initiate crawling, fuzzing, injection tests, exploit chains, or requests to a live target from this review workflow.
- Do not expand the named application to neighboring domains, tenants, or third-party services.
- Preserve private request data, cookies, tokens, and customer content; redact them from notes and examples.
- Report confirmed findings, unverified scanner output, assumptions, and skipped checks separately. Never claim an inspection ran without tool execution evidence.

## Source

Original SwordCLI workflow informed by the web application testing capabilities listed in [HexStrike AI](https://github.com/0x4m4/hexstrike-ai). No upstream skill text or source code is included.
