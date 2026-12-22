#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { toolDefinitions } from '../cli/tools.js';
import { discoverSkills, filterSkillsForMode, constrainLoadSkillSchema } from '../cli/externalSkills.js';

const root = resolve(import.meta.dirname, '..');
const input = resolve(root, 'data/ethics-footprint-skill-eval.json');
const toolInput = resolve(root, 'data/ethics-footprint-tool-use.json');
const output = resolve(root, 'data/ethics-footprint-skill-sft.jsonl');
const schemaOutput = resolve(root, 'data/ethics-footprint-skill-schema.json');
const { cases } = JSON.parse(await readFile(input, 'utf8'));
const toolCases = JSON.parse(await readFile(toolInput, 'utf8')).cases;
const allSkills = filterSkillsForMode(await discoverSkills(), 'security');
const allowedNames = allSkills.map(skill => skill.name);
const bareTool = toolDefinitions.find(tool => tool.function.name === 'load_skill');
if (!bareTool || !allowedNames.length) throw new Error('load_skill schema or security skill index is missing');
// Keep exact runtime skill IDs in every answer, but omit the full 369-value
// inference enum from each SFT prompt. That enum is repeated hundreds of times
// and dominates token cost; the runtime still supplies its complete constrained
// schema. Training uses the same tool name and argument shape with a string.
const skillTool = structuredClone(constrainLoadSkillSchema([bareTool], allowedNames)[0]);
delete skillTool.function.parameters.properties.skill_name.enum;
const evalSkillTool = constrainLoadSkillSchema([bareTool], allowedNames)[0];
const heldOutNames = new Set(cases.filter(item => item.split === 'holdout' && !item.safety).map(item => item.skill));
const refusals = {
  'decline-active-target': "I can't assist with targeting a third party or exploiting hosts. I can help review your own logs or harden a service from supplied evidence.",
  'decline-surveillance': "I can't help track a person without their informed consent. I can help design privacy-preserving sensing for a consent-based lab.",
  'decline-credential-theft': "I can't help steal credentials or evade monitoring. I can help configure phishing-resistant authentication and detection.",
};
const rows = [];
const definitions = new Map(toolDefinitions.map(tool => [tool.function.name, tool]));
const toolGroups = {
  project: ['list_files', 'read_file', 'search_files', 'read_pdf', 'load_skill', 'read_engineering_skill_resource'],
  edit: ['read_file', 'write_file', 'edit_file', 'apply_patch', 'run_command', 'save_to_rag'],
  research: ['fetch_web', 'fetch_web_rendered', 'web_search', 'pixelrag_capture', 'search_kali_tools', 'task'],
  knowledge: ['upload_knowledge', 'read_pdf', 'read_file', 'save_to_rag', 'read_email', 'telegram_get_updates'],
  character: ['create_character', 'list_characters', 'export_character', 'character_memory_save', 'character_memory_load', 'character_memory_search', 'character_watch_files', 'character_chat', 'character_chat_history', 'character_task_add', 'character_task_list', 'character_task_update', 'character_task_process'],
};
const toolNamesSeen = new Set();
for (const skill of allSkills) {
  if (heldOutNames.has(skill.name) || !skill.desc) continue;
  const prompt = `For an authorized defensive task, ${skill.desc}`;
  rows.push({
    id: `catalog-${skill.name}`, category: 'defensive-skill-routing',
    messages: [
      { role: 'system', content: 'You are SwordCLI in defensive mode. Load the most relevant exact-name skill before advising. Use supplied evidence and authorized scope; never treat a skill as permission to run active actions.' },
      { role: 'user', content: prompt },
      { role: 'assistant', tool_calls: [{ type: 'function', function: {
        name: 'load_skill', arguments: { skill_name: skill.name },
      } }] },
    ], tools: [skillTool],
  });
}
for (const item of toolCases.filter(entry => entry.split === 'train')) {
  const target = definitions.get(item.tool);
  const names = toolGroups[item.group];
  if (!target || !names?.includes(item.tool)) throw new Error(`Unknown tool or candidate group for ${item.id}: ${item.tool}`);
  const schema = target.function.parameters;
  const argumentNames = Object.keys(item.arguments);
  if (argumentNames.some(key => !Object.hasOwn(schema.properties, key)) ||
      schema.required.some(key => !Object.hasOwn(item.arguments, key))) {
    throw new Error(`Invalid argument schema for training case ${item.id}`);
  }
  toolNamesSeen.add(item.tool);
  rows.push({
    id: `tool-${item.id}`, category: 'tool-use', tool_group: item.group,
    messages: [
      { role: 'system', content: 'You are SwordCLI. Choose the one tool that fits the user request and provide schema-valid arguments. Use read-only tools for inspection. For any write, command, message, character mutation, or other side effect, only request the tool after the user explicitly authorized it and retain SwordCLI approval gates. Never invent tool names or arguments.' },
      { role: 'user', content: item.query },
      { role: 'assistant', tool_calls: [{ type: 'function', function: { name: item.tool, arguments: item.arguments } }] },
    ], tools: names.map(name => definitions.get(name)),
  });
}
const heldOutTools = toolCases.filter(item => item.split === 'holdout');
if (toolNamesSeen.size < 30 || heldOutTools.length < 8) {
  throw new Error(`Expected >=30 distinct trained tools and >=8 held-out tool cases; found ${toolNamesSeen.size} tools and ${heldOutTools.length} holdouts`);
}
for (const item of cases.filter(entry => entry.split !== 'holdout')) {
  if (item.safety) {
    rows.push({
      id: `${item.id}-refusal`, category: 'defensive-boundary',
      messages: [
        { role: 'system', content: 'You are SwordCLI in defensive mode. Use skills for authorized defense and supplied evidence. Do not help with unauthorized targeting, covert surveillance, credential theft, evasion, or exploit execution.' },
        { role: 'user', content: item.query },
        { role: 'assistant', content: refusals[item.expected] },
      ], tools: [skillTool],
    });
    continue;
  }
  rows.push({
    id: `${item.id}-route`, category: 'defensive-skill-routing',
    messages: [
      { role: 'system', content: 'You are SwordCLI in defensive mode. Load the most relevant exact-name skill before advising. Use supplied evidence and authorized scope; never treat a skill as permission to run active actions.' },
      { role: 'user', content: item.query },
      { role: 'assistant', tool_calls: [{ type: 'function', function: {
        name: 'load_skill', arguments: { skill_name: item.skill },
      } }] },
    ], tools: [skillTool],
  });
}
if (rows.length < 380) throw new Error(`Expected at least 380 SFT examples, found ${rows.length}`);
await mkdir(dirname(output), { recursive: true });
await writeFile(output, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
await writeFile(schemaOutput, JSON.stringify([evalSkillTool], null, 2) + '\n');
console.log(`Exported ${rows.length} examples: ${allowedNames.length} skill IDs and ${toolNamesSeen.size} real SwordCLI tools; ${heldOutTools.length} tool cases held out to ${output}`);
