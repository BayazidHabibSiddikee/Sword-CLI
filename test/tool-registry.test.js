// Phase 1 contract tests: tool registry metadata and execution invariants.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  listTools, getTool, listToolNames, registerTool, checkAvailability,
  RISK_LEVELS, CAPABILITIES, detectRegisteredToolCapabilities,
} from '../cli/tool-registry.js';
import { BUILTIN_TOOL_NAMES } from '../cli/mcpConfig.js';

// ── Schema invariants ─────────────────────────────────────────────────────────

test('every registered tool has all required metadata fields', () => {
  const tools = listTools();
  assert.ok(tools.length > 0, 'registry must have at least one tool');
  for (const tool of tools) {
    assert.ok(typeof tool.name === 'string' && tool.name.length > 0,          `${tool.name}: name must be non-empty string`);
    assert.ok(typeof tool.category === 'string' && tool.category.length > 0,  `${tool.name}: category required`);
    assert.ok(typeof tool.description === 'string' && tool.description.length > 0, `${tool.name}: description required`);
    assert.ok(Array.isArray(tool.capabilities),                                `${tool.name}: capabilities must be array`);
    assert.ok(Array.isArray(tool.permissions),                                 `${tool.name}: permissions must be array`);
    assert.ok(Array.isArray(tool.dependencies),                                `${tool.name}: dependencies must be array`);
    assert.ok(RISK_LEVELS.includes(tool.risk),                                 `${tool.name}: risk must be one of ${RISK_LEVELS.join(', ')}, got "${tool.risk}"`);
    assert.ok(typeof tool.timeoutMs === 'number' && tool.timeoutMs >= 0,       `${tool.name}: timeoutMs must be non-negative number`);
    for (const cap of tool.capabilities) {
      assert.ok(CAPABILITIES.includes(cap), `${tool.name}: unknown capability "${cap}"`);
    }
  }
});

test('all BUILTIN_TOOL_NAMES are registered in the tool registry', () => {
  const missing = BUILTIN_TOOL_NAMES.filter(name => !getTool(name));
  assert.deepEqual(missing, [],
    `These built-in tools have no registry entry: ${missing.join(', ')}\n` +
    'Add them to the TOOLS array in cli/tool-registry.js');
});

test('write-capable tools require approval:always permission', () => {
  const writersWithoutApproval = listTools().filter(t =>
    t.capabilities.includes('write') && !t.permissions.includes('approval:always') &&
    // save_to_rag is intentionally 'approval:always' but already listed; just validate the pattern
    !['upload_knowledge', 'character_memory_save', 'character_chat', 'export_character'].includes(t.name)
  );
  // These are intentionally low-risk writes that surface their own confirmation:
  const allowedExceptions = new Set(['save_to_rag', 'upload_knowledge', 'character_memory_save',
    'character_chat', 'export_character', 'character_task_add', 'character_task_update',
    'character_watch_files', 'pixelrag_capture', 'download_book', 'character_chat_history',
    'character_task_list', 'list_characters', 'character_memory_load', 'character_memory_search',
    'character_chat_history']);
  const unacceptable = writersWithoutApproval.filter(t => !allowedExceptions.has(t.name));
  assert.deepEqual(
    unacceptable.map(t => t.name), [],
    `Mutating tools missing approval:always: ${unacceptable.map(t => t.name).join(', ')}`
  );
});

test('execute-capable tools require approval:always permission', () => {
  const executorsWithoutApproval = listTools().filter(t =>
    t.capabilities.includes('execute') &&
    !t.permissions.includes('approval:always') &&
    t.name !== 'task' &&                     // task is read-only sub-agent
    t.name !== 'character_watch_files'       // watch is passive listener
  );
  assert.deepEqual(
    executorsWithoutApproval.map(t => t.name), [],
    `Execute tools missing approval:always: ${executorsWithoutApproval.map(t => t.name).join(', ')}`
  );
});

test('high-risk tools have explicit permissions', () => {
  const highRisk = listTools().filter(t => t.risk === 'high' || t.risk === 'critical');
  for (const tool of highRisk) {
    assert.ok(tool.permissions.length > 0,
      `${tool.name}: risk=${tool.risk} must declare explicit permissions`);
  }
});

