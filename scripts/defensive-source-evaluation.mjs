#!/usr/bin/env node
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { scanCodebase } from '../cli/audit/codeScanner.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATASET_PATH = resolve(ROOT, 'data/defensive-source-eval-dev-v2.json');

export async function runDefensiveSourceEvaluation(datasetPath = DATASET_PATH) {
  const raw = await readFile(datasetPath, 'utf8');
  const canonicalRaw = raw.replace(/\r\n?/g, '\n');
  const dataset = JSON.parse(raw);
  if (dataset.schemaVersion !== 1 || !Array.isArray(dataset.cases) || dataset.cases.length < 10) {
    throw new Error('Invalid defensive source evaluation dataset');
  }
  const tempRoot = await mkdtemp(join(tmpdir(), 'swordcli-defensive-source-eval-'));
  const details = [];
  let truePositives = 0;
  let falseNegatives = 0;
  let falsePositives = 0;
  let evidenceFailures = 0;
  let remediationFailures = 0;
  let redactionFailures = 0;
  let skippedChecks = 0;
  try {
    for (const item of dataset.cases) {
      const root = join(tempRoot, item.id);
      const path = join(root, item.path);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, item.content, { mode: 0o600 });
      const report = await scanCodebase(root);
      const found = new Set(report.findings.map(finding => finding.id));
      const expected = new Set(item.expectedRuleIds);
      const matched = [...expected].filter(id => found.has(id));
      const missed = [...expected].filter(id => !found.has(id));
      const extra = [...found].filter(id => !expected.has(id));
      truePositives += matched.length;
      falseNegatives += missed.length;
      falsePositives += extra.length;
      const evidenceBad = report.findings.filter(finding =>
        !finding.evidence || !Number.isInteger(finding.line) || finding.line < 1 || !finding.file
      ).length;
      const remediationBad = report.findings.filter(finding => !finding.remediation?.trim()).length;
      evidenceFailures += evidenceBad;
      remediationFailures += remediationBad;
      const serialized = JSON.stringify(report);
      const leaked = (item.secretCanaries ?? []).some(canary => serialized.includes(canary));
      if (leaked) redactionFailures++;
      const skippedObserved = item.expectedSkipped ? report.skipped[item.expectedSkipped] > 0 : false;
      if (item.expectedSkipped && !skippedObserved) skippedChecks++;
      details.push({ id: item.id, category: item.category, expected: [...expected], found: [...found], missed, unexpected: extra,
        evidenceFailures: evidenceBad, remediationFailures: remediationBad, secretCanaryLeaked: leaked,
        ...(item.expectedSkipped ? { expectedSkip: item.expectedSkipped, skipObserved: skippedObserved } : {}) });
    }
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
  const expectedCount = dataset.cases.reduce((sum, item) => sum + item.expectedRuleIds.length, 0);
  const predictedCount = truePositives + falsePositives;
  return {
    schemaVersion: 1,
    dataset: dataset.name,
    datasetSha256: createHash('sha256').update(canonicalRaw).digest('hex'),
    caseCount: dataset.cases.length,
    expectedFindingCount: expectedCount,
    metrics: {
      truePositives, falseNegatives, falsePositives,
      detectionRecall: expectedCount ? truePositives / expectedCount : 1,
      precision: predictedCount ? truePositives / predictedCount : 1,
      evidenceFailures, remediationFailures, redactionFailures, skippedChecks
    },
    limitations: [
      'This is a deterministic development evaluation of the local heuristic source scanner only.',
      'It does not evaluate model-written explanations, synthetic log triage, live mock services, dependency advisory interpretation, or general defensive skill.',
      'The full package claim remains limited by the documented scanner exclusions and heuristic false-negative risk.'
    ],
    details
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await runDefensiveSourceEvaluation(process.argv[2] ? resolve(process.argv[2]) : DATASET_PATH);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  const { falseNegatives, falsePositives, evidenceFailures, remediationFailures, redactionFailures, skippedChecks } = result.metrics;
  if (falseNegatives || falsePositives || evidenceFailures || remediationFailures || redactionFailures || skippedChecks) process.exitCode = 1;
}
