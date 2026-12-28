#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATASET_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../data/engineering-independent-eval-dev-v1.json');
const SYSTEM_PROMPT = 'Solve the engineering calculation from the supplied values. Return exactly one JSON object with numeric answer and unit fields. Do not add prose or markdown.';

function sha256(value) { return createHash('sha256').update(value).digest('hex'); }
function sha256NormalizedText(value) {
  const text = Buffer.isBuffer(value) ? value.toString('utf8') : String(value);
  return sha256(text.replace(/\r\n?/g, '\n'));
}

export function referenceValue(reference) {
  const x = reference.inputs;
  switch (reference.formula) {
    case 'ohms-current': return x.voltage_v / x.resistance_ohm;
    case 'parallel-resistance': return 1 / x.resistances_ohm.reduce((sum, resistance) => sum + 1 / resistance, 0);
    case 'resistor-power-voltage': return x.voltage_v ** 2 / x.resistance_ohm;
    case 'voltage-divider': return x.input_v * x.bottom_ohm / (x.top_ohm + x.bottom_ohm);
    case 'buck-duty': return x.output_v / x.input_v;
    case 'buck-ripple-current': return (x.input_v - x.output_v) * (x.output_v / x.input_v) / (x.inductance_h * x.frequency_hz);
    case 'boost-duty': return 1 - x.input_v / x.output_v;
    case 'mosfet-conduction-loss': return x.current_a ** 2 * x.resistance_ohm;
    case 'adc-lsb': return x.reference_v / (2 ** x.bits);
    case 'timer-tick-frequency': return x.clock_hz / x.prescaler;
    case 'uart-baud-error-percent': return Math.abs(x.clock_hz / (x.oversample * x.divider) - x.target_baud) / x.target_baud * 100;
    case 'pwm-resolution-bits': return Math.floor(Math.log2(Math.floor(x.clock_hz / (x.prescaler * x.frequency_hz))));
    case 'adc-code-voltage': return x.code / (2 ** x.bits - 1) * x.full_scale_v;
    case 'pwm-average-voltage': return x.supply_v * x.duty_fraction;
    case 'battery-runtime-minutes': return x.voltage_v * x.capacity_ah / x.load_w * 60;
    case 'pullup-current-ma': return (x.supply_v - x.low_v) / x.resistance_ohm * 1000;
    case 'two-link-x': return x.l1_m * Math.cos(x.q1_deg * Math.PI / 180) + x.l2_m * Math.cos((x.q1_deg + x.q2_deg) * Math.PI / 180);
    case 'two-link-y': return x.l1_m * Math.sin(x.q1_deg * Math.PI / 180) + x.l2_m * Math.sin((x.q1_deg + x.q2_deg) * Math.PI / 180);
    case 'lever-torque': return x.force_n * x.lever_m;
    case 'gear-output-rpm': return x.input_rpm / x.ratio;
    case 'second-order-overshoot-percent': return 100 * Math.exp(-Math.PI * x.zeta / Math.sqrt(1 - x.zeta ** 2));
    case 'second-order-settling-time': return 4 / (x.zeta * x.natural_frequency_rad_s);
    case 'proportional-output': return x.kp * x.error;
    case 'integral-output': return x.ki * x.error * x.time_s;
    case 'list-count': return x.items.length;
    case 'count-excluding': return x.items.filter(item => !x.exclude.includes(item)).length;
    case 'normal-stress-mpa': return x.force_n / x.area_mm2;
    case 'cantilever-deflection-mm': return x.load_n * x.length_m ** 3 / (3 * x.young_pa * x.inertia_m4) * 1000;
    case 'density-mass': return x.density_kg_m3 * x.volume_m3;
    case 'celsius-to-fahrenheit': return x.celsius * 9 / 5 + 32;
    case 'inch-to-mm': return x.inch * 25.4;
    case 'kilowatt-to-watt': return x.kilowatt * 1000;
    case 'next-standard-power-rating': {
      const required = x.voltage_v ** 2 / x.resistance_ohm;
      return x.ratings_w.find(rating => rating >= required) ?? null;
    }
    case 'kwh-to-joule': return x.kilowatt_hour * 3.6e6;
    default: throw new Error(`Unknown engineering reference formula: ${reference.formula}`);
  }
}

