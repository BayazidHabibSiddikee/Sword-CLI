// cli/ux.js — OpenClaude-inspired terminal rendering for SwordCLI.
//
// OpenClaude (twigpine/openclaude) uses Ink (React in the terminal) with a
// ThemeProvider/ThemedBox/ThemedText design system. SwordCLI is plain Node.js
// with chalk + readline, so this module adapts the same *concepts*—themed
// boxes, themed text, tool-call streaming, status indicators—without adding a
// React/Ink dependency.
//
// Patterns ported from OpenClaude:
//   - src/ink.ts        -> ThemedBox, ThemedText, color helpers
//   - src/tools.ts      -> Tool call rendering with timing + summaries
//   - src/commands.ts   -> Command descriptions with source annotations

import chalk from 'chalk';

// ── Color palette (OpenClaude-style, adapted to chalk) ────────────────────────

export const color = {
  primary: chalk.hex('#60A5FA').bold,
  success: chalk.green,
  warning: chalk.yellow,
  error: chalk.red,
  muted: chalk.gray,
  accent: chalk.hex('#60A5FA'),
  toolCall: chalk.hex('#3B82F6').bold,
  toolResult: chalk.green,
  toolError: chalk.red.bold,
  toolTiming: chalk.dim,
  border: chalk.hex('#263B5B'),
  heading: chalk.bold.white,
  label: chalk.dim,
  value: chalk.white,
};

// ── Box drawing ───────────────────────────────────────────────────────────────

const BOX = {
  topLeft: '┌', topRight: '┐', bottomLeft: '└', bottomRight: '┘',
  horizontal: '─', vertical: '│',
};

/**
 * Render a themed box with a title and body lines — OpenClaude's ThemedBox
 * concept, rendered with chalk + box-drawing characters.
 */
export function themedBox({ title, body, borderColor = 'border', titleColor = 'heading', width = null }) {
  const c = color[borderColor] || chalk.dim;
  const tc = color[titleColor] || chalk.bold.white;
  const lines = Array.isArray(body) ? body : String(body).split('\n');
  const contentWidth = width ?? Math.max(...lines.map(l => stripAnsi(l).length), title ? stripAnsi(title).length : 0) + 2;
  const pad = (s) => s + ' '.repeat(Math.max(0, contentWidth - stripAnsi(s).length));
  const top = c(`${BOX.topLeft}${BOX.horizontal.repeat(contentWidth + 2)}${BOX.topRight}`);
  const bottom = c(`${BOX.bottomLeft}${BOX.horizontal.repeat(contentWidth + 2)}${BOX.bottomRight}`);
  const titleLine = title ? c(BOX.vertical) + ' ' + tc(pad(title)) + ' ' + c(BOX.vertical) : '';
  const bodyLines = lines.map(line => c(BOX.vertical) + ' ' + pad(line) + ' ' + c(BOX.vertical));
  return [top, titleLine, ...bodyLines, bottom].join('\n');
}

/**
 * Themed text — OpenClaude's ThemedText concept. Applies a named color role.
 */
export function themedText(text, role = 'value') {
  const c = color[role] || chalk.white;
  return c(String(text));
}

/**
 * Strip ANSI escape codes for length calculations.
 */
export function stripAnsi(text) {
  return String(text).replace(/\u001b\[[0-9;]*m/g, '');
}

// ── Tool call rendering (OpenClaude tools.ts pattern) ─────────────────────────

const TOOL_SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠶', '⠦', '⠧', '⠇', '⠏'];
let _spinnerIndex = 0;

/**
 * Render a tool call about to execute (pending approval / starting).
 * OpenClaude shows the tool name, args preview, and a spinner while running.
 */
export function toolCallStart({ name, args, ms = null }) {
  const parts = [
    color.toolCall('▶'),
    color.label('tool:'),
    color.value(chalk.bold(name)),
  ];
  if (args && typeof args === 'object') {
    const preview = Object.entries(args)
      .map(([k, v]) => `${k}=${JSON.stringify(v).slice(0, 60)}`)
      .join(', ');
    parts.push(color.muted(`(${preview})`));
  }
  if (ms != null) parts.push(color.toolTiming(`[${Math.round(ms)}ms]`));
  return parts.join(' ');
}

/**
 * Render a completed tool call result — OpenClaude's tool result display.
 */
export function toolCallResult({ name, ok, ms, summary, error }) {
  const mark = ok === false ? color.toolError('✗') : color.toolResult('✓');
  const parts = [mark, color.label('tool:'), color.value(chalk.bold(name))];
  if (typeof ms === 'number' && Number.isFinite(ms)) parts.push(color.toolTiming(`${Math.round(ms)}ms`));
  if (ok === false) parts.push(color.toolError('failed'));
  if (summary) {
    const flat = String(summary).replace(/\s+/g, ' ').trim();
    parts.push(color.toolResult(flat.length > 80 ? flat.slice(0, 77) + '...' : flat));
  }
  if (error) parts.push(color.toolError(`error: ${String(error).slice(0, 200)}`));
  return parts.join(' ');
}

/**
 * Next spinner frame for in-progress tool rendering.
 */
export function spinner() {
  _spinnerIndex = (_spinnerIndex + 1) % TOOL_SPINNER_FRAMES.length;
  return color.accent(TOOL_SPINNER_FRAMES[_spinnerIndex]);
}

// ── Status line / chrome (OpenClaude status bar concept) ──────────────────────

export function statusBlock({ mode, model, cwd, session, revision, historyCount, approvals, persona }) {
  const lines = [];
  lines.push('');
  lines.push(`  ${color.label('mode:')}      ${color.value(mode)}`);
  lines.push(`  ${color.label('model:')}     ${color.value(model)}`);
  if (persona) lines.push(`  ${color.label('persona:')}   ${color.value(persona)}`);
  lines.push(`  ${color.label('cwd:')}       ${color.value(cwd)}`);
  if (session) {
    lines.push(`  ${color.label('session:')}   ${color.value(session)}` + (revision != null ? color.muted(` (rev ${revision})`) : ''));
  } else {
    lines.push(`  ${color.label('session:')}   ${color.muted('(local | ephemeral)')}`);
  }
  lines.push(`  ${color.label('history:')}   ${color.value(historyCount)} message(s)`);
  lines.push(`  ${color.label('approvals:')} ${color.value(approvals)}`);
  lines.push('');
  return lines.join('\n');
}

// ── Help / command menu (OpenClaude command list concept) ─────────────────────

export function commandList(commands) {
  if (!commands.length) return '';
  const lines = [];
  lines.push('');
  lines.push(color.heading('  Available commands:'));
  for (const cmd of commands) {
    const desc = cmd.description ?? '(no description)';
    const auth = cmd.authorizedUseOnly ? ` ${color.warning('(authorized-use only)')}` : '';
    lines.push(`    ${color.toolCall(`/${cmd.name}`)} ${color.muted(desc)}${auth}`);
  }
  lines.push('');
  return lines.join('\n');
}