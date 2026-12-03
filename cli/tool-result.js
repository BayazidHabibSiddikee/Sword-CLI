/**
 * cli/tool-result.js — Phase 1 structured tool outcome contract.
 *
 * Every tool execution produces a plain object. This module defines the
 * canonical shape and a factory that normalises whatever a tool currently
 * returns into that shape, so callers have a stable contract to program
 * against regardless of which tool ran.
 *
 * CANONICAL SHAPE
 * ───────────────
 * {
 *   ok:          boolean          — true if no error field is present
 *   tool:        string           — tool name
 *   durationMs:  number           — wall-clock time for the call
 *   payload:     object|null      — the success data (tool-specific)
 *   error:       string|null      — human-readable error message, or null
 *   truncated:   boolean          — true if any output was cut
 *   sandbox:     string|null      — 'bwrap'|'firejail'|'sandbox-exec'|'none'|null
 *   evidence:    object|null      — raw output path/hash/timestamps (optional)
 * }
 *
 * USAGE
 * ─────
 * import { toolResult, isToolError } from './tool-result.js';
 *
 * const result = toolResult('read_file', rawResult, durationMs);
 * if (isToolError(result)) { ... result.error ... }
 * else { ... result.payload ... }
 *
 * The factory never throws — it always returns a valid result object.
 * Callers should not inspect `rawResult` directly after using this factory.
 */

/**
 * Normalise any tool output into the canonical shape.
 *
 * @param {string}  tool        — tool name
 * @param {unknown} raw         — whatever the tool returned
 * @param {number}  [durationMs=0]
 * @returns {ToolResult}
 */
export function toolResult(tool, raw, durationMs = 0) {
  const ms = typeof durationMs === 'number' && Number.isFinite(durationMs)
    ? Math.max(0, Math.round(durationMs)) : 0;

  if (raw === null || raw === undefined) {
    return { ok: false, tool, durationMs: ms, payload: null,
      error: 'Tool returned no output', truncated: false, sandbox: null, evidence: null };
  }

  // Already a ToolResult — pass through (idempotent)
  if (typeof raw === 'object' && '_toolResult' in raw) return raw;

  const isObj = typeof raw === 'object';
  const errorMsg = isObj && typeof raw.error === 'string' ? raw.error : null;
  const ok = errorMsg === null;

  // Pull out known metadata fields; everything else goes into payload.
  const { error: _e, sandbox, truncated, evidence, ...rest } = isObj ? raw : {};

  const payload = ok ? (Object.keys(rest).length ? rest : null) : null;

  return Object.freeze({
    _toolResult: true,         // marker so callers can detect already-normalised results
    ok,
    tool,
    durationMs: ms,
    payload,
    error:     errorMsg,
    truncated: Boolean(isObj && raw.truncated),
    sandbox:   (isObj && typeof raw.sandbox === 'string') ? raw.sandbox : null,
    evidence:  (isObj && typeof raw.evidence === 'object' && raw.evidence !== null)
               ? raw.evidence : null,
  });
}

/**
 * True if the result represents a tool failure.
 * @param {ToolResult} result
 */
export function isToolError(result) {
  return !result?.ok;
}

/**
 * Extract a one-line summary suitable for the UI activity timeline.
 * @param {ToolResult} result
 */
export function summariseResult(result) {
  if (!result) return '';
  if (result.error) return result.error.slice(0, 120);
  const p = result.payload;
  if (!p) return 'ok';
  if (typeof p.path === 'string')     return p.path;
  if (typeof p.url  === 'string')     return p.url;
  if (typeof p.exitCode === 'number') return `exit=${p.exitCode}`;
  if (typeof p.query === 'string')    return `"${p.query}"`;
  if (typeof p.bytes === 'number')    return `${p.bytes} bytes`;
  if (Array.isArray(p.results))       return `${p.results.length} results`;
  return 'ok';
}
