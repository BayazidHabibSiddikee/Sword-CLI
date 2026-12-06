/**
 * cli/engagement.js — Security Engagement Manager (Phase 3).
 *
 * An Engagement is a Mission sub-type for authorized security work. It adds:
 *  - explicit target scope (allowlist of IPs, CIDRs, domains, URLs)
 *  - exclusions (systems off-limits even inside the scope)
 *  - authorization reference (email, ticket, written permission doc)
 *  - permitted techniques (passive, active, intrusive — escalates with approval)
 *  - rate limits for active scanning
 *  - time window (start/end UTC)
 *  - emergency stop flag
 *
 * SCOPE ENFORCEMENT
 * ─────────────────
 * checkScope(engagement, target) is the enforcement boundary. It must be
 * called by tool adapters (nmap, ffuf, ZAP, etc.) BEFORE execution.
 * A prompt or persona can NEVER grant scope. The check lives in code.
 *
 * USAGE
 * ─────
 * import { Engagement, checkScope, loadEngagement, listEngagements } from './engagement.js';
 *
 * const eng = new Engagement({
 *   cwd,
 *   title: 'Web audit med.com.bd',
 *   authRef: 'email-2026-12-01-owner-approval',
 *   targets: ['med.com.bd', '203.0.113.0/24'],
 *   excludes: ['admin.med.com.bd'],
 *   permittedTechniques: ['passive', 'active'],
 * });
 * await eng.save();
 *
 * const { allowed, reason } = checkScope(eng, 'med.com.bd');
 * if (!allowed) throw new Error(`Out of scope: ${reason}`);
 */

import { Mission, MISSION_STATUSES } from './mission.js';
import { loadMission, deleteMission, listMissions } from './mission.js';
import { resolve } from 'node:path';

export const TECHNIQUES = /** @type {const} */ ([
  'passive',    // DNS, whois, certificate inspection — no packets sent to target
  'active',     // port scanning, banner grabbing — packets sent, non-intrusive
  'intrusive',  // vulnerability scanning, fuzzing, exploitation lab
]);

/** Parse a CIDR like 192.168.1.0/24 into { base, mask }. Pure; no network I/O. */
function parseCidr(cidr) {
  const [ip, bits] = cidr.split('/');
  if (!ip || bits === undefined) return null;
  if (!/^\d+$/.test(bits) || !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip)) return null;
  const maskBits = Number(bits);
  if (!Number.isInteger(maskBits) || maskBits < 0 || maskBits > 32) return null;
  const octets = ip.split('.').map(Number);
  if (octets.length !== 4 || octets.some(o => !Number.isInteger(o) || o < 0 || o > 255)) return null;
  const base = (octets[0] << 24 | octets[1] << 16 | octets[2] << 8 | octets[3]) >>> 0;
  const mask = maskBits === 0 ? 0 : (0xffffffff << (32 - maskBits)) >>> 0;
  return { base: base & mask, mask };
}

/** True when an IPv4 address string falls within a CIDR range. */
function ipInCidr(ip, cidr) {
  const range = parseCidr(cidr);
  if (!range) return false;
  if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip)) return false;
  const octets = ip.split('.').map(Number);
  if (octets.length !== 4 || octets.some(o => !Number.isInteger(o) || o < 0 || o > 255)) return false;
  const addr = (octets[0] << 24 | octets[1] << 16 | octets[2] << 8 | octets[3]) >>> 0;
  return (addr & range.mask) === range.base;
}

/** Normalise a target string for scope matching (strip scheme, strip trailing dot/slash). */
function isCidrTarget(value) {
  const raw = String(value ?? '').trim();
  return !/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) && raw.includes('/');
}

function normaliseTarget(t) {
  const raw = String(t ?? '').trim();
  if (!raw) return '';
  try {
    const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'https://' + raw;
    const url = new URL(candidate);
    if (url.username || url.password) return '';
    return url.hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return raw.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').replace(/\.$/, '').toLowerCase();
  }
}

/**
 * Check whether a target is within engagement scope and not excluded.
 *
 * @param {Engagement} engagement
 * @param {string} target — hostname, IP, URL, or CIDR
 * @returns {{ allowed: boolean, reason: string }}
 */
