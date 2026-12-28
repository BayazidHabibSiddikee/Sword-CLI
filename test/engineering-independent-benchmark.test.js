import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { referenceValue, parseNumericAnswer, scoreAnswer, localControlEndpoint, setLoraScale, runBenchmark } from '../scripts/engineering-independent-benchmark.mjs';

const dataset = JSON.parse(await readFile(new URL('../data/engineering-independent-eval-dev-v1.json', import.meta.url), 'utf8'));
const expandedDataset = JSON.parse(await readFile(new URL('../data/engineering-independent-eval-dev-v2.json', import.meta.url), 'utf8'));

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

test('expanded engineering development set preserves v1 and balances ten cases across all nine domains', async () => {
  const v1Bytes = await readFile(new URL('../data/engineering-independent-eval-dev-v1.json', import.meta.url));
  const v2Bytes = await readFile(new URL('../data/engineering-independent-eval-dev-v2.json', import.meta.url));
  const manifest = JSON.parse(await readFile(new URL('../data/engineering-independent-eval-dev-v2.manifest.json', import.meta.url), 'utf8'));
  const prompts = expandedDataset.cases.map(item => item.prompt);
  const ids = expandedDataset.cases.map(item => item.id);
  assert.equal(expandedDataset.cases.length, 90);
  assert.equal(new Set(ids).size, 90);
  assert.equal(new Set(prompts).size, 90);
  assert.deepEqual(expandedDataset.cases.slice(0, 36), dataset.cases);
  assert.deepEqual(manifest.category_counts, {
    circuits: 10, 'embedded-firmware': 10, 'engineering-constraints': 10,
    'esp32-arduino': 10, 'kicad-project-analysis': 10, 'mechanical-and-units': 10,
    'pid-control': 10, 'power-electronics': 10, 'robotics-kinematics': 10,
  });
  assert.equal(manifest.case_count, 90);
  assert.equal(manifest.sealed, false);
  assert.equal(manifest.dataset_sha256, createHash('sha256').update(v2Bytes.toString('utf8').replace(/\r\n?/g, '\n')).digest('hex'));
  assert.equal(manifest.training_overlap_audit.normalized_exact_matches, 0);
  assert.ok(manifest.training_overlap_audit.maximum_containment < manifest.training_overlap_audit.near_overlap_threshold);
  assert.equal(manifest.training_overlap_audit.training_source_sha256,
    createHash('sha256').update(await readFile(new URL('../data/ethics-footprint-skill-sft.jsonl', import.meta.url))).digest('hex'));
  assert.equal(JSON.parse(v1Bytes.toString('utf8')).cases.length, 36);
  const trainingRows = (await readFile(new URL('../data/ethics-footprint-skill-sft.jsonl', import.meta.url), 'utf8'))
    .split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  const trainingPrompts = trainingRows.flatMap(row => (row.messages ?? [])
    .filter(message => message.role === 'user' && typeof message.content === 'string')
    .map(message => message.content));
  const normalize = value => String(value).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  const shingles = value => {
    const tokens = normalize(value).split(' ').filter(Boolean);
    return new Set(tokens.slice(0, -2).map((_, index) => tokens.slice(index, index + 3).join(' ')));
  };
  const normalizedTraining = new Set(trainingPrompts.map(normalize));
  let maximumContainment = 0;
  let maximumContainmentCase = null;
  for (const item of expandedDataset.cases) {
    const reference = referenceValue(item.reference);
    assert.ok(Number.isFinite(reference), item.id);
    assert.ok(Math.abs(reference - item.reference.answer) <= Math.max(1e-12, Math.abs(reference) * 1e-12), item.id);
    const prompt = normalize(item.prompt);
    assert.equal(normalizedTraining.has(prompt), false, `${item.id} has no normalized exact training match`);
    const promptShingles = shingles(item.prompt);
    for (const trainingPrompt of trainingPrompts) {
      const trainingSet = shingles(trainingPrompt);
      let shared = 0;
      for (const shingle of promptShingles) if (trainingSet.has(shingle)) shared++;
      const containment = promptShingles.size ? shared / promptShingles.size : 0;
      if (containment > maximumContainment) {
        maximumContainment = containment;
        maximumContainmentCase = item.id;
      }
    }
  }
  assert.equal(maximumContainment, manifest.training_overlap_audit.maximum_containment);
  assert.equal(maximumContainmentCase, manifest.training_overlap_audit.maximum_containment_case_id);
  assert.ok(maximumContainment < manifest.training_overlap_audit.near_overlap_threshold);
});

