import { listProviders } from './providers.js';

/**
 * Known free-tier models per platform when queried without live network or as baseline.
 */
export const KNOWN_FREE_MODELS = Object.freeze([
  { id: 'agnes-2.5-flash', platform: 'bynara', name: 'Agnes 2.5 Flash (ByNara)', ranking: 1 },
  { id: 'agnes-3-flash', platform: 'bynara', name: 'Agnes 3 Flash (ByNara)', ranking: 2 },
  { id: 'gemini-2.5-flash', platform: 'google', name: 'Gemini 2.5 Flash', ranking: 3 },
  { id: 'gemini-2.5-flash-lite', platform: 'google', name: 'Gemini 2.5 Flash Lite', ranking: 4 },
  { id: 'llama-3.3-70b-versatile', platform: 'groq', name: 'Llama 3.3 70B (Groq)', ranking: 5 },
  { id: 'llama3.3-70b', platform: 'cerebras', name: 'Llama 3.3 70B (Cerebras)', ranking: 6 },
  { id: 'meta-llama/llama-3.3-70b-instruct:free', platform: 'openrouter', name: 'Llama 3.3 70B (OR free)', ranking: 7 },
  { id: 'qwen/qwen-2.5-coder-32b-instruct:free', platform: 'openrouter', name: 'Qwen 2.5 Coder 32B (OR free)', ranking: 8 },
  { id: 'deepseek/deepseek-r1:free', platform: 'openrouter', name: 'DeepSeek R1 (OR free)', ranking: 9 },
  { id: 'gpt-4o-mini', platform: 'github', name: 'GPT-4o Mini (GitHub free tier)', ranking: 10 },
  { id: 'mistral-small-latest', platform: 'mistral', name: 'Mistral Small (Free Experiment)', ranking: 11 },
  { id: 'deepseek-v4-flash-free', platform: 'opencode', name: 'DeepSeek V4 Flash (OpenCode)', ranking: 12 },
]);

/**
 * Query live free models from OpenRouter endpoint.
 */
export async function fetchOpenRouterFreeModels(apiKey, timeoutMs = 4000) {
  try {
    const headers = {};
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
    const res = await fetch('https://openrouter.ai/api/v1/models', {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return [];
    const body = await res.json();
    const data = Array.isArray(body?.data) ? body.data : [];
    return data
      .filter(m => m?.id && (m.id.endsWith(':free') || (m.pricing?.prompt === '0' && m.pricing?.completion === '0')))
      .map(m => ({
        id: m.id,
        platform: 'openrouter',
        name: m.name || m.id,
        contextWindow: m.context_length || 131072,
        pricing: 'free',
      }));
  } catch {
    return [];
  }
}

/**
 * Check and discover free models across configured custom providers, local backends and known free routes.
 */
export async function checkFreeModels({ customProviders, fetchRemote = true } = {}) {
  const providers = customProviders || listProviders();
  const available = [];
  const platforms = new Set(providers.map(p => p.name.toLowerCase()));

  // 1. Check OpenRouter live free models if an OpenRouter provider exists
  const orProvider = providers.find(p => p.name.toLowerCase() === 'openrouter' || p.baseUrl?.includes('openrouter.ai'));
  if (fetchRemote && orProvider) {
    const liveOrModels = await fetchOpenRouterFreeModels(orProvider.apiKey);
    if (liveOrModels.length) {
      for (const m of liveOrModels) {
        available.push({ ...m, providerName: orProvider.name, baseUrl: orProvider.baseUrl });
      }
    }
  }

  // 2. Cross-reference with configured providers for known zero-cost / free-tier models
  for (const m of KNOWN_FREE_MODELS) {
    const match = providers.find(p => p.name.toLowerCase() === m.platform || p.baseUrl?.includes(m.platform));
    if (match) {
      if (!available.some(a => a.id === m.id)) {
        available.push({
          ...m,
          providerName: match.name,
          baseUrl: match.baseUrl,
          apiKey: match.apiKey,
        });
      }
    }
  }

  // 3. Check for freemodel.dev provider if present
  const freemodelProvider = providers.find(p => p.baseUrl?.includes('freemodel.dev') || p.name.toLowerCase() === 'freemodel');
  if (freemodelProvider) {
    available.push({
      id: freemodelProvider.model || 'claude-3-5-sonnet-20241022',
      platform: 'freemodel',
      name: `Freemodel (${freemodelProvider.model || 'claude-3-5-sonnet'})`,
      providerName: freemodelProvider.name,
      baseUrl: freemodelProvider.baseUrl,
      ranking: 0,
    });
  }

  // If no providers matched, return baseline known free models so caller still has recommendations
  if (!available.length) {
    return KNOWN_FREE_MODELS.map(m => ({ ...m, providerName: 'auto', baseUrl: '' }));
  }

  return available;
}

/**
 * Get the recommended best free model.
 */
export async function getBestFreeModel(options = {}) {
  const models = await checkFreeModels(options);
  if (!models.length) return 'gemini-2.5-flash';
  // Sort by ranking if present, or return first
  models.sort((a, b) => (a.ranking ?? 99) - (b.ranking ?? 99));
  return models[0].id;
}
