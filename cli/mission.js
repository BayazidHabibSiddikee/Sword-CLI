/**
 * cli/mission.js — Persistent Mission / Task object (Phase 2).
 *
 * A Mission is a structured unit of work that:
 *  - has a clear objective and optional constraints
 *  - tracks its own status lifecycle: pending → active → paused → done | failed | cancelled
 *  - stores artifacts (file paths the mission produced or modified)
 *  - records decisions (key choices made during execution, with rationale)
 *  - preserves tool events (name, args summary, result summary, timestamp)
 *  - has completion criteria so the agent knows when it is done
 *  - can be paused and resumed without losing context
 *  - can be exported to Markdown or JSON for review and handoff
 *
 * Storage: .sword/missions/<id>.json  (mode 0o600, atomic write)
 * Index:   .sword/missions/index.json (maps id → { title, status, updatedAt })
 *
 * USAGE
 * ─────
 * import { Mission, listMissions, loadMission, deleteMission } from './mission.js';
 *
 * const m = new Mission({ cwd, title: 'Audit med.com.bd', mode: 'security' });
 * await m.save();
 *
 * m.addEvent({ tool: 'web_search', summary: 'searched for subdomains', ok: true });
 * m.addDecision({ text: 'Target confirmed in scope', rationale: 'owner confirmed' });
 * m.addArtifact('report.md');
 * m.setStatus('active');
 * await m.save();
 *
 * const loaded = await loadMission(cwd, m.id);
 * const md = loaded.toMarkdown();
 */

import { readFile, writeFile, mkdir, rename, lstat, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export const MISSION_STATUSES = /** @type {const} */ ([
  'pending', 'active', 'paused', 'done', 'failed', 'cancelled',
]);

export const MISSION_MODES = /** @type {const} */ ([
  'dev', 'security', 'sysadmin', 'embedded', 'robotics', 'design', 'iot', 'marketing-video', 'general',
]);

const MISSIONS_DIR = '.sword/missions';
const INDEX_FILE   = 'index.json';
const MAX_EVENTS   = 500;   // ring-buffer — oldest events are dropped beyond this
const MAX_SIZE     = 2 * 1024 * 1024; // 2 MB per mission file

function missionsDir(cwd) {
  return join(resolve(cwd), MISSIONS_DIR);
}

function missionPath(cwd, id) {
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(id)) throw new Error(`Invalid mission id: ${id}`);
  return join(missionsDir(cwd), `${id}.json`);
}

