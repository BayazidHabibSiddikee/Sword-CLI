// cli/audit/findings.js — REDCELL-style findings data model + in-session store.
//
// Findings are the structured record of an authorized security-testing engagement
// (recon, scan, pentest). They are exportable as JSON, SARIF 2.1.0, and Markdown
// via cli/audit/export_*.js. Authorized-use only: every finding must carry
// authorized=true and scopeValidated=true.

import { createHash } from 'node:crypto';

export const FINDING_SEVERITIES = ['info', 'low', 'medium', 'high', 'critical'];
export const FINDING_CATEGORIES = [
  'reconnaissance', 'vulnerability', 'misconfiguration', 'exposure',
  'credential', 'network', 'web', 'wireless', 'physical', 'firmware',
  'electrical', 'mechanical', 'safety', 'policy'
];

/** Build a validated finding object. Throws unless authorized && scopeValidated. */
export function makeFinding({
  id,
  title,
  severity = 'medium',
  category,
  target,
  description,
  evidence = '',
  remediation = '',
  references = [],
  authorized = false,
  scopeValidated = false,
  timestamp = new Date().toISOString()
} = {}) {
  if (!FINDING_SEVERITIES.includes(severity)) {
    throw new Error(`Invalid finding severity: ${severity} (allowed: ${FINDING_SEVERITIES.join(', ')})`);
  }
  if (!title || !String(title).trim()) throw new Error('Finding requires a title');
  if (!target || !String(target).trim()) throw new Error('Finding requires a target');
  if (!authorized) throw new Error('Finding must be authorized=true (authorized-use only)');
  if (!scopeValidated) throw new Error('Finding must be scopeValidated=true (target within agreed scope)');
  const findingId = id || createHash('sha256')
    .update(`${timestamp}:${title}:${target}`, 'utf8')
    .digest('hex')
    .slice(0, 16);
  return {
    id: findingId,
    title: String(title).trim(),
    severity,
    category: category || 'general',
    target: String(target).trim(),
    description: String(description),
    evidence: String(evidence),
    remediation: String(remediation),
    references: Array.isArray(references) ? references : [],
    authorized: true,
    scopeValidated: true,
    timestamp: String(timestamp)
  };
}

/** In-session findings store. Pure in-memory; persisted via session save/load. */
export class FindingsStore {
  constructor() {
    this.findings = [];
  }
  /** Add a validated finding; returns the stored copy. */
  add(finding) {
    const stored = makeFinding(finding);
    this.findings.push(stored);
    return { ...stored };
  }
  /** Return a copy of all findings. */
  list() {
    return this.findings.map(f => ({ ...f }));
  }
  /** Count findings, optionally filtered by severity. */
  count({ severity } = {}) {
    if (severity) return this.findings.filter(f => f.severity === severity).length;
    return this.findings.length;
  }
  /** Clear all findings. */
  clear() {
    this.findings = [];
  }
  /** Serialization for session save. */
  toJSON() {
    return {
      generated_at: new Date().toISOString(),
      count: this.findings.length,
      bySeverity: FINDING_SEVERITIES.reduce((acc, s) => { acc[s] = this.count({ severity: s }); return acc; }, {}),
      findings: this.list()
    };
  }
  /** Load findings from serialized session data (already-validated on save). */
  fromJSON(data) {
    this.findings = (Array.isArray(data?.findings) ? data.findings : []).map(f => ({
      ...f,
      authorized: true,
      scopeValidated: true
    }));
    return this;
  }
}