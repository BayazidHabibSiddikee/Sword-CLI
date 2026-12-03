# Definition of Done and Verification

## 1. Before changing code

- [ ] Read the relevant roadmap, architecture, workstream, and security docs.
- [ ] Identify the source of truth and all callers of the behaviour being changed.
- [ ] State the intended behaviour and edge cases.
- [ ] Add a regression test or explain why a test is not feasible.
- [ ] Check whether a change affects CLI flags, config, sessions, database formats, API contracts, or permissions.

## 2. For every code change

- [ ] Input validation is strict and errors are actionable.
- [ ] Timeouts and cancellation are handled.
- [ ] Output is bounded and truncation is visible.
- [ ] Secrets are redacted.
- [ ] File/network/device side effects are permission-gated.
- [ ] Existing public behaviour is preserved or documented as a breaking change.
- [ ] Tests cover success, failure, malformed input, and cancellation where applicable.
- [ ] Documentation is updated in the same change.

## 3. Verification matrix

Run the relevant commands from the repository root. If dependencies are not installed, report that clearly; do not infer success.

| Surface | Command |
|---|---|
| Root CLI tests | `npm test` |
| Root coverage | `npm run test:coverage` |
| Companion workspace tests | `npm test --prefix swordcli` |
| Companion workspace build | `npm run build --prefix swordcli` |
| Companion client lint | `npm run lint --prefix swordcli/client` |
| Full local stack | `./sword.mjs up`, then verify status and clean shutdown |
| Package dry-run | `npm pack --dry-run` |

Use the exact commands supported by the current package scripts. If a script is missing or fails because of environment prerequisites, record that as a blocker and propose the correct command.

## 4. Security-sensitive changes

- [ ] Threat model and trust boundary documented.
- [ ] Authorization/scope enforcement occurs in code before execution.
- [ ] Approval is bound to exact arguments and target.
- [ ] No prompt, persona, or model output can grant permission.
- [ ] Tests cover bypass attempts and out-of-scope targets.
- [ ] Raw evidence is retained and secrets are redacted.
- [ ] Network/hardware effects are explicitly described.

## 5. UI changes

- [ ] Loading, empty, success, error, cancelled, and partial states considered.
- [ ] Keyboard-only path works.
- [ ] Focus and accessible labels are present.
- [ ] Responsive layout verified.
- [ ] Reduced-motion preference respected.
- [ ] No hidden permission or target state.
- [ ] API errors preserve user drafts where possible.

## 6. Documentation and release

- [ ] Root README commands match package scripts and actual launcher behaviour.
- [ ] Node.js and OS requirements are accurate.
- [ ] New tools list dependencies, versions, permissions, and limitations.
- [ ] Roadmap status updated only after source/test verification.
- [ ] No secrets, generated DBs, local absolute paths, or accidental binaries committed.
- [ ] Changelog/release notes explain user-visible changes.
- [ ] Breaking changes include migration guidance.

## 7. Agent handoff format

Every agent reports:
- Summary of implementation.
- Files changed.
- Tests run (exact command and pass/fail).
- Any tests not run and why.
- Security/privacy implications.
- Known limitations.
- Follow-up tasks and dependencies.
