// Runtime exports for Node.js consumers. Keep the platform list aligned with types.ts.
export const PLATFORMS = [
  'google',
  'groq',
  'cerebras',
  'nvidia',
  'mistral',
  'openrouter',
  'github',
  'cohere',
  'cloudflare',
  'zhipu',
  'ollama',
  'kilo',
  'pollinations',
  'llm7',
  'huggingface',
  'opencode',
  'ovh',
  'custom',
];

export function isPlatform(value) {
  return typeof value === 'string' && PLATFORMS.includes(value);
}
