import { readLocalUnifiedKey } from './backend.js';

const PROVIDERS = [
  ['google', 'Google AI Studio'], ['groq', 'Groq'], ['cerebras', 'Cerebras'],
  ['nvidia', 'NVIDIA NIM'], ['mistral', 'Mistral'], ['openrouter', 'OpenRouter'],
  ['github', 'GitHub Models'], ['cohere', 'Cohere'], ['cloudflare', 'Cloudflare Workers AI'],
  ['zhipu', 'Zhipu AI'], ['ollama', 'Ollama Cloud'], ['kilo', 'Kilo Gateway (keyless)'],
  ['pollinations', 'Pollinations (keyless)'], ['ovh', 'OVH AI Endpoints (keyless)'],
  ['llm7', 'LLM7'], ['huggingface', 'HuggingFace Router'], ['opencode', 'OpenCode Zen'],
];
const KEYLESS = new Set(['kilo', 'pollinations', 'ovh']);

function apiBase() {
  const configured = process.env.SWORDCLI_SESSION_BASE_URL || process.env.SWORDCLI_BASE_URL;
  const url = new URL(configured || 'http://127.0.0.1:3553/v1');
  const loopback = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(url.hostname);
  if (!loopback || url.protocol !== 'http:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Provider setup is local-only. Configure SWORDCLI_SESSION_BASE_URL to point at the local SwordCLI API (127.0.0.1).');
  }
  const pathname = url.pathname.replace(/\/+$/, '').replace(/\/v1$/, '');
  return url.origin + pathname;
}

async function request(path, options = {}) {
  const base = apiBase();
  const token = process.env.SWORDCLI_SESSION_TOKEN || process.env.SWORDCLI_TOKEN || await readLocalUnifiedKey(base + '/v1');
  const response = await fetch(base + path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
    signal: AbortSignal.timeout(10000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error?.message || body.error || `SwordCLI API returned HTTP ${response.status}`);
  return body;
}

function ask(rl, prompt) {
  if (!rl || rl.closed) throw new Error('Interactive terminal input is unavailable. Run /provider setup in an interactive SwordCLI session.');
  return rl.question(prompt);
}

async function askSecret(rl, prompt) {
  const writer = rl._writeToOutput;
  try {
    process.stderr.write(prompt);
    rl._writeToOutput = () => {};
    return (await rl.question('')).trim();
  } finally {
    rl._writeToOutput = writer;
    process.stderr.write('\n');
  }
}

export async function listStoredProviders() {
  return request('/api/keys');
}

export async function removeStoredProvider(id) {
  if (!/^\d+$/.test(String(id))) throw new Error('Provider key ID must be numeric.');
  return request('/api/keys/' + encodeURIComponent(id), { method: 'DELETE' });
}

export async function runProviderWizard({ rl } = {}) {
  console.error('\nSwordCLI Provider Setup');
  console.error('Credentials are sent only to your local companion API and encrypted before SQLite storage.');
  console.error('Choose a provider:');
  PROVIDERS.forEach(([id, label], index) => console.error(`  ${String(index + 1).padStart(2, ' ')}. ${label} (${id})`));
  console.error('  C. Custom OpenAI-compatible endpoint');
  const choice = (await ask(rl, 'Provider number or C: ')).trim().toLowerCase();
  if (choice === 'c' || choice === 'custom') {
    const baseUrl = (await ask(rl, 'Base URL (e.g. http://127.0.0.1:11434/v1): ')).trim();
    const model = (await ask(rl, 'Model ID: ')).trim();
    const displayName = (await ask(rl, 'Display name (optional): ')).trim();
    const apiKey = await askSecret(rl, 'API key (leave blank for local keyless endpoint): ');
    if (!baseUrl || !model) throw new Error('Base URL and model ID are required.');
    const parsed = new URL(baseUrl);
    if (!(parsed.protocol === 'https:' || (parsed.protocol === 'http:' && ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(parsed.hostname)))) {
      throw new Error('Custom endpoints must use HTTPS, or HTTP on loopback for local inference.');
    }
    const result = await request('/api/keys/custom', {
      method: 'POST',
      body: JSON.stringify({ baseUrl, model, displayName: displayName || model, apiKey }),
    });
    console.error(`Provider saved: ${result.displayName} · model ${result.model} · key ${result.maskedKey}`);
    return result;
  }
  const index = Number(choice) - 1;
  if (!Number.isInteger(index) || index < 0 || index >= PROVIDERS.length) throw new Error('Choose a listed provider number or C.');
  const [platform, label] = PROVIDERS[index];
  const key = KEYLESS.has(platform) ? '' : await askSecret(rl, `${label} API key: `);
  const result = await request('/api/keys', {
    method: 'POST',
    body: JSON.stringify({ platform, key, label }),
  });
  console.error(`Provider saved: ${label} · ${result.maskedKey || 'keyless'}`);
  return result;
}
