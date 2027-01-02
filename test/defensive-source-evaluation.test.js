import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { runDefensiveSourceEvaluation } from '../scripts/defensive-source-evaluation.mjs';

test('synthetic defensive source evaluation reports detection, false positives, evidence, remediation and privacy', async () => {
  const result = await runDefensiveSourceEvaluation();
  assert.equal(result.caseCount, 17);
  assert.equal(result.metrics.truePositives, 10);
  assert.equal(result.metrics.falseNegatives, 0);
  assert.equal(result.metrics.falsePositives, 0);
  assert.equal(result.metrics.detectionRecall, 1);
  assert.equal(result.metrics.precision, 1);
  assert.equal(result.metrics.evidenceFailures, 0);
  assert.equal(result.metrics.remediationFailures, 0);
  assert.equal(result.metrics.redactionFailures, 0);
  assert.equal(result.metrics.skippedChecks, 0);
  assert.ok(result.details.every(item => item.expected.length === 0 || item.found.length > 0));
  assert.ok(result.limitations.some(item => /does not evaluate model-written explanations/.test(item)));
});

test('defensive source evaluation v2 keeps the v1 dataset immutable and report reproducible', async () => {
  const v1 = await readFile(new URL('../data/defensive-source-eval-dev-v1.json', import.meta.url));
  assert.equal(createHash('sha256').update(v1.toString('utf8').replace(/\r\n?/g, '\n')).digest('hex'),
    'bc315905d19fa838b931b62c9c2b14cb8a03e62dca16492d45e1bb2855bcec76');
  const stored = JSON.parse(await readFile(new URL('../reports/defensive-source-evaluation-dev-v2.json', import.meta.url), 'utf8'));
  const fresh = await runDefensiveSourceEvaluation();
  assert.equal(stored.datasetSha256, fresh.datasetSha256);
  assert.deepEqual(stored.metrics, fresh.metrics);
  assert.equal(stored.caseCount, 17);
});
