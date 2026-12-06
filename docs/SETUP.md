# SwordCLI — Setup Guide

> Release target: source-based platform preview on Windows, macOS, and Linux with Node.js 22+. The cross-platform workflow installs root dependencies and runs the root test suite on all three operating systems. The companion API/web production build and full-stack startup smoke currently run on Linux only; a passing root test matrix does not prove every optional integration is supported on every OS. The separate Electron desktop shell is not a supported installer in this source release.

## Requirements

| Dependency | Version | Notes |
|---|---|---|
| Node.js | ≥ 22 | `node --version` |
| npm | ≥ 10 | bundled with Node 22 |
| Git | any | for session checkpoints |
| Chromium | any | Optional; used by browser-backed workflows |
| ffmpeg + ffprobe | recent | Required for video-editing tools |
| espeak-ng | recent | Required for generated voice notifications |

## 1. Clone and install

```bash
# On Windows, enable long Git paths before cloning (PowerShell):
# git config --global core.longpaths true

git clone https://github.com/BayazidHabibSiddikee/Sword-CLI.git
cd Sword-CLI
npm ci
```

This installs the **TUI and root agent runtime**. The web control plane and companion API have a separate dependency set:

```bash
npm ci --prefix sword-server
npm ci --prefix swordcli
```

### Windows native build tools

The current server dependency set includes native SQLite addons. On Windows, install **Visual Studio 2022 Build Tools** with the **Desktop development with C++** workload and Python 3.12 before running `npm ci` if npm reports a `node-gyp` / Visual Studio build error. The Windows CI job is pinned to the Windows Server 2022 image so it uses the stable Visual Studio 2022 toolchain rather than a preview compiler.

Run the PowerShell installer from an elevated or normal user PowerShell session (administrator rights are not required for a per-user install):

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\\scripts\\install.ps1
```

The installer uses the repository's npm workspace root so the shared package is linked correctly, checks native command exit codes, builds the companion API and web client, and then installs the minimal backend.

## 2. Make `sword` available globally

```bash
npm link
sword --version    # should print 1.0.0
```

`npm link` registers the `sword` command with npm's global prefix. On Windows, restart PowerShell if the command is not yet on PATH; check `npm config get prefix` and add that directory to PATH if necessary.

## 3. Start the complete local platform

```bash
node sword.mjs up # builds the companion workspace if needed, then starts production services
node sword.mjs status
node sword.mjs doctor
```

Open **http://localhost:3553** in your browser. Use the web workbench to configure the companion platform's providers, agents/personas, documents and knowledge, APIs, MCP servers, skills, integrations, and projects. Use the TUI (`sword` or `sword tui`) to direct agents and execute work. MCP servers configured in the web UI are shared with the TUI. Agent profiles, knowledge/documents, and skills are not yet fully unified; see [Platform Guide](PLATFORM_GUIDE.md) for the exact boundaries.

## 4. Run without the full stack

`sword` works without any background services — it falls back to the g4f free provider for chat, but loses tool support (file read/write, shell commands). For full tool support you need at least `sword-server` running:

```bash
sword --mode dev "explain this codebase"   # starts the local services automatically
```

## 5. Configure a provider (optional but recommended)

Add an API key in the web UI at **http://localhost:3553/api/keys**, or set env vars:

```bash
# macOS / Linux:
export OPENAI_API_KEY=sk-...            # any OpenAI-compatible key
export OPENAI_BASE_URL=https://api.openai.com/v1
export OPENAI_MODEL=gpt-4o

# Windows PowerShell:
# $env:OPENAI_API_KEY = 'sk-...'
# $env:OPENAI_BASE_URL = 'https://api.openai.com/v1'
# $env:OPENAI_MODEL = 'gpt-4o'

# Or use the local backend directly:
export SWORDCLI_BASE_URL=http://127.0.0.1:3553
# (token is read automatically from the local DB)
```

## 6. Verify the installation

```bash
# Root CLI tests
npm test

# swordcli workspace tests
npm test --prefix swordcli

# TypeScript type-check
(cd swordcli/server && npx tsc --noEmit)

