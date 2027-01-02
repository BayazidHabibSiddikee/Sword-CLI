/**
 * cli/tool-registry.js — Phase 1 tool metadata registry.
 *
 * Every built-in, skill, and MCP tool publishes metadata here so the agent,
 * the approval layer, and the UI can reason about what a tool does BEFORE it
 * runs — without touching the tool implementation itself.
 *
 * Fields (all required unless marked optional):
 *   name        — stable identifier matching the tool definition in tools.js
 *   category    — 'system' | 'development' | 'security' | 'embedded' | 'electronics'
 *                 | 'robotics' | 'knowledge' | 'communication'
 *   description — one line, human-readable
 *   capabilities — array of capability tags (see CAPABILITIES below)
 *   risk        — 'informational' | 'low' | 'moderate' | 'high' | 'critical'
 *   permissions — array of approval/scope requirements
 *   dependencies — array of { executable, optional?, version? }
 *   availability — 'always' | 'detected' | 'configured'
 *   timeoutMs   — expected upper bound on execution time
 *
 * CAPABILITIES taxonomy:
 *   read          — reads from the filesystem
 *   write         — writes to the filesystem (requires approval)
 *   execute       — runs a subprocess (requires approval)
 *   network       — makes outbound network connections
 *   device        — accesses physical hardware (serial, USB, JTAG)
 *   flash         — writes firmware to a device (requires approval + device selection)
 *   actuation     — commands a motor/relay/servo (requires approval)
 *
 * PERMISSIONS:
 *   approval:always     — user must approve each call
 *   approval:session    — user may grant once per session
 *   scope:project       — path confined to project directory
 *   scope:authorized    — target must be in a configured authorization scope
 *   scope:owned-device  — device must be one the user registered as theirs
 */

export const CAPABILITIES = /** @type {const} */ ([
  'read', 'write', 'execute', 'network', 'device', 'flash', 'actuation',
]);

export const RISK_LEVELS = /** @type {const} */ ([
  'informational', 'low', 'moderate', 'high', 'critical',
]);

/** @type {Map<string, ToolMeta>} */
const registry = new Map();

/**
 * Register one tool. Idempotent — re-registering replaces the previous entry.
 * @param {ToolMeta} meta
 */
export function registerTool(meta) {
  if (typeof meta?.name !== 'string' || !meta.name) throw new Error('registerTool: name is required');
  registry.set(meta.name, Object.freeze({ ...meta }));
}

/** Look up a tool's metadata. Returns null for unknown tools (e.g. MCP). */
export function getTool(name) {
  return registry.get(name) ?? null;
}

/** All registered tool names. */
export function listToolNames() {
  return [...registry.keys()];
}

