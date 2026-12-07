# SwordCLI RC1 Release Manifest

- **Release Version / Tag**: `0.2.1-rc1` (`@swordcli/server@0.2.1`)
- **Artifact Source**: Image built from local commit `814c53f56800280859f2406b0e9b8bea3d71e1f1` on `feat/shared-agent-sessions-cron-security` (not pushed); RC1 hardening, `.trivyignore`, and release records squashed onto `release/rc1-hardening` at `2f5d1ea` and finalized in the tagged commit.
- **Docker Image**: `swordcli:rc1-remediated`
- **Local Image Configuration ID**: `sha256:fdeca4910af2ca375415f783ba997574de0bc78e224c995e84771d9b024edbbc`
- **Registry Manifest Digest**: `N/A` (local build; not yet pushed to a registry)
- **Base OS**: Debian `12.15` (Bookworm)
- **Node.js (Host build/test runtime)**: `v26.13.1` (tested on Node.js `26.x`)
- **Node.js (Docker production runtime)**: `v26.14.0`

## Verification & Test Results

- **Server Tests (`swordcli/server`)**: `SWORDCLI_DOCKER_SCANNER_TESTS=1 npm test` — 61/61 test files passed (**510 passed**, 0 skipped).
- **Isolated Semgrep Docker Test**: `SWORDCLI_DOCKER_SCANNER_TESTS=1 npm test -- src/__tests__/services/security-tools.test.ts` — **7/7 passed** (6.94s).
- **Root / CLI Tests**: `npm test` — **535 passed**, 2 skipped, 0 failed.
- **Builds & Lint**:
  - `swordcli/server`: `npm run build` (`tsc`) passed.
  - `swordcli/client`: `npm run lint` (`eslint .`) and `npm run build` (`tsc -b && vite build`) passed.

## Security Scanner Evidence

- **Trivy (`aquasec/trivy@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36`)**:
  - **DB Timestamp**: `2026-12-07T15:33+06:00` (`~/.cache/trivy/db`)
  - **Node.js (`node-pkg`)**: 0 CRITICAL, 0 HIGH
  - **Debian (`12.15`)**: 1 CRITICAL (`CVE-2023-45853` in `zlib1g`, `will_not_fix`), 16 HIGH (6 CVEs, all with no fixed version in Debian 12).
  - **Suppression Verification**: `--ignorefile /work/swordcli/.trivyignore --show-suppressed` exited 0 (0 unsuppressed CRITICAL/HIGH findings; 17 accepted findings shown as suppressed).
- **Semgrep (`semgrep/semgrep@sha256:04b2b602cba39cfa1fefc2b860cab08cbed0037ac665cbdeaad4b2da9e0c1368`)**:
  - Verified `--network none`, `--read-only`, `HOME=/tmp`, `SEMGREP_ENABLE_VERSION_CHECK=0`, `--disable-version-check`, SQLite `security_findings` persistence, and fail-closed behavior on missing rules.
- **Gitleaks (`ghcr.io/gitleaks/gitleaks@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f`, `v8.30.1`)**:
  - Normalization and redaction unit tests in `security-tools.test.ts` passed.
  - Full-repository git scan (`detect --source /repo --redact`): **433 commits scanned** (~22.46 MB), **44 findings** detected in git history (values redacted; original scan evidence preserved):
    - **Confirmed real credential**: 0
    - **Historical credential already rotated**: 0
    - **Non-functional test/example value**: 40 (`keys.test.ts` x21, `README.md`/`docker/README.md`/`mac-app.md` x11, `.github/workflows/ci.yml` x5, `scripts/smoke-platform.mjs` x2, `npm-auth-cache.test.mjs` x1)
    - **False positive**: 4 (`sword-server/src/db.js:120`, `scripts/sync-freellmapi-keys.cjs:19`, `character-flow/swordcli/lab-expert/bugs.txt:46`, `character-flow/character-flow/langgraph-agent.js:18`)
    - **Uncertain / requires investigation**: 0
    - **Remediated**: 0 (no real credentials exposed) | **Unresolved**: 0

## Residual-Risk Acceptance Record

- **Status**: Accepted for RC1 — `Reviewed 2026-12-07, accepted, re-scan before GA.`
- **Scope**: 17 unfixable Debian 12 OS-package findings (7 CVEs) documented in [DEPLOYMENT.md](DEPLOYMENT.md#rc1-container-image-residual-risk-register-trivy) and recorded in [.trivyignore](.trivyignore).
- **GA Gate**: Re-scan `swordcli:rc1-remediated` against an updated Trivy DB before General Availability.
- **QEMU Clean-VM Installation**: Pending (host has `qemu-system-x86_64` and `qemu-img`, but no Debian `.qcow2`/`.img` base image was present).

## Installation & Rollback

See [DEPLOYMENT.md](DEPLOYMENT.md) for production Docker Compose deployment, volume backup, and rollback instructions.