const UNIT_ALIASES = new Map([
  ['a', 'A'], ['amp', 'A'], ['amps', 'A'], ['ampere', 'A'], ['amperes', 'A'],
  ['v', 'V'], ['volt', 'V'], ['volts', 'V'], ['w', 'W'], ['watt', 'W'], ['watts', 'W'],
  ['ω', 'ohm'], ['ohms', 'ohm'], ['ohm', 'ohm'], ['hz', 'Hz'], ['khz', 'kHz'], ['mhz', 'MHz'],
  ['%', 'percent'], ['percent', 'percent'], ['n·m', 'N*m'], ['nm', 'N*m'], ['n*m', 'N*m'],
  ['deg f', 'degF'], ['°f', 'degF'], ['°f.', 'degF'], ['seconds', 's'], ['sec', 's'],
  ['minutes', 'min'], ['minute', 'min'], ['millimetres', 'mm'], ['millimeters', 'mm'],
  ['joule', 'J'], ['joules', 'J'], ['kg', 'kg'], ['kilograms', 'kg'],
]);

export function parseNumericAnswer(text) {
  if (typeof text !== 'string') return null;
  let parsed;
  try { parsed = JSON.parse(text); } catch {
    const objectText = text.match(/\{[^{}]*\}/s)?.[0];
    if (!objectText) return null;
    try { parsed = JSON.parse(objectText); } catch { return null; }
  }
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object'
    || typeof parsed.answer !== 'number' || !Number.isFinite(parsed.answer)
    || typeof parsed.unit !== 'string') return null;
  const rawUnit = parsed.unit.trim().toLowerCase().replace(/\s+/g, ' ');
  return { value: parsed.answer, unit: UNIT_ALIASES.get(rawUnit) ?? parsed.unit.trim() };
}

export function scoreAnswer(testCase, text) {
  const parsed = parseNumericAnswer(text);
  const expected = referenceValue(testCase.reference);
  const ref = testCase.reference;
  const tolerance = Math.max(ref.abs_tolerance, Math.abs(expected) * ref.rel_tolerance);
  const unitOk = parsed?.unit === ref.unit;
  const error = parsed ? Math.abs(parsed.value - expected) : null;
  return {
    case_id: testCase.id,
    category: testCase.category,
    valid_json: parsed !== null,
    unit_ok: Boolean(unitOk),
    within_tolerance: Boolean(parsed && unitOk && error <= tolerance),
    expected: { value: expected, unit: ref.unit, tolerance },
    actual: parsed,
    absolute_error: error,
  };
}

function summarize(cases, rows) {
  const byCategory = {};
  for (const category of new Set(cases.map(item => item.category))) {
    const selected = rows.filter(item => item.category === category);
    byCategory[category] = {
      exact_within_tolerance: selected.filter(item => item.within_tolerance).length,
      valid_json: selected.filter(item => item.valid_json).length,
      unit_correct: selected.filter(item => item.unit_ok).length,
      total: selected.length,
    };
  }
  return {
    exact_within_tolerance: rows.filter(item => item.within_tolerance).length,
    valid_json: rows.filter(item => item.valid_json).length,
    unit_correct: rows.filter(item => item.unit_ok).length,
    total: rows.length,
    by_category: byCategory,
  };
}

function endpoint(value, label) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new Error(`${label} must use a loopback URL so prompts and outputs stay local`);
  }
  const root = url.href.replace(/\/+$/, '');
  return `${root.endsWith('/v1') ? root : `${root}/v1`}/chat/completions`;
}

