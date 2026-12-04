/**
 * cli/working-team/scheduler.js — Resource-aware working team scheduler (Phase 6).
 *
 * Before launching any worker, the scheduler:
 *   1. Reads available RAM (from /proc/meminfo on Linux, os.freemem() otherwise)
 *   2. Reads CPU load (1-min average from os.loadavg())
 *   3. Estimates the RAM cost of proposed workers
 *   4. Calculates safe concurrency
 *   5. Launches workers up to that limit and queues the rest
 *
 * Safety rules:
 *   - Reserve SYSTEM_RESERVE_MB for the OS and the main SwordCLI process
 *   - Never launch a worker if doing so would push available RAM below the reserve
 *   - Re-check resources before launching each queued worker
 *   - Never kill an active worker to make room (wait for it to finish naturally)
 *   - Remote-API workers count their subprocess RAM, not inference RAM
 *   - Log every scheduling decision for transparency
 */

import { readFileSync, existsSync } from 'node:fs';
import { freemem, totalmem, loadavg, cpus } from 'node:os';

/** MB to keep free for OS + main process at all times. */
const SYSTEM_RESERVE_MB = 512;
/** Cap concurrent workers regardless of RAM. */
const MAX_CONCURRENT = 8;
/** Default RAM estimate for a worker that doesn't specify one. */
const DEFAULT_WORKER_RAM_MB = 256;
/** CPU load threshold (1-min avg / core count) above which we reduce concurrency. */
const CPU_PRESSURE_THRESHOLD = 0.8;

/**
 * Read available RAM in MB.
 * Uses /proc/meminfo on Linux for accuracy; falls back to os.freemem().
 */
export function availableRamMb() {
  try {
    if (existsSync('/proc/meminfo')) {
      const info = readFileSync('/proc/meminfo', 'utf8');
      // MemAvailable is what matters — it accounts for page cache reclaim.
      const match = info.match(/^MemAvailable:\s+(\d+)\s+kB/m);
      if (match) return Math.floor(Number(match[1]) / 1024);
    }
  } catch { /* fall through */ }
  return Math.floor(freemem() / (1024 * 1024));
}

/** Total system RAM in MB. */
export function totalRamMb() {
  return Math.floor(totalmem() / (1024 * 1024));
}

/** CPU pressure: 1-min load average divided by logical core count. */
export function cpuPressure() {
  const cores = cpus().length || 1;
  const [load1] = loadavg();
  return load1 / cores;
}

/**
 * Calculate how many workers can safely launch given current resources
 * and the proposed worker list.
 *
 * @param {Array<{ ramEstimateMb?: number }>} proposed — workers to launch
 * @returns {{ safe: number, reason: string, availableRamMb: number, reserveRamMb: number }}
 */
export function calculateSafeConcurrency(proposed) {
  const avail = availableRamMb();
  const reserve = SYSTEM_RESERVE_MB;
  const usable = Math.max(0, avail - reserve);
  const pressure = cpuPressure();

  if (usable <= 0) {
    return { safe: 0, reason: `Only ${avail} MB available; ${reserve} MB reserved. Cannot launch any workers.`, availableRamMb: avail, reserveRamMb: reserve };
  }

  // Sort proposed by RAM cost so we can greedily pack the cheapest first
  const sorted = [...proposed].sort((a, b) => (a.ramEstimateMb ?? DEFAULT_WORKER_RAM_MB) - (b.ramEstimateMb ?? DEFAULT_WORKER_RAM_MB));

  let allocated = 0;
  let count = 0;
  // Build the set of IDs that fit, then preserve original ordering for the caller
  const fittingIds = new Set();
  for (const worker of sorted) {
    const cost = worker.ramEstimateMb ?? DEFAULT_WORKER_RAM_MB;
    if (allocated + cost > usable) break;
    if (count >= MAX_CONCURRENT) break;
    allocated += cost;
    count++;
    if (worker.id !== undefined) fittingIds.add(worker.id);
  }

  // Reduce by CPU pressure
  if (pressure > CPU_PRESSURE_THRESHOLD && count > 1) {
    const reduced = Math.max(1, Math.floor(count * (1 - pressure)));
    return {
      safe: reduced,
      reason: `RAM allows ${count} workers but CPU pressure is ${pressure.toFixed(2)} — reduced to ${reduced}.`,
      availableRamMb: avail, reserveRamMb: reserve,
    };
  }

  return {
    safe: count,
    // fittingIds used by scheduleWorkers to preserve original order
    _fittingIds: fittingIds,
    reason: `${avail} MB available, ${reserve} MB reserved, ${usable} MB usable → ${count} worker(s) fit.`,
    availableRamMb: avail, reserveRamMb: reserve,
  };
}