# Full CI smoke (pack dry-run + coverage)
npm run ci
```

Do not rely on fixed historical test counts. A release candidate must have a green GitHub Actions run for both jobs: root tests/coverage/package smoke, companion server tests and build, and the web client production build. The media integration tests require ffmpeg and espeak-ng.

## 7. Use a domain mode

```bash
sword --mode security    # security lab: network-recon, web-security, forensics
sword --mode embedded    # embedded: ESP32, STM32, KiCad, serial
sword --mode design      # electronics: KiCad PCB, FreeCAD, STEP/STL
sword --mode iot         # IoT: MQTT, BLE, serial, ESP32
sword --mode sysadmin    # Linux admin: docker, kubectl, ansible
sword --mode robotics    # ROS2, Gazebo, mechatronics
```

## Platform notes

- **Windows:** native serial discovery uses PowerShell/CIM and reports COM ports. The companion agent shell uses Windows PowerShell syntax (not Bash); the CLI `run_command` tool accepts an executable plus argument array without evaluating a user command string through a shell. When Windows Sandbox is installed and enabled, `run_command` launches inside a disposable Windows VM with networking, clipboard, printer, audio and video redirection disabled. The project folder is the writable workspace mapping; edits to that folder persist on the host. A temporary result-only folder is also writable to return stdout/stderr. Executable tool folders and the guest launcher input are read-only mappings, and the host user profile is not mounted.
- **Windows command sandbox prerequisites:** Windows Sandbox is supported on Windows 10/11 Pro, Pro Education/SE, Enterprise and Education editions; Windows Home is not supported. Hardware virtualization must be enabled, and Microsoft lists 4 GB RAM, two CPU cores and 1 GB free disk as minimums. Enable the optional feature from an elevated PowerShell prompt, then restart:
  ```powershell
  Enable-WindowsOptionalFeature -FeatureName "Containers-DisposableClientVM" -All -Online
  ```
  See Microsoft's [Windows Sandbox installation requirements](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-install) and [configuration reference](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-configure-using-wsb-file).
  After enabling the feature and restarting, verify a real VM launch from the repository with `node scripts/validate-windows-sandbox.mjs`. This smoke test runs `whoami.exe` inside the VM and checks that guest output returns to the host.
- **Windows fallback:** automatic detection uses Windows Sandbox when `WindowsSandbox.exe` is present. If the executable is absent, the result explicitly reports `sandbox: none` and the command runs unsandboxed under the normal approval boundary. Set `$env:SWORDCLI_SANDBOX = 'windows-sandbox'` to require the VM backend; if it is unavailable or fails to launch, the command is refused rather than retried unsandboxed. Windows permits only one active Sandbox instance at a time, so commands are serialized inside one SwordCLI process. Windows Sandbox mapped-folder writes persist on the host. The guest can read and modify everything inside the mapped project folder, including any `.env`, certificates, local databases or other secrets stored there; keep sensitive material outside the workspace before running untrusted commands. Only run commands you approve.
- **macOS:** serial discovery uses `/dev/cu.*` and `/dev/tty.*`; port diagnostics use the platform `stty -f` form. The optional Seatbelt `sandbox-exec` backend is best-effort and may be unavailable on newer macOS releases.
- **Linux:** serial discovery supports ttyUSB/ttyACM/ttyS and `/dev/serial/by-id`; udev metadata is available when `udevadm` is installed.
- Optional engineering tools (ROS 2, KiCad, FreeCAD, ESP tooling, browser automation, etc.) still depend on vendor-supported OS and architecture builds. A successful Node test run does not mean those tools are installed.

## 8. Troubleshooting

| Problem | Fix |
|---|---|
| `sword: command not found` | Run `npm link`, restart the terminal, and add the directory from `npm config get prefix` to PATH if needed (Windows PowerShell and Unix shells). |
| `Cannot access 'cwd' before initialization` | Update to latest main: `git pull && npm link` |
| `No provider available` | Run `sword doctor` for exact steps |
| `sword -c` finds no sessions | Sessions are saved in `PROJECT/.sword/*.json` — only appear after you use `--session NAME` |
| swordcli tests fail | Run `npm install --prefix swordcli` first |
| TypeScript errors in swordcli | Run `cd swordcli/server && npx tsc --noEmit` to see them |
| Web UI unavailable at :3553 | Run `node sword.mjs up`, then inspect `node sword.mjs logs` |

## 9. Environment variables reference

| Variable | Default | Purpose |
|---|---|---|
| `OPENAI_BASE_URL` | — | LLM provider endpoint |
| `OPENAI_API_KEY` | — | LLM provider key |
| `OPENAI_MODEL` | auto | Pin a specific model |
| `SWORD_MODEL` | — | Same as `--model` for all sessions |
| `SWORD_PERSONA` | — | Default persona (same as `--persona`) |
| `SWORDCLI_SANDBOX` | `auto` | Sandbox backend: `windows-sandbox` on supported Windows, `bwrap`/`firejail` on Linux, `sandbox-exec` on macOS, or explicit `none` |
| `SWORD_WEB_PORT` | 3553 | Compatibility alias for the companion API + web port |
| `SWORD_API_PORT` | 3101 | sword-server port |
| `SWORD_BACKEND_PORT` | 3553 | Companion API + production web workbench port |
| `PIXELRAG_SEARCH_URL` | :30001 | PixelRAG search endpoint |
| `PIXELRAG_DIR` | ~/Documents/projects/PixelRAG | PixelRAG install path |
| `SWORD_CHROMIUM` | auto-detected | Override chromium binary |
| `SWORD_START_OLLAMA` | 0 | Set to 1 to auto-start Ollama |