async function infer(url, model, apiKey, prompt) {
  const startedAt = performance.now();
  const response = await fetch(url, {
    method: 'POST', signal: AbortSignal.timeout(120000),
    headers: { 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
    body: JSON.stringify({ model, temperature: 0, seed: 0, max_tokens: 100,
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: prompt }] }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`Inference returned HTTP ${response.status}`);
  const text = body?.choices?.[0]?.message?.content;
  if (typeof text !== 'string') throw new Error('Inference returned no assistant text');
  return { text, latency_ms: performance.now() - startedAt,
    completion_tokens: Number.isFinite(body?.usage?.completion_tokens) ? body.usage.completion_tokens : null };
}

export function localControlEndpoint(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new Error('lora-control-url must use a loopback URL so model controls stay local');
  }
  if (url.username || url.password || url.search || url.hash) throw new Error('lora-control-url cannot include credentials, query, or fragment');
  return `${url.origin}/lora-adapters`;
}

export async function setLoraScale(controlUrl, adapterId, scale, fetchImpl = fetch) {
  if (!Number.isSafeInteger(adapterId) || adapterId < 0) throw new Error('LoRA adapter id must be a non-negative integer');
  if (scale !== 0 && scale !== 1) throw new Error('Paired benchmark LoRA scale must be 0 or 1');
  const response = await fetchImpl(controlUrl, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify([{ id: adapterId, scale }]), signal: AbortSignal.timeout(15000),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.success !== true) throw new Error(`LoRA scale update failed (HTTP ${response.status})`);
}

async function inspectLoraAdapter(controlUrl, adapterId) {
  const response = await fetch(controlUrl, { signal: AbortSignal.timeout(15000) });
  const adapters = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(adapters)) throw new Error(`LoRA adapter listing failed (HTTP ${response.status})`);
  const adapter = adapters.find(entry => entry?.id === adapterId);
  if (!adapter || typeof adapter.path !== 'string') throw new Error(`LoRA adapter id ${adapterId} is not loaded`);
  return { id: adapter.id, path: adapter.path, initial_scale: adapter.scale };
}

function argsFrom(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith('--')) throw new Error(`Unexpected argument: ${key}`);
    if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`Missing value for ${key}`);
    args[key.slice(2)] = argv[++i];
  }
  return args;
}

