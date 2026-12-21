// cli/persona-router.js — Auto-select the best persona(s) for a task based on skill domains.
//
// Maps incoming task text → skill domains → personas. Used for:
//   - --persona auto (pick one best-fit persona at startup)
//   - /team auto <task> (spawn a team of relevant personas for the project)

import { KNOWN_PERSONAS, PERSONA_MODULE_MAP } from './prompts.js';

// ── Persona → skill domains they cover ─────────────────────────────────────────
// Each persona lists the domains it is competent in. A task matching any of
// these domains is a candidate for that persona.
export const PERSONA_DOMAINS = {
  bayazid: ['pentest', 'electrical', 'mechanical', 'firmware', 'cad', 'security', 'audit'],
  preta: ['research', 'general', 'knowledge', 'philosophy'],
  shafiqul: ['general', 'data', 'vector'],
  himel: ['general'],
  sarim: ['general'],
  selim: ['general', 'design'],
  rishad: ['coding', 'systems', 'software', 'refactor'],
  mohammad: ['general', 'economics'],
  apurbo: ['general', 'creative'],
  kiam: ['general', 'wisdom', 'philosophy'],
  sabbir: ['general', 'computing'],
  salif: ['general', 'computing', 'software'],
  ratul: ['general', 'systems'],
  abdullah: ['general', 'research'],
  limon: ['general', 'computing'],
};

// ── Task keyword → domain mapping ─────────────────────────────────────────────
// Keywords (lowercase, substring match) that imply a domain. Order matters:
// more specific domains listed first so they win on ties.
export const TASK_DOMAIN_KEYWORDS = {
  pentest: ['pentest', 'penetration', 'recon', 'scan', 'vulnerab', 'exploit', 'hack', 'security', 'audit', 'nmap', 'metasploit', 'red team'],
  electrical: ['circuit', 'pcb', 'kicad', 'voltage', 'current', 'electrical', 'power', 'spice', 'schematic', 'kicad', 'gerber'],
  mechanical: ['cad', 'freecad', 'kinematic', 'mechanism', 'stress', 'strain', 'mechanical', 'motor', 'gear', 'urdf', 'dh ', 'denavit'],
  firmware: ['stm32', 'esp32', 'firmware', 'embedded', 'microcontroller', 'pwm', 'uart', 'gpio', 'register', 'bootloader'],
  cad: ['kicad', 'freecad', 'pcb', 'schematic', 'gerber', 'step', '3d model', 'bom', 'drc', 'erc'],
  coding: ['code', 'program', 'script', 'function', 'bug', 'refactor', 'software', 'api', 'javascript', 'python', 'node'],
};

// ── Score a task against all domains ──────────────────────────────────────────

export function scoreDomains(task) {
  const lower = String(task ?? '').toLowerCase();
  const scores = {};
  for (const [domain, keywords] of Object.entries(TASK_DOMAIN_KEYWORDS)) {
    let score = 0;
    for (const kw of keywords) {
      if (lower.includes(kw.toLowerCase())) score += 1;
    }
    if (score > 0) scores[domain] = score;
  }
  return scores;
}

/** Return domains sorted by score (desc), then name (asc). */
export function rankedDomains(task) {
  const scores = scoreDomains(task);
  return Object.entries(scores)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([domain]) => domain);
}

/** Return personas that cover at least one of the given domains. */
export function personasForDomains(domains) {
  const domSet = new Set(domains);
  return KNOWN_PERSONAS.filter(p => {
    const pd = PERSONA_DOMAINS[p] || [];
    return pd.some(d => domSet.has(d));
  });
}

/**
 * Auto-select the single best persona for a task.
 * Returns { persona, domain, reason } or { persona: null, ... } if no match.
 */
export function selectPersona(task) {
  const domains = rankedDomains(task);
  if (!domains.length) {
    return { persona: null, domain: null, reason: 'no domain keywords matched; default neutral persona' };
  }
  const topDomain = domains[0];
  const candidates = personasForDomains([topDomain]);
  // Prefer bayazid for technical domains; otherwise first match.
  const preferred = candidates.find(c => c === 'bayazid') || candidates[0];
  return {
    persona: preferred,
    domain: topDomain,
    reason: `task matched domain "${topDomain}" (${candidates.length} capable persona(s)); selected "${preferred}"`,
  };
}

/**
 * Auto-select a team of personas for a task (for /team auto).
 * Returns up to maxMembers personas covering the top domains, with diversity
 * ensured so one multi-domain persona doesn't crowd out others.
 */
