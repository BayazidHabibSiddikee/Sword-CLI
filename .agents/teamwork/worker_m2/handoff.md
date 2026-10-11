# Handoff Report — Milestone M2: Degraded-Provider Garbled Text Glitch

## 1. Observation
- In `cli/ui.js:186` and `character-flow/cli/ui.js:122`, `markdownLite` executed `parts.unshift(escaped);` after tokenizing inline backtick code spans.
- Direct node execution prior to the fix reproduced the text inversion:
  ```bash
  node -e "import('./cli/ui.js').then(m => console.log(JSON.stringify(m.markdownLite('Prefix \`code\` then suffix', true))))"
  ```
  Result: `" then suffixPrefix \`code\`"` (trailing text `" then suffix"` was prepended to the start of the output).
- In `cli/providerFallback.js:152`, the degraded-provider fallback message concludes with:
  ``Start the local stack: `./sword.mjs up`  then re-run sword``
  When formatted via `markdownLite(msg, true)`, the trailing text `"  then re-run sword"` was unshifted to index 0, producing verbatim:
  `"  then re-run sword[SwordCLI: No provider available]..."`
- Running baseline `npm test` before modifications passed 330 tests (0 failures).

## 2. Logic Chain
- `markdownLite(text, interactive)` maintains an array `parts` representing sequential segments of formatted text.
- As the string is scanned left-to-right, code spans and intervening text are pushed into `parts` (`parts.push(before); parts.push(styledCode);`).
- The remainder of the string after the final inline code backtick is held in `escaped`.
- Calling `parts.unshift(escaped)` erroneously inserted the trailing slice at the head (index 0) of `parts`, inverting the display order.
- Replacing `parts.unshift(escaped);` with `parts.push(escaped);` in both `cli/ui.js` and `character-flow/cli/ui.js` ensures the trailing slice is appended to the tail of `parts`, preserving exact chronological/sequential text order.
- Automated regression tests added to `test/ui.test.js`, `test/ui-markdown.test.js`, and `character-flow/test/ui.test.js` verify:
  1. `Prefix \`code\` then suffix` maintains sequential order: `indexOf("Prefix") < indexOf("code") < indexOf("then suffix")` and does not start with `" then suffix"`.
  2. Degraded-provider fallback message starts with `[SwordCLI: No provider available]` and ends with `  then re-run sword`.
  3. Multiple inline code spans preserve token ordering from start to finish.

## 3. Caveats
- No caveats. The fix is strictly localized to the trailing text push operation within `markdownLite` and affects only interactive rendering of inline backticks and subsequent text spans.

## 4. Conclusion
- Milestone M2 is complete.
- The degraded-provider garbled text glitch has been permanently resolved in both `cli/ui.js` and `character-flow/cli/ui.js`.
- Automated regression tests were added and confirmed passing.
- Git commit created: `311ae545d02d233d9d2899fa3a74099329a3417b` with message `fix(ui): preserve sequential order of trailing text in markdownLite`.
- Commit successfully pushed to `origin/main` (`a2ad45e..311ae54`).

## 5. Verification Method
- Run the full test suite:
  ```bash
  npm test
  ```
  Expected: 335 tests passing, 0 failures.
- Run targeted UI regression test:
  ```bash
  node --test test/ui-markdown.test.js test/ui.test.js
  ```
  Expected: 18 tests passing, 0 failures.
- Verify sequential order in interactive mode via CLI one-liner:
  ```bash
  node -e "import('./cli/ui.js').then(m => console.log(JSON.stringify(m.markdownLite('Prefix \`code\` then suffix', true))))"
  ```
  Expected output: `"Prefix \`code\` then suffix"`.
- Verify degraded fallback message layout:
  ```bash
  node -e "import('./cli/ui.js').then(m => console.log(m.markdownLite('[SwordCLI: No provider available]\\n\\nStart: \`./sword.mjs up\`  then re-run sword', true)))"
  ```
  Expected output begins with `[SwordCLI: No provider available]` and ends with `  then re-run sword`.
- Invalidation conditions: Any output where trailing text appears prior to the inline code snippet or at index 0 indicates a regression.