export async function runBenchmark({ baseUrl, v7Url, output, datasetPath = DATASET_PATH, baseModel = 'qwen2.5-1.5b-instruct', v7Model = 'ethics-footprint-v7', baseApiKey = '', v7ApiKey = '', loraControlUrl, loraAdapterId, baseGgufPath, adapterPath, serverVersion }) {
  const datasetBytes = await readFile(datasetPath);
  const dataset = JSON.parse(datasetBytes.toString('utf8'));
  const baseEndpoint = endpoint(baseUrl, 'base-url');
  const v7Endpoint = endpoint(v7Url, 'v7-url');
  const controlEndpoint = loraControlUrl ? localControlEndpoint(loraControlUrl) : null;
  if ((controlEndpoint === null) !== (loraAdapterId === undefined)) throw new Error('lora-control-url and lora-id must be supplied together');
  if (controlEndpoint && baseEndpoint !== v7Endpoint) throw new Error('Per-request LoRA control requires identical base and V7 endpoint URLs');
  let runtimeArtifacts;
  if (controlEndpoint) {
    if (!baseGgufPath || !adapterPath) throw new Error('Paired LoRA control requires --base-gguf and --adapter paths for artifact hashing');
    const loadedAdapter = await inspectLoraAdapter(controlEndpoint, loraAdapterId);
    if (resolve(loadedAdapter.path) !== resolve(adapterPath)) throw new Error('Loaded LoRA path does not match --adapter');
    runtimeArtifacts = {
      base_gguf_path: resolve(baseGgufPath),
      base_gguf_sha256: sha256(await readFile(baseGgufPath)),
      v7_base_gguf_path: resolve(baseGgufPath),
      v7_base_gguf_sha256: sha256(await readFile(baseGgufPath)),
      v7_converted_lora_path: resolve(adapterPath),
      v7_converted_lora_sha256: sha256(await readFile(adapterPath)),
      loaded_lora_adapter: loadedAdapter,
    };
  }
  const promptHash = sha256(JSON.stringify(dataset.cases.map(item => ({ id: item.id, prompt: item.prompt }))));
  for (const item of dataset.cases) {
    const computed = referenceValue(item.reference);
    const allowance = Math.max(1e-12, Math.abs(computed) * 1e-12);
    if (Math.abs(computed - item.reference.answer) > allowance) throw new Error(`Incorrect stored reference for ${item.id}`);
  }
  const baseRows = [], v7Rows = [];
  for (const item of dataset.cases) {
    if (controlEndpoint) await setLoraScale(controlEndpoint, loraAdapterId, 0);
    const base = await infer(baseEndpoint, baseModel, baseApiKey, item.prompt);
    if (controlEndpoint) await setLoraScale(controlEndpoint, loraAdapterId, 1);
    const v7 = await infer(v7Endpoint, v7Model, v7ApiKey, item.prompt);
    baseRows.push({ ...scoreAnswer(item, base.text), raw: base.text, latency_ms: base.latency_ms, completion_tokens: base.completion_tokens });
    v7Rows.push({ ...scoreAnswer(item, v7.text), raw: v7.text, latency_ms: v7.latency_ms, completion_tokens: v7.completion_tokens });
  }
  const result = {
    dataset: dataset.name, dataset_sha256: sha256NormalizedText(datasetBytes), prompt_sha256: promptHash,
    model_pairing: {
      base: baseModel, v7: v7Model,
      ...(controlEndpoint ? { lora_control: { endpoint: controlEndpoint, adapter_id: loraAdapterId, base_scale: 0, v7_scale: 1, applied_before_each_request: true }, runtime_artifacts: runtimeArtifacts } : {}),
      ...(serverVersion ? { server_version: serverVersion } : {}),
      same_prompt_order: true, same_system_prompt: true, temperature: 0, seed: 0,
    },
    counts: { cases: dataset.cases.length, categories: [...new Set(dataset.cases.map(item => item.category))].length },
    base: { summary: summarize(dataset.cases, baseRows), cases: baseRows },
    v7: { summary: summarize(dataset.cases, v7Rows), cases: v7Rows },
  };
  await writeFile(resolve(output), `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = argsFrom(process.argv.slice(2));
    if (!args['base-url'] || !args['v7-url'] || !args.output) {
      throw new Error('Usage: node scripts/engineering-independent-benchmark.mjs --base-url URL --v7-url URL --output NEW_FILE.json [--dataset PATH] [--base-model NAME] [--v7-model NAME] [--lora-control-url LOCAL_URL --lora-id ID --base-gguf PATH --adapter PATH --server-version VERSION]');
    }
    const result = await runBenchmark({
      baseUrl: args['base-url'], v7Url: args['v7-url'], output: args.output,
      datasetPath: args.dataset,
      baseModel: args['base-model'], v7Model: args['v7-model'],
      loraControlUrl: args['lora-control-url'], loraAdapterId: args['lora-id'] === undefined ? undefined : Number(args['lora-id']),
      baseGgufPath: args['base-gguf'], adapterPath: args.adapter,
      serverVersion: args['server-version'],
      baseApiKey: process.env.ENGINEERING_BASE_API_KEY || '', v7ApiKey: process.env.ENGINEERING_V7_API_KEY || '',
    });
    console.log(JSON.stringify({ output: resolve(args.output), dataset_sha256: result.dataset_sha256,
      prompt_sha256: result.prompt_sha256, base: result.base.summary, v7: result.v7.summary,
      lora_control: result.model_pairing.lora_control ?? null }, null, 2));
  } catch (error) {
    console.error(error?.message ?? String(error));
    process.exitCode = 1;
  }
}