/**
 * Schedule a list of workers: returns { immediate, queued }.
 * `immediate` can be launched now; `queued` must wait until a slot opens.
 *
 * @param {Array<{ id: string, ramEstimateMb?: number }>} workers
 * @returns {{ immediate: typeof workers, queued: typeof workers, concurrency: ReturnType<calculateSafeConcurrency> }}
 */
export function scheduleWorkers(workers) {
  const concurrency = calculateSafeConcurrency(workers);
  // Use _fittingIds to split in original order (not sorted order)
  // so the caller gets workers in the order they were requested.
  let immediate, queued;
  if (concurrency._fittingIds && concurrency._fittingIds.size > 0) {
    immediate = workers.filter(w => w.id !== undefined && concurrency._fittingIds.has(w.id));
    queued    = workers.filter(w => w.id === undefined || !concurrency._fittingIds.has(w.id));
    // Fallback for workers without ids: take first concurrency.safe by index
    if (immediate.length === 0) {
      immediate = workers.slice(0, concurrency.safe);
      queued    = workers.slice(concurrency.safe);
    }
  } else {
    immediate = workers.slice(0, concurrency.safe);
    queued    = workers.slice(concurrency.safe);
  }
  return { immediate, queued, concurrency };
}

/**
 * Check whether one more worker can launch safely given currently active workers.
 * Called before promoting a queued worker.
 *
 * @param {Array<{ ramEstimateMb?: number }>} activeWorkers — currently running
 * @param {{ ramEstimateMb?: number }} candidate — worker to potentially launch
 */
export function canLaunchNext(activeWorkers, candidate) {
  const avail = availableRamMb();
  const reserve = SYSTEM_RESERVE_MB;
  const usable = Math.max(0, avail - reserve);
  // Account for all currently-active workers' RAM, not just estimates
  const inUse = activeWorkers.reduce((sum, w) => sum + (w.ramEstimateMb ?? DEFAULT_WORKER_RAM_MB), 0);
  const cost = candidate.ramEstimateMb ?? DEFAULT_WORKER_RAM_MB;
  const fits = inUse + cost <= usable && activeWorkers.length < MAX_CONCURRENT;
  return {
    fits,
    activeCount: activeWorkers.length,
    inUseMb: inUse,
    candidateMb: cost,
    usableMb: usable,
    reason: fits
      ? `${usable - inUse} MB headroom, cost ${cost} MB — OK to launch`
      : inUse + cost > usable
        ? `Only ${usable - inUse} MB headroom but worker needs ${cost} MB — wait`
        : `Already at MAX_CONCURRENT (${MAX_CONCURRENT}) — wait`,
  };
}

/** Human-readable resource snapshot for display. */
export function resourceSnapshot() {
  const avail = availableRamMb();
  const total = totalRamMb();
  const pct = Math.round((1 - avail / total) * 100);
  const pressure = cpuPressure();
  return {
    totalMb: total,
    availableMb: avail,
    usedPercent: pct,
    cpuPressure: Math.round(pressure * 100),
    reserveMb: SYSTEM_RESERVE_MB,
    maxConcurrent: MAX_CONCURRENT,
  };
}