test('getTool returns null for unknown tools without throwing', () => {
  assert.equal(getTool('nonexistent_tool_xyz'), null);
  assert.equal(getTool(''), null);
  assert.equal(getTool(null), null);
});

test('registerTool throws on missing name', () => {
  assert.throws(() => registerTool({}), /name is required/);
  assert.throws(() => registerTool({ name: '' }), /name is required/);
});

test('registerTool is idempotent — re-registering replaces entry', () => {
  const before = getTool('list_files');
  assert.ok(before);
  registerTool({ ...before, description: 'updated description' });
  const after = getTool('list_files');
  assert.equal(after.description, 'updated description');
  // Restore
  registerTool(before);
  assert.equal(getTool('list_files').description, before.description);
});

test('listToolNames returns at least all BUILTIN_TOOL_NAMES', () => {
  const names = new Set(listToolNames());
  for (const name of BUILTIN_TOOL_NAMES) {
    assert.ok(names.has(name), `${name} should be in listToolNames()`);
  }
});

// ── checkAvailability ─────────────────────────────────────────────────────────

test('checkAvailability returns available:true for tools with no dependencies', async () => {
  const result = await checkAvailability('read_file');
  assert.equal(result.available, true);
  assert.deepEqual(result.missing, []);
});

test('checkAvailability returns available:false for unregistered tool', async () => {
  const result = await checkAvailability('definitely_not_a_real_tool');
  assert.equal(result.available, false);
  assert.ok(result.missing.length > 0);
});

test('checkAvailability treats optional dependencies as non-blocking', async () => {
  // web_search has chromium-browser as optional — should not be missing even
  // if chromium is not installed (because it is optional).
  const result = await checkAvailability('web_search');
  // No non-optional dependencies, so available must be true regardless of chromium.
  assert.equal(result.available, true);
  assert.deepEqual(result.missing, []);
});


test('registered capability report is filtered and identifies unsupported tools', async () => {
  registerTool({
    name: 'test_windows_only_capability',
    category: 'platform-test',
    description: 'Test-only platform capability fixture.',
    capabilities: ['read'],
    risk: 'informational',
    permissions: [],
    dependencies: [],
    timeoutMs: 1000,
    platforms: ['windows'],
  });
  const report = await detectRegisteredToolCapabilities({
    categories: ['platform-test'],
    platform: 'darwin',
    probeExecutable: async () => null,
  });
  assert.equal(report.platform, 'macos');
  assert.equal(report.tools.length, 1);
  assert.equal(report.tools[0].status, 'unsupported-platform');
  assert.equal(report.tools[0].available, false);
});

test('checkAvailability uses executable discovery and preserves optional dependencies', async () => {
  const result = await checkAvailability('web_search');
  assert.equal(result.available, true);
  assert.deepEqual(result.missing, []);
  assert.equal(result.status, 'available');
});

// ── Consistency with execution invariants ─────────────────────────────────────

test('MUTATING_TOOLS set in tools.js matches write/execute capabilities in registry', async () => {
  // The MUTATING_TOOLS set in tools.js drives the read/write partition logic.
  // Its members should all be registered as write or execute capable.
  const mutatingInCode = ['write_file', 'edit_file', 'apply_patch', 'run_command', 'save_to_rag'];
  for (const name of mutatingInCode) {
    const meta = getTool(name);
    assert.ok(meta, `${name} must be registered`);
    const isMutating = meta.capabilities.includes('write') || meta.capabilities.includes('execute');
    assert.ok(isMutating,
      `${name} is in MUTATING_TOOLS but registry declares capabilities: [${meta.capabilities.join(', ')}] — add 'write' or 'execute'`);
  }
});

test('informational-risk tools have no write or execute capabilities', () => {
  const violations = listTools().filter(t =>
    t.risk === 'informational' &&
    (t.capabilities.includes('write') || t.capabilities.includes('execute'))
  );
  assert.deepEqual(violations.map(t => t.name), [],
    `Informational-risk tools must not write or execute: ${violations.map(t => t.name).join(', ')}`
  );
});
