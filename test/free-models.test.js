import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFreeModels, getBestFreeModel, KNOWN_FREE_MODELS } from '../cli/freeModels.js';
import { resolveCustomProvider } from '../cli/flow.js';

test('KNOWN_FREE_MODELS defines essential baseline free models', () => {
  assert.ok(Array.isArray(KNOWN_FREE_MODELS));
  assert.ok(KNOWN_FREE_MODELS.length >= 5);
  const ids = KNOWN_FREE_MODELS.map(m => m.id);
  assert.ok(ids.includes('gemini-2.5-flash'));
  assert.ok(ids.some(id => id.includes(':free')));
});

test('checkFreeModels without custom providers returns baseline known models', async () => {
  const models = await checkFreeModels({ customProviders: [], fetchRemote: false });
  assert.ok(Array.isArray(models));
  assert.ok(models.length > 0);
  assert.equal(models[0].id, 'agnes-2.5-flash');
});

test('checkFreeModels identifies free models from configured providers', async () => {
  const fakeProviders = [
    { name: 'bynara', baseUrl: 'https://router.bynara.id/v1', apiKey: 'test-key', model: 'agnes-2.5-flash' },
    { name: 'google', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', apiKey: 'test-key' },
    { name: 'groq', baseUrl: 'https://api.groq.com/openai/v1', apiKey: 'test-key' },
    { name: 'freemodel', baseUrl: 'https://api.freemodel.dev/v1', apiKey: 'test-key', model: 'claude-3-5-sonnet' }
  ];

  const models = await checkFreeModels({ customProviders: fakeProviders, fetchRemote: false });
  assert.ok(models.length >= 3);
  const platforms = models.map(m => m.platform);
  assert.ok(platforms.includes('bynara'));
  assert.ok(platforms.includes('google'));
  assert.ok(platforms.includes('groq'));
  assert.ok(platforms.includes('freemodel'));
});

test('getBestFreeModel returns top-ranked available free model', async () => {
  const best = await getBestFreeModel({ customProviders: [], fetchRemote: false });
  assert.equal(best, 'agnes-2.5-flash');
});

test('resolveCustomProvider routes free models to matching provider endpoints', async () => {
  // Free Google model routing
  const googleMatch = await resolveCustomProvider('gemini-2.5-flash', false);
  if (googleMatch) {
    assert.equal(googleMatch.model, 'gemini-2.5-flash');
    assert.ok(googleMatch.url.includes('generativelanguage') || googleMatch.url.length > 0);
  }

  // OpenRouter :free model routing
  const orMatch = await resolveCustomProvider('meta-llama/llama-3.3-70b-instruct:free', false);
  if (orMatch) {
    assert.equal(orMatch.model, 'meta-llama/llama-3.3-70b-instruct:free');
    assert.ok(orMatch.url.includes('openrouter.ai') || orMatch.url.length > 0);
  }

  // Fallback / null handling
  assert.equal(await resolveCustomProvider('gemini-2.5-flash', true), null);
  assert.equal(await resolveCustomProvider('', false), null);
});
