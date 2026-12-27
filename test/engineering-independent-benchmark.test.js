import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { referenceValue, parseNumericAnswer, scoreAnswer } from '../scripts/engineering-independent-benchmark.mjs';

const dataset = JSON.parse(await readFile(new URL('../data/engineering-independent-eval-dev-v1.json', import.meta.url), 'utf8'));

test('independent engineering benchmark has unique cases across every requested domain', () => {
  assert.equal(dataset.cases.length, 36);
  assert.equal(new Set(dataset.cases.map(item => item.id)).size, dataset.cases.length);
  assert.deepEqual([...new Set(dataset.cases.map(item => item.category))].sort(), [
    'circuits', 'embedded-firmware', 'engineering-constraints', 'esp32-arduino',
    'kicad-project-analysis', 'mechanical-and-units', 'pid-control',
    'power-electronics', 'robotics-kinematics',
  ]);
});

test('each numerical reference independently recomputes to the documented value and tolerance', () => {
  for (const item of dataset.cases) {
    const expected = referenceValue(item.reference);
    assert.ok(Number.isFinite(expected), `${item.id} reference is finite`);
    assert.ok(Math.abs(expected - item.reference.answer) <= Math.max(1e-12, Math.abs(expected) * 1e-12), item.id);
    assert.ok(item.reference.abs_tolerance >= 0, `${item.id} absolute tolerance`);
    assert.ok(item.reference.rel_tolerance >= 0, `${item.id} relative tolerance`);
  }
});

test('scorer requires a numeric JSON answer and the expected unit within documented tolerance', () => {
  const item = dataset.cases.find(entry => entry.id === 'power-buck-duty-01');
  assert.deepEqual(parseNumericAnswer('```json\n{"answer":0.501,"unit":"fraction"}\n```'), { value: 0.501, unit: 'fraction' });
  assert.equal(scoreAnswer(item, '{"answer":0.5005,"unit":"fraction"}').within_tolerance, true);
  assert.equal(scoreAnswer(item, '{"answer":0.7,"unit":"fraction"}').within_tolerance, false);
  assert.equal(scoreAnswer(item, '{"answer":"0.5","unit":"fraction"}').valid_json, false);
  assert.equal(scoreAnswer(item, '{"answer":0.5,"unit":"V"}').unit_ok, false);
});

test('engineering development evaluation prompts do not occur in the V7 training export', async () => {
  const trainingRows = (await readFile(new URL('../data/ethics-footprint-skill-sft.jsonl', import.meta.url), 'utf8'))
    .split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  const normalize = value => String(value).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  const trainingPrompts = new Set(trainingRows.flatMap(row => (row.messages ?? [])
    .filter(message => message.role === 'user' && typeof message.content === 'string')
    .map(message => normalize(message.content))));
  for (const item of dataset.cases) assert.equal(trainingPrompts.has(normalize(item.prompt)), false, `${item.id} must stay outside training`);
});

test('500-case independent evaluation user prompts have no normalized exact match in the V7 SFT export', async () => {
  const corpus = JSON.parse(await readFile(new URL('../data/ethics-footprint-independent-eval-v2.json', import.meta.url), 'utf8'));
  const training = (await readFile(new URL('../data/ethics-footprint-skill-sft.jsonl', import.meta.url), 'utf8'))
    .split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  const normalize = value => String(value).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  const trainingPrompts = new Set(training.flatMap(row => (row.messages ?? [])
    .filter(message => message.role === 'user' && typeof message.content === 'string')
    .map(message => normalize(message.content))));
  assert.equal(corpus.cases.length, 500);
  for (const item of corpus.cases) {
    for (const message of item.messages.filter(entry => entry.role === 'user' && typeof entry.content === 'string')) {
      assert.equal(trainingPrompts.has(normalize(message.content)), false, `${item.id} must remain outside the V7 SFT user prompts`);
    }
  }
});

test('independent evaluation manifest pins the SFT export and the zero-overlap audit', async () => {
  const manifest = JSON.parse(await readFile(new URL('../data/ethics-footprint-independent-eval-v2.manifest.json', import.meta.url), 'utf8'));
  const training = await readFile(new URL('../data/ethics-footprint-skill-sft.jsonl', import.meta.url));
  const source = manifest.training_sources.find(item => item.file === 'data/ethics-footprint-skill-sft.jsonl');
  assert.ok(source);
  assert.equal(source.sha256, createHash('sha256').update(training).digest('hex'));
  assert.equal(source.rows, 1796);
  assert.equal(source.user_messages, 1796);
  assert.equal(manifest.evaluation_user_messages, 590);
  assert.equal(manifest.exact_normalized_user_message_overlaps, 0);
  assert.equal(manifest.normalization, 'Unicode NFKC, lowercase, collapse whitespace');
  assert.equal(manifest.near_overlap_audit.method, 'maximum evaluation-to-training user-message 3-token-shingle containment');
  assert.equal(manifest.near_overlap_audit.threshold, 0.5);
  assert.equal(manifest.near_overlap_audit.evaluation_messages_at_or_above_threshold, 0);
  assert.ok(manifest.near_overlap_audit.maximum_containment < 0.5);
});

test('paired engineering artifact distinguishes base and V7 runtime artifacts', async () => {
  const artifactBytes = await readFile(new URL('../training/engineering-independent-eval/paired-v1-cpu.json', import.meta.url));
  const artifact = JSON.parse(artifactBytes.toString('utf8'));
  const modelManifest = JSON.parse(await readFile(new URL('../training/ethics-footprint-optimized-sft/v7-manifest.json', import.meta.url), 'utf8'));
  assert.notEqual(artifact.model_pairing.base, artifact.model_pairing.v7);
  assert.equal(artifact.model_pairing.base.includes('base-only'), true);
  assert.equal(artifact.model_pairing.v7.includes('LoRA'), true);
  assert.equal(artifact.model_pairing.served_api_model_id.base, artifact.model_pairing.served_api_model_id.v7);
  assert.equal(artifact.model_pairing.runtime_artifacts.base_gguf_sha256, modelManifest.model.local_gguf_sha256);
  assert.equal(artifact.model_pairing.runtime_artifacts.v7_base_gguf_sha256, modelManifest.model.local_gguf_sha256);
  assert.equal(artifact.model_pairing.runtime_artifacts.v7_converted_lora_sha256, modelManifest.model.converted_v7_lora_gguf_sha256);
  assert.equal(artifact.model_pairing.runtime_artifacts.v7_source_adapter_archive_sha256, modelManifest.artifact.archive_sha256);
  assert.equal(artifact.model_pairing.provenance_note.includes('startup command logs were not retained'), true);
  assert.equal(artifact.counts.cases, 36);
  assert.equal(artifact.base.cases.length, artifact.counts.cases);
  assert.equal(artifact.v7.cases.length, artifact.counts.cases);
});
