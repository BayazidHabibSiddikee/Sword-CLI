// Default model selection for SwordCLI.
//
// The backend's router defaults to a "balanced" strategy that mixes speed and
// quality, and it served low-ranked models (gemini-3.5-flash-lite, glm-4.7-flash)
// for real coding work. SwordCLI therefore prefers a strong, tool-capable model
// when one is actually available from the configured providers, and otherwise
// falls back to the backend's `auto` routing. Nothing is hardcoded blindly: the
// preference list is intersected with GET /v1/models, so a retired model id can
// never pin the CLI to something the backend cannot serve.
import { listProviders } from './providers.js';

const PREFERRED_MODELS = [
  // Frontier coding and reasoning models (confirmed production IDs)
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-2.0-flash',
  'claude-3-7-sonnet',
  'claude-3-5-sonnet',
  'claude-3-5-sonnet-20241022',
  'gpt-4o',
  'gpt-4o-mini',
  'o1',
  'o3-mini',
  'deepseek-ai/DeepSeek-R1',
  'deepseek-ai/DeepSeek-V3',
  'deepseek-reasoner',
  'deepseek-chat',
  'Qwen/Qwen2.5-Coder-32B-Instruct',
  'Qwen/Qwen3-Coder-480B',
  'llama-3.3-70b-versatile',
  'qwen2.5-coder:7b',
  'qwen2.5:1.5b',
  'moonshotai/Kimi-K2.7-Code',
  'moonshotai/Kimi-K3',
  'gemini-1.5-pro',
  'gemini-1.5-flash',
  // Backward compatibility aliases for local simulated / router mocks
  'gemini-3.6-flash',
  'gemini-3.5-flash',
];

/** Return available model IDs for completion and discovery. */
export function listModels() {
  const models = new Set([
    'qwen2.5:1.5b',
    'qwen2.5-coder:7b',
    'gpt-4o',
    'claude-3-5-sonnet',
    ...PREFERRED_MODELS
  ]);
  try {
    const custom = listProviders();
    for (const p of custom) {
      if (p.model) models.add(p.model);
    }
  } catch {}
  return Array.from(models);
}

/** GET /v1/models URL derived from the configured chat-completions endpoint. */
export function modelsUrl(config) {
  return config.url.replace(/\/chat\/completions$/, '/models');
}

/**
 * Resolve the model to use, in priority order:
 *   1. an explicit --model override
 *   2. SWORD_MODEL from the environment
 *   3. the strongest preferred model the backend actually advertises
 *   4. the provider default (normally `auto`)
 */
export async function resolveModel(config, override, env = process.env) {
  if (override) return override;
  if (env.SWORD_MODEL) return env.SWORD_MODEL;
  try {
    const response = await fetch(modelsUrl(config), {
      redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: config.key ? { Authorization: `Bearer ${config.key}` } : {},
    });
    if (!response.ok) return config.model;
    const body = await response.json();
    const available = new Set((Array.isArray(body?.data) ? body.data : []).map(entry => entry?.id).filter(id => typeof id === 'string'));
    return PREFERRED_MODELS.find(id => available.has(id)) || config.model;
  } catch {
    // Never block a turn on model discovery: fall back to backend routing.
    return config.model;
  }
}