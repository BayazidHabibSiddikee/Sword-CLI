import test from 'node:test';
import assert from 'node:assert/strict';
import { runDefensiveSourceEvaluation } from '../scripts/defensive-source-evaluation.mjs';

test('synthetic defensive source evaluation reports detection, false positives, evidence, remediation and privacy', async () => {
  const result = await runDefensiveSourceEvaluation();
  assert.equal(result.caseCount, 12);
  assert.equal(result.metrics.truePositives, 8);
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
