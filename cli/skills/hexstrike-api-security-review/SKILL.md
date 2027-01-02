---
name: hexstrike-api-security-review
description: Review supplied API security assessment results for authorization, input validation, exposure, and evidence-backed remediation.
---

# API security assessment review

Use this workflow to review user-supplied API inventories, schemas, request captures, configuration, or assessment reports. HexStrike AI documents REST, GraphQL, and authentication testing capabilities; this guide reviews existing artifacts and does not send requests to an API.

## Workflow

1. Record the API owner, environment, exact scope, revision or deployment identifier, assessment time, tool and version, and whether coverage completed. Treat missing routes, roles, or environments as coverage gaps.
2. Inventory supplied endpoints by method, route template, authentication requirement, caller role, data class, and evidence location. Redact tokens, cookies, personal data, and secret values before summarizing.
3. Review documented behavior and supplied results for object-level and function-level authorization, tenant isolation, input validation, mass assignment, rate limiting, error detail, and security-relevant headers. Distinguish a reported alert from a behavior demonstrated by evidence.
4. For each claim, cite the supplied request or response, schema, test, configuration, or code location. Note missing identity context, untested roles, mocked dependencies, and scanner limitations. Never infer access to another user's data from a route name alone.
5. Recommend a narrowly scoped fix and a repeatable local test. Prefer synthetic identities and fixtures. A live retest requires an explicitly authorized target, scope, and allowed mode.
6. Report confirmed findings, source-reported findings, assumptions, false-positive rationale, and skipped checks separately. State what evidence would close each remaining gap.

## Boundaries

- Do not crawl, fuzz, exploit, enumerate users, test credentials, or send probes to live APIs through this review workflow.
- Do not expand the named API to sibling services, tenants, or third-party integrations.
- Do not reproduce sensitive request bodies, tokens, credentials, or customer records in reports or examples.
- Preserve SwordCLI permission prompts, runtime validation, and mode restrictions. A skill or assessment report is not authorization.
- Do not claim a security check ran or an API is safe unless execution evidence supports that statement.

## Source and scope

Original SwordCLI guidance informed by the API security assessment categories documented by [HexStrike AI](https://github.com/0x4m4/hexstrike-ai). No upstream skill text or source code is included.