export function selectTeam(task, { maxMembers = 5, mode = null } = {}) {
  // ── Mode-specific pre-assembled strategies ───────────────────────────────
  // When a domain mode is active, use a curated team instead of pure keyword
  // matching so each mode gets specialists with the right skills.
  const MODE_TEAMS = {
    security: [
      { persona: 'bayazid', domain: 'security', role: 'Lead — hardening and remediation verification' },
      { persona: 'ratul',   domain: 'security', role: 'Service configuration and exposure review' },
      { persona: 'rishad',  domain: 'coding',   role: 'Code review & code-security analysis' },
      { persona: 'salif',   domain: 'general',  role: 'Report writer & findings analyst' },
      { persona: 'preta',   domain: 'research', role: 'Dependency advisories and evidence validation' },
    ],
    sysadmin: [
      { persona: 'ratul',    domain: 'systems', role: 'Linux admin & service management' },
      { persona: 'rishad',   domain: 'coding',  role: 'DevOps & infrastructure as code' },
      { persona: 'salif',    domain: 'general', role: 'Container orchestration (docker/k8s)' },
      { persona: 'shafiqul', domain: 'data',    role: 'Log analysis & monitoring' },
      { persona: 'bayazid',  domain: 'general', role: 'CI/CD & automation' },
    ],
    embedded: [
      { persona: 'bayazid', domain: 'firmware',   role: 'Lead — STM32/ESP32 firmware & KiCad' },
      { persona: 'ratul',   domain: 'mechanical', role: 'Mechanical & CAD integration' },
      { persona: 'rishad',  domain: 'coding',     role: 'Driver code & protocol implementation' },
      { persona: 'salif',   domain: 'general',    role: 'Serial communication & IoT protocols' },
      { persona: 'preta',   domain: 'research',   role: 'Datasheet research & component selection' },
    ],
    robotics: [
      { persona: 'bayazid',  domain: 'firmware',   role: 'Lead — ROS 2, kinematics & mechatronics' },
      { persona: 'ratul',    domain: 'mechanical', role: 'URDF & robot modelling' },
      { persona: 'rishad',   domain: 'coding',     role: 'ROS 2 nodes & control algorithms' },
      { persona: 'shafiqul', domain: 'data',       role: 'Sensor data & state estimation' },
      { persona: 'preta',    domain: 'research',   role: 'Motion planning & simulation' },
    ],
    dev: [
      { persona: 'rishad',  domain: 'coding',   role: 'Architecture & code review' },
      { persona: 'salif',   domain: 'general',  role: 'Implementation & debugging' },
      { persona: 'ratul',   domain: 'systems',  role: 'Systems design & performance' },
      { persona: 'preta',   domain: 'research', role: 'Documentation & research' },
      { persona: 'bayazid', domain: 'general',  role: 'Security review & code-security' },
    ],
  };
  const canonicalMode = mode === 'coding' ? 'dev' : mode;
  if (canonicalMode && MODE_TEAMS[canonicalMode]) {
    return MODE_TEAMS[canonicalMode].slice(0, maxMembers);
  }

  // ── Task keyword matching (default) ─────────────────────────────────────
  const domains = rankedDomains(task);
  const selected = [];
  const seen = new Set();

  // 1. Pick one best persona per top domain, skipping already-seen personas.
  for (const domain of domains) {
    if (selected.length >= maxMembers) break;
    const candidates = personasForDomains([domain]);
    for (const p of candidates) {
      if (seen.has(p)) continue;
      selected.push({ persona: p, domain });
      seen.add(p);
      break; // one persona per domain
    }
  }

  // 2. Fill remaining slots with diverse general/coding personas not yet added,
  //    so a multi-domain persona (e.g. bayazid) doesn't dominate.
  const fillers = ['salif', 'preta', 'sabbir', 'shafiqul', 'kiam', 'ratul', 'abdullah', 'limon'];
  for (const p of fillers) {
    if (selected.length >= maxMembers) break;
    if (!seen.has(p)) {
      selected.push({ persona: p, domain: 'general' });
      seen.add(p);
    }
  }

  // 3. Fallback: if nothing matched, balanced default roster.
  if (selected.length === 0) {
    for (const p of ['bayazid', 'salif', 'preta', 'ratul', 'abdullah', 'limon']) {
      if (!seen.has(p)) { selected.push({ persona: p, domain: 'general' }); seen.add(p); }
      if (selected.length >= maxMembers) break;
    }
  }
  return selected;
}

/**
 * Load a persona's system prompt via brainPrompt-compatible path.
 * Returns the brain module's SYSTEM_PROMPT or null.
 */
export async function loadPersonaPrompt(persona) {
  const mod = PERSONA_MODULE_MAP[persona];
  if (!mod) return null;
  try {
    const m = await import(`./brain/${mod}`);
    return m.SYSTEM_PROMPT || null;
  } catch { return null; }
}