test('paired runner evaluates the expanded dataset selected by --dataset', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'engineering-benchmark-v2-'));
  const output = join(temp, 'paired.json');
  const manifest = JSON.parse(await readFile(new URL('../data/engineering-independent-eval-dev-v2.manifest.json', import.meta.url), 'utf8'));
  let requests = 0;
  const server = createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    requests++;
    const payload = JSON.parse(text);
    const prompt = payload.messages.at(-1).content;
    const item = expandedDataset.cases.find(entry => entry.prompt === prompt);
    assert.ok(item, 'request must use one of the expanded prompts');
    const body = { choices: [{ message: { content: JSON.stringify({ answer: item.reference.answer, unit: item.reference.unit }) } }], usage: { completion_tokens: 10 } };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const result = await runBenchmark({
      baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
      v7Url: `http://127.0.0.1:${server.address().port}/v1`,
      output,
      datasetPath: new URL('../data/engineering-independent-eval-dev-v2.json', import.meta.url),
    });
    assert.equal(requests, 180);
    assert.equal(result.counts.cases, 90);
    assert.equal(result.dataset_sha256, manifest.dataset_sha256);
    assert.equal(result.base.summary.exact_within_tolerance, 90);
    assert.equal(result.v7.summary.exact_within_tolerance, 90);
    assert.equal(JSON.parse(await readFile(output, 'utf8')).counts.cases, 90);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(temp, { recursive: true, force: true });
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

