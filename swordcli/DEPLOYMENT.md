# SwordCLI installation and deployment

SwordCLI supports a native installation for CLI/TUI use and an optional Docker Compose deployment for a self-hosted web/API service. Docker is not required for the native CLI. The Docker image runs the API and built web client together; Cron schedules, run history, agent sessions, and other server data persist in the `swordcli-data` volume.

## Native installation

The installer requires Git, Node.js 22 or newer, and npm. It uses the root and companion workspace lockfiles with `npm ci`, then builds the server and client. On Linux, if `better-sqlite3` has no prebuilt binary for the selected Node.js/platform combination, install Python 3, `make`, and a C++ compiler; the native installer does not provision OS packages. Docker is not installed or invoked by this path.

```sh
./scripts/install.sh
```

The installer configures the companion server from `swordcli/.env`. It preserves a valid existing encryption key, migrates a legacy root `.env` when needed, or generates a random key for a new installation. The workspace `.env` is restricted to mode `0600`; keep it and the server data together when backing up.

For updates, run `scripts/install.sh --update`. This updates source and dependencies without removing `.env` or server data. Back up `swordcli/server/data` before updating.

The installed companion API on port 3553 is the primary native backend and is started before the optional legacy `sword-server` fallback. The launcher now uses the companion API directly when it is healthy and does not attempt to start the fallback on that path. If the companion API is unavailable, the launcher tries the legacy fallback; when it is not installed, the agent reports the unavailable backend and uses the configured provider fallback.

Security Lab scanner binaries are not bundled with the native installer. Scans use bubblewrap when its network namespace probe succeeds; otherwise native installs can use a local Docker daemon with the version-pinned scanner images below preloaded. Docker scanner containers have no network, a read-only workspace mount, a read-only root filesystem, dropped capabilities, no-new-privileges, bounded CPU/memory/PIDs, and no host credentials. Timed-out containers are explicitly stopped. Docker access is optional and is not installed by SwordCLI; access to the host Docker daemon is privileged and should be limited to trusted users.

```sh
docker pull semgrep/semgrep:1.188.0-nonroot
docker pull ghcr.io/gitleaks/gitleaks:v8.30.1
docker pull aquasec/trivy:0.77.0
trivy --download-db-only
```

Semgrep additionally requires project-local rules. Trivy mounts `$HOME/.cache/trivy` read-only and requires the database to be present; scan execution never downloads or updates it. The production Compose container does not mount a Docker socket or contain the Docker CLI, so scanner execution there remains unavailable unless a separate, isolated scanner service is deployed. Missing isolation or prerequisites fail closed; there is no unrestricted host-execution fallback.

## Local production deployment

Docker Engine and the Compose plugin are required. The production image is built from the pinned Node.js 26.14.0 Debian slim image; compiler packages are confined to the build stage. The runtime runs as the unprivileged `node` user.

```sh
cd swordcli
docker compose up -d --build
docker compose ps
docker compose logs -f swordcli
```

The production Compose port is always published on host loopback (`127.0.0.1`); there is no bind-address override because the agent API does not provide authentication for direct remote access. For remote use, keep this port private and put an authenticated TLS reverse proxy in front of it. Production startup requires a 64-character hexadecimal `ENCRYPTION_KEY`; place it in an untracked `swordcli/.env` file with mode `0600` or inject it through the deployment environment. Keep the key stable across restarts and upgrades, and never put it in the Compose file or image. Docker administrators can inspect container environment values, so restrict Docker daemon access. Other optional application settings can use the same `.env` file.

Resource defaults can be adjusted with `SWORDCLI_MEMORY_LIMIT`, `SWORDCLI_CPU_LIMIT`, and `SWORDCLI_PIDS_LIMIT`. The container has a read-only root filesystem, a bounded temporary filesystem, dropped Linux capabilities, and `no-new-privileges`. Its bridge network permits outbound connections needed by configured model providers; it does not publish any additional ports.

## Development

The separate development Compose file mounts the source tree and runs the existing LAN development script. The API and Vite ports are still host-loopback-only.

```sh
cd swordcli
docker compose -f docker-compose.dev.yml up --build
```

## Data, upgrades, and rollback

The `swordcli-data` volume stores the SQLite database and related server files; `swordcli-library` stores the server's library data. In production, `ENCRYPTION_KEY` is **not** stored in `swordcli-data`—it is supplied via `swordcli/.env` (mode `0600`) or the deployment environment. Back up `swordcli/.env` (or your secret manager's `ENCRYPTION_KEY`) **separately and securely** alongside both volumes before upgrades; losing `ENCRYPTION_KEY` makes encrypted credentials in the SQLite database unrecoverable. The SQLite volume is sensitive:

