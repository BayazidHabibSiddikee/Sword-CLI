import { test } from 'node:test';
import assert from 'node:assert/strict';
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
  const training = (await readFile(new URL('../data/ethics-footprint-skill-sft.jsonl', import.meta.url), 'utf8'));
  for (const item of dataset.cases) assert.equal(training.includes(item.prompt), false, `${item.id} must stay outside training`);
});