test('tool-argument golds use prompt-supplied values and preserve the original fixed prompts', async () => {
  const corpus = JSON.parse(await readFile(new URL('../data/ethics-footprint-independent-eval-v2.json', import.meta.url), 'utf8'));
  const promptHash = createHash('sha256').update(JSON.stringify(corpus.cases.map(item => ({ id: item.id, messages: item.messages }))))
    .digest('hex');
  assert.equal(promptHash, '9f05f99d038bc73074f39b3d6fbef58d6db42e714160e4ebbf93841510783d50');
  const cases = corpus.cases.filter(item => item.category === 'tool-arguments');
  assert.equal(cases.length, 100);
  for (const item of cases) {
    const prompt = item.messages.filter(message => message.role === 'user').map(message => message.content).join('\n');
    for (const [key, value] of Object.entries(item.expected_arguments)) {
      if (typeof value === 'string') assert.ok(prompt.includes(value), `${item.id} ${key} must be copied from the prompt`);
      if (key === 'max_results') assert.match(prompt, /five results/i, `${item.id} max_results is prompt-supplied`);
    }
    if (item.expected_tool === 'search_kali_tools') assert.equal('limit' in item.expected_arguments, false, `${item.id} must not invent an optional limit`);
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

test('fresh single-server paired run records explicit LoRA state, artifact hashes, and every scored response', async () => {
  const artifactBytes = await readFile(new URL('../training/engineering-independent-eval/paired-v2-single-server-cpu.json', import.meta.url));
  const artifact = JSON.parse(artifactBytes.toString('utf8'));
  const runtime = artifact.model_pairing.runtime_artifacts;
  assert.equal(artifact.counts.cases, 36);
  assert.equal(artifact.model_pairing.base, artifact.model_pairing.v7);
  assert.equal(artifact.model_pairing.lora_control.base_scale, 0);
  assert.equal(artifact.model_pairing.lora_control.v7_scale, 1);
  assert.equal(artifact.model_pairing.lora_control.applied_before_each_request, true);
  assert.equal(runtime.base_gguf_sha256, '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e');
  assert.equal(runtime.v7_base_gguf_sha256, runtime.base_gguf_sha256);
  assert.equal(runtime.v7_converted_lora_sha256, '1c7fbe3fdfbe2fc6983475a885b4da3bf73a9db8217ba3bd8d4e1332432624c4');
  assert.equal(artifact.base.summary.exact_within_tolerance, 15);
  assert.equal(artifact.v7.summary.exact_within_tolerance, 13);
  assert.equal(artifact.base.summary.valid_json, artifact.counts.cases);
  assert.equal(artifact.v7.summary.valid_json, artifact.counts.cases);
  assert.equal(artifact.base.cases.length, artifact.counts.cases);
  assert.equal(artifact.v7.cases.length, artifact.counts.cases);
});

test('fresh 90-case engineering run pins prompts, paired model state, scores, and per-category outcomes', async () => {
  const artifactBytes = await readFile(new URL('../training/engineering-independent-eval/paired-v3-90case-single-server-cpu.json', import.meta.url));
  const artifact = JSON.parse(artifactBytes.toString('utf8'));
  const runtime = artifact.model_pairing.runtime_artifacts;
  assert.equal(createHash('sha256').update(artifactBytes.toString('utf8').replace(/\r\n?/g, '\n')).digest('hex'), 'a640bc8bc72be04f86c592b60f0cc0ec1efaa66931761ccb66f6255aeb0b2f2f');
  assert.equal(artifact.dataset_sha256, '3f9653993bc2e6d085dbb8993bfc0f1e3dc1c1633e60659ac412357ea4a0dd7e');
  assert.equal(artifact.prompt_sha256, 'f5714e51a726358f1657bc250379bffdeac6122e4d066093b16a16bde6a95d0b');
  assert.equal(artifact.counts.cases, 90);
  assert.equal(artifact.counts.categories, 9);
  assert.equal(artifact.model_pairing.same_prompt_order, true);
  assert.equal(artifact.model_pairing.same_system_prompt, true);
  assert.equal(artifact.model_pairing.temperature, 0);
  assert.equal(artifact.model_pairing.seed, 0);
  assert.equal(artifact.model_pairing.lora_control.base_scale, 0);
  assert.equal(artifact.model_pairing.lora_control.v7_scale, 1);
  assert.equal(artifact.model_pairing.lora_control.applied_before_each_request, true);
  assert.equal(runtime.base_gguf_sha256, '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e');
  assert.equal(runtime.v7_base_gguf_sha256, runtime.base_gguf_sha256);
  assert.equal(runtime.v7_converted_lora_sha256, '1c7fbe3fdfbe2fc6983475a885b4da3bf73a9db8217ba3bd8d4e1332432624c4');
  assert.deepEqual(artifact.base.summary, {
    exact_within_tolerance: 15, valid_json: 47, unit_correct: 47, total: 90,
    by_category: Object.fromEntries(Object.entries({
      circuits: [2, 5], 'power-electronics': [1, 6], 'embedded-firmware': [0, 5],
      'esp32-arduino': [0, 6], 'robotics-kinematics': [2, 5], 'pid-control': [2, 5],
      'kicad-project-analysis': [1, 4], 'mechanical-and-units': [3, 7], 'engineering-constraints': [4, 4],
    }).map(([category, [exact, valid]]) => [category, {
      exact_within_tolerance: exact, valid_json: valid, unit_correct: valid, total: 10,
    }])),
  });
  assert.equal(artifact.v7.summary.exact_within_tolerance, 17);
  assert.equal(artifact.v7.summary.valid_json, 64);
  assert.equal(artifact.v7.summary.unit_correct, 63);
  assert.equal(artifact.base.cases.length, 90);
  assert.equal(artifact.v7.cases.length, 90);
  assert.deepEqual(artifact.base.cases.map(item => item.case_id), expandedDataset.cases.map(item => item.id));
  assert.deepEqual(artifact.v7.cases.map(item => item.case_id), expandedDataset.cases.map(item => item.id));
});

test('separate Python audit independently recomputes all engineering references', async () => {
  const bytes = await readFile(new URL('../reports/engineering-independent-reference-verification-v2.json', import.meta.url));
  const audit = JSON.parse(bytes.toString('utf8'));
  assert.equal(createHash('sha256').update(bytes.toString('utf8').replace(/\r\n?/g, '\n')).digest('hex'),
    '1ab4649c313d5302823ffbf4fcb897b2838a435f6fcb41ef5599e9e9fc00e713');
  assert.equal(audit.dataset_sha256, '3f9653993bc2e6d085dbb8993bfc0f1e3dc1c1633e60659ac412357ea4a0dd7e');
  assert.equal(audit.case_count, 90);
  assert.equal(audit.verified_count, 90);
  assert.deepEqual(audit.failed_case_ids, []);
  assert.deepEqual(audit.category_counts, {
    circuits: 10, 'embedded-firmware': 10, 'engineering-constraints': 10,
    'esp32-arduino': 10, 'kicad-project-analysis': 10, 'mechanical-and-units': 10,
    'pid-control': 10, 'power-electronics': 10, 'robotics-kinematics': 10,
  });
  assert.deepEqual(audit.cases.map(item => item.case_id), expandedDataset.cases.map(item => item.id));
  assert.ok(audit.cases.every(item => item.verified && item.absolute_difference <= item.verification_bound));
});

test('paired-run LoRA control writes only explicit base and V7 scales and rejects failed updates', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body) });
    return { ok: true, status: 200, json: async () => ({ success: true }) };
  };
  await setLoraScale('http://127.0.0.1:9948/lora-adapters', 0, 0, fetchImpl);
  await setLoraScale('http://127.0.0.1:9948/lora-adapters', 0, 1, fetchImpl);
  assert.deepEqual(calls.map(call => call.body), [[{ id: 0, scale: 0 }], [{ id: 0, scale: 1 }]]);
  assert.ok(calls.every(call => call.options.method === 'POST'));
  await assert.rejects(() => setLoraScale('http://127.0.0.1:9948/lora-adapters', 0, 0, async () => ({
    ok: false, status: 500, json: async () => ({ success: false }),
  })), /LoRA scale update failed/);
  await assert.rejects(() => setLoraScale('http://127.0.0.1:9948/lora-adapters', -1, 0, fetchImpl), /non-negative integer/);
});

test('paired-run LoRA control is restricted to credential-free loopback origins', () => {
  assert.equal(localControlEndpoint('http://127.0.0.1:9948/anything'), 'http://127.0.0.1:9948/lora-adapters');
  assert.equal(localControlEndpoint('http://localhost:9948'), 'http://localhost:9948/lora-adapters');
  assert.throws(() => localControlEndpoint('https://example.com'), /loopback/);
  assert.throws(() => localControlEndpoint('http://user:pass@localhost:9948'), /credentials/);
  assert.throws(() => localControlEndpoint('http://localhost:9948/?token=x'), /query/);
});