```sh
docker run --rm \
  -v swordcli_swordcli-data:/data:ro \
  -v "$PWD:/backup" \
  alpine:3.21 \
  tar -C /data -czf /backup/swordcli-data-backup.tar.gz .
docker run --rm \
  -v swordcli_swordcli-library:/data:ro \
  -v "$PWD:/backup" \
  alpine:3.21 \
  tar -C /data -czf /backup/swordcli-library-backup.tar.gz .
```

Compose project names affect volume names; check the actual name with `docker volume ls` before backup or restore. Keep a backup outside the volume.

For a registry deployment, build and publish an immutable version tag in a registry you control, then set `SWORDCLI_IMAGE` to that exact tag on the host. Pull and deploy it with:

```sh
docker compose pull
docker compose up -d --no-build
```

To roll back, set `SWORDCLI_IMAGE` to the previous immutable tag and recreate the service. The named volume is retained, but database migrations are not guaranteed to be reversible; restore the pre-upgrade volume backup if the old application version is incompatible with the migrated database. Never use `docker compose down -v` unless permanent deletion of application data is intended.

## RC1 Container Image Residual-Risk Register (Trivy)

- **Image scanned**: `swordcli:rc1-remediated` (Debian 12.15)
- **Scanner**: `aquasec/trivy@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36`
- **Trivy DB timestamp**: `2026-12-07T15:33+06:00` (`~/.cache/trivy/db`)
- **Node.js / `node-pkg` findings**: 0 CRITICAL, 0 HIGH
- **OS (`debian 12.15`) findings**: 1 CRITICAL, 16 HIGH (0 fixable; all 17 have no fixed version in Debian 12)

| Severity | CVE | Package(s) | Installed Version | Fixed Version | Debian Status | Mitigation & Limitations |
| --- | --- | --- | --- | --- | --- | --- |
| CRITICAL | `CVE-2023-45853` | `zlib1g` | `1:1.2.13.dfsg-1+deb12u1` | None | `will_not_fix` | Affects `minizip` (`zipOpenNewFileInZip4_6`); Debian's `zlib1g` binary package does not build/ship `minizip`. |
| HIGH | `CVE-2026-53613` | `bsdutils`, `libblkid1`, `libmount1`, `libsmartcols1`, `libuuid1`, `mount`, `util-linux`, `util-linux-extra` | `2.38.1-5+deb12u3` (`bsdutils`: `1:2.38.1-5+deb12u3`) | None | `affected` | TOCTOU in `mount`; container runs non-root without `CAP_SYS_ADMIN` (`--cap-drop=ALL`). |
| HIGH | `CVE-2025-69720` | `libtinfo6`, `ncurses-base`, `ncurses-bin` | `6.4-4` | None | `affected` | No upstream Debian 12 fix; terminal UI libraries not exposed to untrusted network input in server container. |
| HIGH | `CVE-2026-16742` | `libsystemd0`, `libudev1` | `252.39-1~deb12u2` | None | `fix_deferred` | No upstream Debian 12 fix; systemd/udev daemons are not running in the container. |
| HIGH | `CVE-2026-41992` | `gzip` | `1.12-1` | None | `fix_deferred` | No upstream Debian 12 fix; `gzip` CLI is not invoked on untrusted archives by the server. |
| HIGH | `CVE-2026-54369` | `libacl1` | `2.3.1-3` | None | `fix_deferred` | No upstream Debian 12 fix; no ACL-parsing attack surface exposed. |
| HIGH | `CVE-2026-9538` | `perl-base` | `5.36.0-7+deb12u4` | None | `fix_deferred` | `perl-Archive-Tar` DoS; Perl is not invoked by the Node.js application runtime. |

**Residual-Risk Acceptance Requirements**:
- Release owner must explicitly accept the 17 unfixable Debian 12 OS-package findings above for RC1.
- Re-scan `swordcli:rc1-remediated` against an updated Trivy DB before GA and apply Debian security updates as soon as upstream fixes are published.

## Safe Use

Only run SwordCLI and its Security Lab scanners against systems, repositories, and targets (such as authorized HTB environments) that you own or have explicit written authorization to test. Keep the companion API bound to loopback (`127.0.0.1:3553`) and never expose it directly to untrusted networks.
