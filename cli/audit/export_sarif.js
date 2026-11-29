// cli/audit/export_sarif.js — SARIF 2.1.0 findings export for SwordCLI audit/findings.
// SARIF (Static Analysis Results Interchange Format) is the OASIS standard for tool output.
// Schema: https://docs.oasis-open.org/sarif/sarif-2.1.0/csprd01/schemas/json-schema-2.1.0-04.json

const SARIF_SCHEMA = 'https://docs.oasis-open.org/sarif/sarif-2.1.0/csprd01/schemas/json-schema-2.1.0-04.json';

const SEVERITY_TO_LEVEL = {
  critical: 'error',
  high: 'error',
  medium: 'warning',
  low: 'note',
  info: 'note'
};

/** Export findings as SARIF 2.1.0. */
export function exportSarif(findings, opts = {}) {
  const results = findings.map(f => ({
    ruleId: `sword-${f.category || 'general'}`,
    rule: {
      name: f.title,
      description: { text: f.description },
      defaultConfiguration: { level: SEVERITY_TO_LEVEL[f.severity] || 'warning' }
    },
    level: SEVERITY_TO_LEVEL[f.severity] || 'warning',
    message: { text: `${f.title}\n${f.description}\nEvidence: ${f.evidence || 'none'}\nRemediation: ${f.remediation || 'none'}` },
    locations: [{
      physicalLocation: {
        artifactLocation: { uri: f.target },
        region: { startLine: 1, snippet: { text: f.target } }
      }
    }],
    properties: {
      tags: [f.category || 'general', f.severity],
      'sword.severity': f.severity,
      'sword.target': f.target,
      'sword.evidence': f.evidence,
      'sword.remediation': f.remediation,
      'sword.references': f.references,
      'sword.timestamp': f.timestamp
    }
  }));

  const report = {
    $schema: SARIF_SCHEMA,
    version: '2.1.0',
    runs: [{
      tool: {
        driver: {
          name: 'SwordCLI Mechatronics + Authorized Pentest',
          version: '1.0.0',
          organization: 'SwordCLI',
          informationUri: 'https://github.com/BayazidHabibSiddikee/Sword-CLI',
          rules: findings.map(f => ({
            id: `sword-${f.category || 'general'}`,
            name: f.title,
            shortDescription: { text: f.title },
            fullDescription: { text: f.description },
            defaultConfiguration: { level: SEVERITY_TO_LEVEL[f.severity] || 'warning' },
            properties: { tags: [f.category || 'general', f.severity] }
          }))
        }
      },
      results,
      ...(opts.scope ? { automationDetails: { id: `scope:${opts.scope}` } } : {})
    }]
  };
  return JSON.stringify(report, null, 2);
}

/** Write SARIF report to a file path. Returns { path, bytes }. */
export function writeSarif(findings, filePath, opts = {}) {
  const content = exportSarif(findings, opts);
  return { path: filePath, bytes: Buffer.byteLength(content, 'utf8'), content };
}