/** All entries, sorted by category then name. */
export function listTools() {
  return [...registry.values()].sort((a, b) =>
    a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

/**
 * Check whether the tool's declared executables are actually available on PATH.
 * Returns { available: boolean, missing: string[] }.
 */
export async function checkAvailability(name) {
  const meta = getTool(name);
  if (!meta) return { available: false, missing: [`${name} (not registered)`] };
  if (!meta.dependencies?.length) return { available: true, missing: [] };

  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const exec = promisify(execFile);

  const missing = [];
  for (const dep of meta.dependencies) {
    if (dep.optional) continue;
    try {
      await exec(dep.executable, ['--version'], { timeout: 2000 });
    } catch (e) {
      // ENOENT = not installed; non-zero exit usually means it IS installed (--version may exit 1)
      if (e.code === 'ENOENT') missing.push(dep.executable);
    }
  }
  return { available: missing.length === 0, missing };
}

// ── Built-in tool registrations ───────────────────────────────────────────────

const TOOLS = [
  // ── System / filesystem ────────────────────────────────────────────────────
  { name: 'list_files',       category: 'system',       risk: 'informational', capabilities: ['read'],           permissions: [],                   timeoutMs: 5000,   description: 'List project files; skips hidden/build directories.',              dependencies: [] },
  { name: 'read_file',        category: 'system',       risk: 'informational', capabilities: ['read'],           permissions: ['scope:project'],    timeoutMs: 5000,   description: 'Read a text file; bounded to 64 KB.',                               dependencies: [] },
  { name: 'search_files',     category: 'system',       risk: 'informational', capabilities: ['read'],           permissions: ['scope:project'],    timeoutMs: 15000,  description: 'Search project files by literal or regex; uses ripgrep when available.', dependencies: [{ executable: 'rg', optional: true }] },
  { name: 'write_file',       category: 'system',       risk: 'moderate',      capabilities: ['write'],          permissions: ['approval:always', 'scope:project'], timeoutMs: 10000, description: 'Create or overwrite a file (requires approval).',      dependencies: [] },
  { name: 'edit_file',        category: 'system',       risk: 'moderate',      capabilities: ['write'],          permissions: ['approval:always', 'scope:project'], timeoutMs: 10000, description: 'Replace one exact occurrence in a previously read file (requires approval).', dependencies: [] },
  { name: 'apply_patch',      category: 'system',       risk: 'moderate',      capabilities: ['write'],          permissions: ['approval:always', 'scope:project'], timeoutMs: 15000, description: 'Apply a unified diff atomically across multiple files (requires approval).', dependencies: [] },
  { name: 'run_command',      category: 'system',       risk: 'high',          capabilities: ['execute'],        permissions: ['approval:always'],  timeoutMs: 120000, description: 'Run an executable with arguments — no shell parsing; sandboxed when bwrap/firejail is available.', dependencies: [] },
  { name: 'save_to_rag',      category: 'knowledge',    risk: 'low',           capabilities: ['write'],          permissions: ['approval:always'],  timeoutMs: 10000,  description: 'Persist a note to the project knowledge base.',                     dependencies: [] },
  { name: 'read_pdf',         category: 'system',       risk: 'informational', capabilities: ['read'],           permissions: ['scope:project'],    timeoutMs: 30000,  description: 'Extract bounded text from a PDF.',                                  dependencies: [] },
  // ── Web / network ──────────────────────────────────────────────────────────
  { name: 'fetch_web',        category: 'knowledge',    risk: 'low',           capabilities: ['network', 'read'], permissions: [],                  timeoutMs: 20000,  description: 'Fetch a public web page and return Markdown. Fast; no JavaScript.',  dependencies: [] },
  { name: 'fetch_web_rendered',category: 'knowledge',   risk: 'low',           capabilities: ['network', 'read'], permissions: [],                  timeoutMs: 60000,  description: 'Render a JS-heavy page via stealth browser and return Markdown.',    dependencies: [] },
  { name: 'web_search',       category: 'knowledge',    risk: 'low',           capabilities: ['network', 'read'], permissions: [],                  timeoutMs: 20000,  description: 'Search the web via PixelRAG → Chromium → DuckDuckGo fallback chain.', dependencies: [{ executable: 'chromium-browser', optional: true }] },
  { name: 'pixelrag_capture', category: 'knowledge',    risk: 'low',           capabilities: ['network', 'write'], permissions: [],                 timeoutMs: 60000,  description: 'Capture a URL as tiled screenshots via PixelRAG.',                  dependencies: [{ executable: 'uv', optional: false }] },
  // ── Knowledge ──────────────────────────────────────────────────────────────
  { name: 'load_skill',       category: 'knowledge',    risk: 'informational', capabilities: ['read'],           permissions: [],                   timeoutMs: 5000,   description: 'Load an external skill SKILL.md by name and return its content.',   dependencies: [] },
  { name: 'read_engineering_skill_resource', category: 'knowledge', risk: 'informational', capabilities: ['read'], permissions: [], timeoutMs: 5000, description: 'Read an engineering skill script or reference.', dependencies: [] },
  { name: 'search_kali_tools', category: 'security', risk: 'informational', capabilities: ['read'], permissions: [], timeoutMs: 5000, description: 'Search the bundled Kali package and executable index.', dependencies: [] },
  { name: 'download_book',    category: 'knowledge',    risk: 'low',           capabilities: ['network', 'write'], permissions: [],                 timeoutMs: 60000,  description: 'Search and download books from Project Gutenberg / Open Library.',  dependencies: [] },
  { name: 'task',             category: 'development',  risk: 'informational', capabilities: ['read'],           permissions: [],                   timeoutMs: 300000, description: 'Run a focused read-only sub-agent task with a step budget.',        dependencies: [] },
  // ── Communication ──────────────────────────────────────────────────────────
  { name: 'send_email',       category: 'communication', risk: 'moderate',     capabilities: ['network'],        permissions: ['approval:always'],  timeoutMs: 30000,  description: 'Send email via SMTP (requires SMTP_* env vars).',                  dependencies: [] },
  { name: 'read_email',       category: 'communication', risk: 'low',          capabilities: ['network', 'read'], permissions: [],                  timeoutMs: 30000,  description: 'Read emails via IMAP (requires IMAP_* env vars).',                 dependencies: [] },
  { name: 'telegram_send',    category: 'communication', risk: 'moderate',     capabilities: ['network'],        permissions: ['approval:always'],  timeoutMs: 15000,  description: 'Send a Telegram message (requires TELEGRAM_BOT_TOKEN).',           dependencies: [] },
  { name: 'telegram_get_updates', category: 'communication', risk: 'low',      capabilities: ['network', 'read'], permissions: [],                  timeoutMs: 15000,  description: 'Poll Telegram Bot API for updates.',                                dependencies: [] },
  // ── Character / persona ────────────────────────────────────────────────────
  { name: 'create_character',         category: 'system', risk: 'low',         capabilities: ['write'],          permissions: ['approval:always'],  timeoutMs: 10000,  description: 'Create a custom character card (SillyTavern/Character.io compatible).', dependencies: [] },
  { name: 'upload_knowledge',         category: 'knowledge', risk: 'low',      capabilities: ['write', 'read'],  permissions: [],                   timeoutMs: 60000,  description: 'Upload PDF/text to the RAG knowledge base.',                       dependencies: [] },
  { name: 'list_characters',          category: 'system', risk: 'informational', capabilities: ['read'],         permissions: [],                   timeoutMs: 5000,   description: 'List custom character cards.',                                      dependencies: [] },
  { name: 'delete_character',         category: 'system', risk: 'moderate',    capabilities: ['write'],          permissions: ['approval:always'],  timeoutMs: 5000,   description: 'Delete a character card.',                                          dependencies: [] },
  { name: 'export_character',         category: 'system', risk: 'low',         capabilities: ['read', 'write'],  permissions: [],                   timeoutMs: 10000,  description: 'Export a character card as JSON or PNG.',                           dependencies: [] },
  { name: 'character_memory_save',    category: 'system', risk: 'low',         capabilities: ['write'],          permissions: [],                   timeoutMs: 10000,  description: 'Save cross-session memories for a character.',                      dependencies: [] },
  { name: 'character_memory_load',    category: 'system', risk: 'informational', capabilities: ['read'],         permissions: [],                   timeoutMs: 5000,   description: 'Load memories for a character.',                                    dependencies: [] },
  { name: 'character_memory_search',  category: 'system', risk: 'informational', capabilities: ['read'],         permissions: [],                   timeoutMs: 10000,  description: 'Semantic search over character memories.',                          dependencies: [] },
  { name: 'character_watch_files',    category: 'system', risk: 'low',         capabilities: ['read', 'execute'], permissions: [],                  timeoutMs: 0,      description: 'Watch files for changes and trigger character reactions.',          dependencies: [] },
  { name: 'character_chat',           category: 'system', risk: 'low',         capabilities: ['read', 'write'],  permissions: [],                   timeoutMs: 10000,  description: 'Send a message to another character.',                              dependencies: [] },
  { name: 'character_chat_history',   category: 'system', risk: 'informational', capabilities: ['read'],         permissions: [],                   timeoutMs: 5000,   description: 'Get chat history between two characters.',                          dependencies: [] },
  { name: 'character_task_add',       category: 'system', risk: 'low',         capabilities: ['write'],          permissions: [],                   timeoutMs: 5000,   description: "Add a task to a character's priority queue.",                      dependencies: [] },
  { name: 'character_task_list',      category: 'system', risk: 'informational', capabilities: ['read'],         permissions: [],                   timeoutMs: 5000,   description: "List a character's tasks.",                                        dependencies: [] },
  { name: 'character_task_update',    category: 'system', risk: 'low',         capabilities: ['write'],          permissions: [],                   timeoutMs: 5000,   description: 'Update a character task.',                                          dependencies: [] },
  { name: 'character_task_remove',    category: 'system', risk: 'moderate',    capabilities: ['write'],          permissions: ['approval:always'],  timeoutMs: 5000,   description: 'Remove a task from a character queue.',                             dependencies: [] },
  { name: 'character_task_process',   category: 'system', risk: 'moderate',    capabilities: ['execute'],        permissions: ['approval:always'],  timeoutMs: 300000, description: "Process a character's task queue.",                                 dependencies: [] },
];

for (const tool of TOOLS) {
  registerTool(tool);
}

/**
 * Run a quick availability check for tools in the given categories.
 * Returns a summary suitable for `sword doctor`.
 * @param {string[]} categories
 */
export async function checkCategoryAvailability(categories) {
  const filter = new Set(categories);
  const tools = listTools().filter(t => filter.has(t.category));
  const results = [];
  for (const tool of tools) {
    if (!tool.dependencies?.length) continue;
    const { available, missing } = await checkAvailability(tool.name);
    if (!available) {
      results.push({ name: tool.name, category: tool.category, missing });
    }
  }
  return results;
}
