# Contributing to SwordCLI

Thank you for considering a contribution to SwordCLI.

## Why this project exists

SwordCLI aims to give engineers, developers, robotics and embedded-systems builders, researchers, students, makers, system administrators, and ethical hackers a practical AI-powered technical workspace.

We want to help people understand complex systems, solve engineering and software problems, automate repetitive work, investigate bugs, document knowledge, and build useful tools. Contributions that make the project more reliable, understandable, secure, accessible, and useful for real technical workflows are especially welcome.

You do not need to be an expert to contribute. Clear bug reports, reproducible test cases, documentation improvements, thoughtful questions, and beginner-friendly explanations are valuable contributions.

Security-related features and examples must support authorized, responsible work. Do not use SwordCLI or this community to target systems without permission.

## Before you start

- Read the [Code of Conduct](CODE_OF_CONDUCT.md).
- Check [existing issues](https://github.com/BayazidHabibSiddikee/Sword-CLI/issues) and pull requests to avoid duplicate work.
- For a substantial feature, open an issue or discussion first so the approach can be agreed before you invest significant time.
- Never include API keys, tokens, passwords, private keys, personal data, or real customer information in commits, issues, logs, or tests.

## Ways to contribute

### Report a bug

When opening an issue, include:

1. A short, descriptive title.
2. SwordCLI version or commit.
3. Operating system and Node.js version.
4. Exact steps to reproduce the problem.
5. Expected behavior and actual behavior.
6. Relevant, redacted logs or error messages.
7. Whether the issue is consistent or intermittent.

Search existing issues first and use the repository's issue template when one is available.

### Suggest an improvement

Describe the problem before prescribing a solution. Explain who benefits (for example, embedded developers, robotics builders, software engineers, or security researchers), the expected workflow, and any trade-offs or compatibility concerns.

### Contribute code or documentation

Good starting points include:

- Bug fixes and regression tests.
- CLI and TUI usability, accessibility, and cross-platform compatibility.
- Provider integrations and reliable model streaming.
- MCP, tool, and agent workflows.
- Local knowledge retrieval, session handling, and data safety.
- Engineering-oriented workflows for coding, electronics, embedded systems, robotics, and automation.
- Defensive security tooling and responsible-use safeguards.
- Installation, troubleshooting, architecture, and beginner-friendly documentation.

## Development setup

SwordCLI requires Node.js 22 or newer and Git.

```bash
git clone https://github.com/BayazidHabibSiddikee/Sword-CLI.git
cd Sword-CLI

# Install root dependencies
npm install

# Install companion server and web client dependencies
npm install --prefix swordcli/server
npm install --prefix swordcli/client

# Build the web client
npm run build --prefix swordcli/client
```

Run the CLI directly during development:

```bash
node cli/flow.js
```

Run the full root test suite:

```bash
npm test
```

Run one test file:

```bash
node --experimental-test-module-mocks --test --test-reporter=spec test/tui-persistence.test.js
```

Some terminal-interaction tests require a real pseudo-terminal and may be skipped in CI or environments without the required `script` utility. Do not remove or weaken a test merely to make the suite pass; investigate and document the underlying cause.

## Pull request workflow

1. Fork the repository.
2. Create a focused branch:

   ```bash
   git checkout -b fix/short-description
   ```

3. Make the smallest coherent change that solves the problem.
4. Add or update tests for behavior changes.
5. Run the relevant tests and builds.
6. Update documentation when user-facing behavior changes.
7. Review your diff for unrelated changes, generated files, debug output, and secrets.
8. Push your branch and open a pull request against `main`.

A pull request should explain:

- What problem it solves.
- Why the chosen approach is appropriate.
- How it was tested, including commands and results.
- Any limitations, compatibility effects, or follow-up work.

Keep pull requests focused. If a change is large, discuss the design before submitting it.

## Code and design guidelines

- Prefer readable, maintainable code over clever shortcuts.
- Preserve existing behavior unless the change explicitly intends to alter it.
- Avoid unrelated refactors in bug-fix pull requests.
- Handle errors explicitly; do not hide failures behind empty success responses.
- Validate paths, inputs, and external data at trust boundaries.
- Keep secrets out of source code, fixtures, logs, and documentation.
- Use asynchronous APIs consistently where appropriate.
- Add comments to explain non-obvious decisions, not to restate the code.
- Keep user-facing messages actionable and understandable to beginners.
- Consider Linux, Windows, and macOS behavior when changing platform-sensitive code.
- For security-sensitive changes, include negative tests and explain the threat model.

Follow the formatting and conventions already used in the area you are changing. Avoid introducing a new formatter or broad style rewrite without discussion.

## Testing expectations

- Add a regression test for every bug fix when practical.
- Test both successful and failure paths.
- Keep tests deterministic and offline where possible.
- Mock external services rather than relying on live APIs.
- Do not weaken assertions, add arbitrary delays, or skip tests just to obtain a green result.
- Run the narrow test first, then the broader relevant suite.
- Report any test that could not be run and why.

## Commit messages

Use clear, focused commit messages. Conventional Commits are encouraged:

```text
feat: add provider health command
fix: keep the prompt active after a completed turn
docs: explain local setup on Linux
test: cover Ctrl+D session shutdown
refactor: isolate session persistence logic
```

## Responsible security research

Only test systems you own or have explicit permission to assess. Respect the agreed scope, rate limits, and rules of engagement. Do not submit live credentials, exploit payloads against third-party systems, private data, or unredacted vulnerability details in public issues.

For a suspected vulnerability in SwordCLI itself, avoid publishing exploit details or secrets in a public issue. Contact the maintainer privately through the [maintainer's GitHub profile](https://github.com/BayazidHabibSiddikee) and provide enough information to reproduce and remediate the issue safely.

## Project layout

The repository is organized around the following areas (paths may evolve as the project develops):

- `cli/` — main command-line agent and terminal experience.
- `swordcli/server/` — companion API server.
- `swordcli/client/` — companion web interface.
- `sword-server/` — lightweight server components.
- `test/` — automated tests.
- `docs/` — architecture and project documentation.
- `scripts/` — installation, maintenance, and development scripts.

## Questions

- Open a [GitHub Discussion](https://github.com/BayazidHabibSiddikee/Sword-CLI/discussions) for questions and design conversations.
- Open an [Issue](https://github.com/BayazidHabibSiddikee/Sword-CLI/issues) for reproducible bugs and actionable feature requests.
- Read the [README](README.md) for the project overview and setup instructions.

Thank you for helping make SwordCLI more useful for the people who build, study, repair, and secure technology.
