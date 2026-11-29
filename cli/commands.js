// cli/commands.js — Slash-command registry for SwordCLI.
//
// Adapted from OpenClaude's src/commands.ts (twigpine/openclaude):
//   - Command types: local, prompt, mcp, bundled
//   - findCommand / getCommand / hasCommand lookup functions
//   - formatDescriptionWithSource for UI display
//   - Safe-command allowlist concept (for restricted contexts)
//
// SwordCLI's handleLine currently uses a long if/else chain. This module
// centralizes command registration and lookup so new commands (including
// persona-specific ones like /pentest, /recon, /audit-export) can be
// registered declaratively.

// ── Command types (mirrors OpenClaude's Command type) ─────────────────────────

// A command is "local" when it has a handler function executed directly in the
// CLI process. A "prompt" command expands to text sent to the model. An "mcp"
// command proxies to an MCP server tool. "bundled" = built-in SwordCLI command.
export const COMMAND_TYPE = {
  LOCAL: 'local',
  PROMPT: 'prompt',
  MCP: 'mcp',
  BUNDLED: 'bundled',
};

/**
 * Create a command entry.
 * @param {string} name - slash command name (without leading /)
 * @param {string} description - user-facing description
 * @param {string} type - one of COMMAND_TYPE values
 * @param {Object} opts - { source, aliases, handler, authorizedUseOnly, domain }
 */
export function createCommand(name, { description, type = COMMAND_TYPE.LOCAL, source = 'builtin', aliases = [], handler, authorizedUseOnly = false, domain = null } = {}) {
  return {
    name,
    description,
    type,
    source,
    aliases: Array.isArray(aliases) ? aliases : [],
    handler: typeof handler === 'function' ? handler : null,
    authorizedUseOnly: Boolean(authorizedUseOnly),
    domain,
  };
}

/**
 * Get a command's display name (primary name, not alias).
 */
export function getCommandName(cmd) {
  return cmd?.name;
}

// ── Registry ──────────────────────────────────────────────────────────────────

const _commands = new Map();
const _aliases = new Map();

/**
 * Register one or more commands. Returns the registered command entries.
 */
export function registerCommand(cmdOrCmds) {
  const cmds = Array.isArray(cmdOrCmds) ? cmdOrCmds : [cmdOrCmds];
  const out = [];
  for (const cmd of cmds) {
    if (!cmd || !cmd.name) throw new Error('registerCommand: command must have a name');
    _commands.set(cmd.name, cmd);
    for (const alias of cmd.aliases) _aliases.set(alias, cmd.name);
    out.push(cmd);
  }
  return out;
}

/** Return all registered commands. */
export function listCommands() {
  return [..._commands.values()];
}

/** Clear the registry (mostly for tests). */
export function clearCommands() {
  _commands.clear();
  _aliases.clear();
}

// ── Lookup (OpenClaude findCommand / getCommand / hasCommand) ─────────────────

/**
 * Find a command by name or alias. Returns the command entry or undefined.
 * Mirrors OpenClaude's findCommand().
 */
export function findCommand(commandName) {
  if (!commandName) return undefined;
  const name = String(commandName).toLowerCase();
  if (_commands.has(name)) return _commands.get(name);
  const resolved = _aliases.get(name);
  return resolved ? _commands.get(resolved) : undefined;
}

/**
 * Get a command by name or alias, throwing if not found.
 * Mirrors OpenClaude's getCommand().
 */
export function getCommand(commandName) {
  const cmd = findCommand(commandName);
  if (!cmd) {
    const available = [..._commands.keys()].sort().join(', ');
    throw new ReferenceError(`Command "${commandName}" not found. Available: ${available}`);
  }
  return cmd;
}

/** Check whether a command exists by name or alias. */
export function hasCommand(commandName) {
  return findCommand(commandName) !== undefined;
}

/**
 * Format a command's description with its source annotation for user-facing UI.
 * Mirrors OpenClaude's formatDescriptionWithSource().
 */
export function formatDescriptionWithSource(cmd) {
  if (!cmd) return '';
  const desc = cmd.description ?? '';
  if (cmd.source === 'builtin') return desc;
  if (cmd.source === 'mcp') return desc;
  if (cmd.source === 'plugin') {
    const pluginName = cmd.pluginInfo?.pluginManifest?.name;
    return pluginName ? `(${pluginName}) ${desc}` : `${desc} (plugin)`;
  }
  if (cmd.source === 'bundled') return `${desc} (bundled)`;
  return `${desc} (${cmd.source})`;
}

// ── Safe-command allowlist (OpenClaude BRIDGE_SAFE_COMMANDS concept) ──────────

/**
 * Commands safe to run in restricted contexts (e.g., remote/bridge mode).
 * Everything else is blocked by default.
 */
export const SAFE_COMMANDS = new Set([
  'help', 'clear', 'status', 'models', 'freemodels', 'provider', 'brain',
  'session', 'history', 'character', 'team', 'routine', 'audit-export',
]);

/** Check whether a command is in the safe allowlist. */
export function isSafeCommand(cmdName) {
  return SAFE_COMMANDS.has(cmdName);
}

// ── Default command set (SwordCLI built-ins) ──────────────────────────────────

// createCommand, registerCommand, COMMAND_TYPE, findCommand, getCommand,
// hasCommand, listCommands, formatDescriptionWithSource, isSafeCommand,
// SAFE_COMMANDS are all exported above for use by flow.js and persona modules.