async function atomicWrite(path, data) {
  const temp = `${path}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temp, JSON.stringify(data, null, 2), { mode: 0o600 });
  await rename(temp, path);
}

export class Mission {
  /**
   * @param {{
   *   cwd: string,
   *   title: string,
   *   objective?: string,
   *   mode?: string,
   *   constraints?: string[],
   *   completionCriteria?: string[],
   *   engagementScope?: { targets?: string[], excludes?: string[], authRef?: string },
   *   id?: string,
   *   status?: string,
   *   createdAt?: string,
   *   updatedAt?: string,
   *   artifacts?: string[],
   *   decisions?: object[],
   *   events?: object[],
   *   findings?: object[],
   *   notes?: string,
   * }} opts
   */
  constructor(opts) {
    if (!opts?.cwd) throw new Error('Mission requires cwd');
    if (!opts?.title?.trim()) throw new Error('Mission requires title');
    this.cwd         = resolve(opts.cwd);
    this.id          = opts.id ?? `m-${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    this.title       = opts.title.trim();
    this.objective   = opts.objective ?? '';
    this.mode        = MISSION_MODES.includes(opts.mode) ? opts.mode : 'general';
    this.constraints = Array.isArray(opts.constraints) ? [...opts.constraints] : [];
    this.completionCriteria = Array.isArray(opts.completionCriteria) ? [...opts.completionCriteria] : [];
    this.engagementScope = opts.engagementScope ?? null;
    this.status      = MISSION_STATUSES.includes(opts.status) ? opts.status : 'pending';
    this.createdAt   = opts.createdAt ?? new Date().toISOString();
    this.updatedAt   = opts.updatedAt ?? this.createdAt;
    this.artifacts   = Array.isArray(opts.artifacts) ? [...opts.artifacts] : [];
    this.decisions   = Array.isArray(opts.decisions) ? [...opts.decisions] : [];
    this.events      = Array.isArray(opts.events) ? [...opts.events] : [];
    this.findings    = Array.isArray(opts.findings) ? [...opts.findings] : [];
    this.notes       = typeof opts.notes === 'string' ? opts.notes : '';
  }

  // ── Mutators ───────────────────────────────────────────────────────────────

  setStatus(status) {
    if (!MISSION_STATUSES.includes(status)) throw new Error(`Unknown status: ${status}`);
    this.status = status;
    this.updatedAt = new Date().toISOString();
    return this;
  }

  /**
   * Record a tool execution event.
   * @param {{ tool: string, summary: string, ok: boolean, durationMs?: number }} event
   */
  addEvent(event) {
    this.events.push({
      tool: String(event.tool ?? ''),
      summary: String(event.summary ?? '').slice(0, 300),
      ok: Boolean(event.ok),
      durationMs: typeof event.durationMs === 'number' ? event.durationMs : null,
      at: new Date().toISOString(),
    });
    // Ring-buffer: keep only the most recent MAX_EVENTS entries
    if (this.events.length > MAX_EVENTS) {
      this.events = this.events.slice(-MAX_EVENTS);
    }
    this.updatedAt = new Date().toISOString();
    return this;
  }

  /**
   * Record a key decision made during the mission.
   * @param {{ text: string, rationale?: string, by?: string }} decision
   */
  addDecision(decision) {
    this.decisions.push({
      text: String(decision.text ?? '').slice(0, 500),
      rationale: String(decision.rationale ?? '').slice(0, 500),
      by: String(decision.by ?? 'agent'),
      at: new Date().toISOString(),
    });
    this.updatedAt = new Date().toISOString();
    return this;
  }

  /**
   * Record a file artifact produced or significantly modified by this mission.
   * @param {string} path — absolute or relative-to-cwd path
   */
  addArtifact(path) {
    const p = String(path ?? '').trim();
    if (p && !this.artifacts.includes(p)) {
      this.artifacts.push(p);
      this.updatedAt = new Date().toISOString();
    }
    return this;
  }

  /**
   * Record a security/audit finding. Follows the same schema as FindingsStore.
   * @param {{ title: string, severity: string, description: string, evidence?: string, target?: string }} finding
   */
  addFinding(finding) {
    this.findings.push({
      id: `f-${randomUUID().slice(0, 8)}`,
      title: String(finding.title ?? '').slice(0, 200),
      severity: String(finding.severity ?? 'info'),
      description: String(finding.description ?? '').slice(0, 1000),
      evidence: String(finding.evidence ?? '').slice(0, 500),
      target: String(finding.target ?? ''),
      at: new Date().toISOString(),
      status: 'open',
    });
    this.updatedAt = new Date().toISOString();
    return this;
  }

  setNotes(text) {
    this.notes = String(text ?? '').slice(0, 10000);
    this.updatedAt = new Date().toISOString();
    return this;
  }

  // ── Persistence ────────────────────────────────────────────────────────────

  toJSON() {
    return {
      id: this.id, title: this.title, objective: this.objective,
      mode: this.mode, status: this.status,
      constraints: this.constraints, completionCriteria: this.completionCriteria,
      engagementScope: this.engagementScope,
      createdAt: this.createdAt, updatedAt: this.updatedAt,
      artifacts: this.artifacts, decisions: this.decisions,
      events: this.events, findings: this.findings, notes: this.notes,
    };
  }

  async save() {
    const dir = missionsDir(this.cwd);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const data = this.toJSON();
    const serialized = JSON.stringify(data, null, 2);
    if (serialized.length > MAX_SIZE) throw new Error(`Mission ${this.id} exceeds 2 MB size limit`);
    await atomicWrite(missionPath(this.cwd, this.id), data);
    await updateIndex(this.cwd, this);
    return this;
  }

  // ── Export ─────────────────────────────────────────────────────────────────

  toMarkdown() {
    const lines = [
      `# Mission: ${this.title}`,
      ``,
      `**ID:** ${this.id}  **Mode:** ${this.mode}  **Status:** ${this.status}`,
      `**Created:** ${this.createdAt}  **Updated:** ${this.updatedAt}`,
      ``,
    ];
    if (this.objective) {
      lines.push(`## Objective`, ``, this.objective, ``);
    }
    if (this.constraints.length) {
      lines.push(`## Constraints`, ``);
      for (const c of this.constraints) lines.push(`- ${c}`);
      lines.push(``);
    }
    if (this.completionCriteria.length) {
      lines.push(`## Completion Criteria`, ``);
      for (const c of this.completionCriteria) lines.push(`- [ ] ${c}`);
      lines.push(``);
    }
    if (this.engagementScope) {
      lines.push(`## Engagement Scope`, ``);
      if (this.engagementScope.authRef) lines.push(`**Authorization:** ${this.engagementScope.authRef}`);
      if (this.engagementScope.targets?.length) lines.push(`**Targets:** ${this.engagementScope.targets.join(', ')}`);
      if (this.engagementScope.excludes?.length) lines.push(`**Excluded:** ${this.engagementScope.excludes.join(', ')}`);
      lines.push(``);
    }
    if (this.findings.length) {
      lines.push(`## Findings (${this.findings.length})`, ``);
      for (const f of this.findings) {
        lines.push(`### [${f.severity.toUpperCase()}] ${f.title}`);
        lines.push(`*${f.at}* — target: ${f.target || 'n/a'}  status: ${f.status}`);
        lines.push(``, f.description);
        if (f.evidence) lines.push(``, `**Evidence:** ${f.evidence}`);
        lines.push(``);
      }
    }
    if (this.artifacts.length) {
      lines.push(`## Artifacts`, ``);
      for (const a of this.artifacts) lines.push(`- \`${a}\``);
      lines.push(``);
    }
    if (this.decisions.length) {
      lines.push(`## Decisions`, ``);
      for (const d of this.decisions) {
        lines.push(`- **${d.text}**`);
        if (d.rationale) lines.push(`  *${d.rationale}*`);
      }
      lines.push(``);
    }
    if (this.events.length) {
      lines.push(`## Tool Events (${this.events.length})`, ``);
      lines.push(`| Tool | OK | Duration | Summary |`);
      lines.push(`|---|---|---|---|`);
      for (const e of this.events.slice(-50)) {  // last 50 in report
        const ms = e.durationMs != null ? `${e.durationMs}ms` : '-';
        lines.push(`| ${e.tool} | ${e.ok ? '✓' : '✗'} | ${ms} | ${e.summary} |`);
      }
      lines.push(``);
    }
    if (this.notes) {
      lines.push(`## Notes`, ``, this.notes, ``);
    }
    return lines.join('\n');
  }
}