export function checkScope(engagement, target, technique = 'passive') {
  if (!engagement?.authRef || !String(engagement.authRef).trim()) return { allowed: false, reason: 'Authorization reference is missing from this engagement' };
  if (!Array.isArray(engagement.targets) || engagement.targets.length === 0) return { allowed: false, reason: 'Engagement has no allowlisted targets' };
  if (!TECHNIQUES.includes(technique) || !engagement.permittedTechniques?.includes(technique)) return { allowed: false, reason: 'Requested technique is not permitted by this engagement' };
  if (engagement.emergencyStop) {
    return { allowed: false, reason: 'Emergency stop is active on this engagement' };
  }
  if (engagement.status === 'cancelled' || engagement.status === 'done') {
    return { allowed: false, reason: `Engagement is ${engagement.status}` };
  }

  // Check time window
  const now = Date.now();
  if (engagement.windowStart && now < new Date(engagement.windowStart).getTime()) {
    return { allowed: false, reason: `Engagement window has not started yet (${engagement.windowStart})` };
  }
  if (engagement.windowEnd && now > new Date(engagement.windowEnd).getTime()) {
    return { allowed: false, reason: `Engagement window has expired (${engagement.windowEnd})` };
  }

  const norm = normaliseTarget(target);
  if (!norm) return { allowed: false, reason: 'Target is empty or invalid' };
  for (const [label, value] of [['start', engagement.windowStart], ['end', engagement.windowEnd]]) {
    if (value && !Number.isFinite(new Date(value).getTime())) return { allowed: false, reason: 'Engagement window ' + label + ' is invalid' };
  }

  // Check exclusions first (deny overrides allow)
  for (const ex of engagement.excludes ?? []) {
    const isCidrEntry = isCidrTarget(ex);
    if (isCidrEntry) {
      if (ipInCidr(norm, ex)) return { allowed: false, reason: `${target} falls within excluded range ${ex}` };
      continue;
    }
    const normEx = normaliseTarget(ex);
    if (normEx && (norm === normEx || norm.endsWith(`.${normEx}`))) {
      return { allowed: false, reason: `${target} is explicitly excluded from this engagement` };
    }
  }

  // Check allowlist
  for (const t of engagement.targets ?? []) {
    const isCidrEntry = isCidrTarget(t);
    if (isCidrEntry) {
      if (ipInCidr(norm, t)) return { allowed: true, reason: `${target} is in scope (within CIDR ${t})` };
      continue;
    }
    const normT = normaliseTarget(t);
    if (normT && (norm === normT || norm.endsWith(`.${normT}`))) {
      return { allowed: true, reason: `${target} is in scope (matches ${t})` };
    }
  }

  return { allowed: false, reason: `${target} is not in the engagement target list` };
}

/**
 * Engagement extends Mission with security-specific fields.
 */
export class Engagement extends Mission {
  constructor(opts) {
    super({ ...opts, mode: 'security' });
    this.authRef            = String(opts.authRef ?? '').trim();
    this.targets            = Array.isArray(opts.targets) ? [...opts.targets] : [];
    this.excludes           = Array.isArray(opts.excludes) ? [...opts.excludes] : [];
    this.permittedTechniques = Array.isArray(opts.permittedTechniques)
      ? opts.permittedTechniques.filter(t => TECHNIQUES.includes(t))
      : ['passive'];
    this.rateLimitRps       = typeof opts.rateLimitRps === 'number' ? opts.rateLimitRps : 10;
    this.windowStart        = opts.windowStart ?? null;
    this.windowEnd          = opts.windowEnd ?? null;
    this.emergencyStop      = Boolean(opts.emergencyStop);
    this.engagementScope = {
      targets: this.targets,
      excludes: this.excludes,
      authRef: this.authRef,
    };
  }

  /** True when this target is in scope. Shorthand for checkScope(this, target).allowed. */
  inScope(target, technique = 'passive') {
    return checkScope(this, target, technique).allowed;
  }

  /** Activate the emergency stop. Saves immediately. */
  async stopNow() {
    this.emergencyStop = true;
    this.setStatus('paused');
    await this.save();
    return this;
  }

  toJSON() {
    return {
      ...super.toJSON(),
      authRef: this.authRef,
      targets: this.targets,
      excludes: this.excludes,
      permittedTechniques: this.permittedTechniques,
      rateLimitRps: this.rateLimitRps,
      windowStart: this.windowStart,
      windowEnd: this.windowEnd,
      emergencyStop: this.emergencyStop,
    };
  }
}

/** Load all missions and return only those with mode=security. */
export async function listEngagements(cwd) {
  const all = await listMissions(cwd);
  return all.filter(m => m.mode === 'security');
}

/** Load an engagement by id. Wraps loadMission with Engagement constructor. */
export async function loadEngagement(cwd, id) {
  // Read the raw file directly so Engagement-specific fields (authRef, targets, etc.)
  // are preserved — loadMission returns a Mission instance whose toJSON() omits them.
  const { readFile, lstat } = await import('node:fs/promises');
  const { join, resolve: res } = await import('node:path');
  const path = join(res(cwd), '.sword', 'missions', `${id}.json`);
  let raw;
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024) throw new Error('Unsafe mission file');
    raw = JSON.parse(await readFile(path, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error(`Mission not found: ${id}`);
    throw e;
  }
  if (raw.mode !== 'security') throw new Error(`Mission ${id} is not a security engagement (mode: ${raw.mode})`);
  return new Engagement({ ...raw, cwd });
}