// ── Index helpers ──────────────────────────────────────────────────────────────

async function readIndex(cwd) {
  const path = join(missionsDir(cwd), INDEX_FILE);
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return {}; }
}

async function updateIndex(cwd, mission) {
  const index = await readIndex(cwd);
  index[mission.id] = {
    title: mission.title,
    mode: mission.mode,
    status: mission.status,
    createdAt: mission.createdAt,
    updatedAt: mission.updatedAt,
  };
  await atomicWrite(join(missionsDir(cwd), INDEX_FILE), index);
}

// ── Public API ─────────────────────────────────────────────────────────────────

/**
 * List all missions in the project. Returns index entries sorted by updatedAt desc.
 * @param {string} cwd
 * @returns {Promise<Array<{ id: string, title: string, mode: string, status: string, createdAt: string, updatedAt: string }>>}
 */
export async function listMissions(cwd) {
  const index = await readIndex(cwd);
  return Object.entries(index)
    .map(([id, meta]) => ({ id, ...meta }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * Load a mission by id. Throws if not found.
 * @param {string} cwd
 * @param {string} id
 */
export async function loadMission(cwd, id) {
  const path = missionPath(cwd, id);
  let raw;
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_SIZE) throw new Error('Unsafe mission file');
    raw = JSON.parse(await readFile(path, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error(`Mission not found: ${id}`);
    throw e;
  }
  return new Mission({ ...raw, cwd });
}

/**
 * Delete a mission and remove it from the index.
 * @param {string} cwd
 * @param {string} id
 */
export async function deleteMission(cwd, id) {
  const path = missionPath(cwd, id);
  try { await rm(path, { force: true }); } catch { /* already gone */ }
  const index = await readIndex(cwd);
  delete index[id];
  await atomicWrite(join(missionsDir(cwd), INDEX_FILE), index);
}

/**
 * Find missions by status.
 * @param {string} cwd
 * @param {string} status
 */
export async function findMissionsByStatus(cwd, status) {
  const all = await listMissions(cwd);
  return all.filter(m => m.status === status);
}
