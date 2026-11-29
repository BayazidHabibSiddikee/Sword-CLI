// cli/audit/export_markdown.js — Markdown findings report for SwordCLI audit/findings.
// Human-readable report with authorized-use legal disclaimer (mirrors redcell SECURITY.md).

const LEGAL_DISCLAIMER = `
---

## Legal Notice & Responsible Use

This report is intended solely for education, research, and legal, authorized security testing.
Use it only to assess systems you own or for which you hold explicit written permission and a
defined scope. Unauthorized access to or interference with computer systems is a crime under
laws including the U.S. Computer Fraud and Abuse Act (18 U.S.C. §1030), the UK Computer Misuse
Act 1990, EU Directive 2013/40/EU, the Council of Europe Convention on Cybercrime (Budapest
Convention), and the Azerbaijan Criminal Code (arts. 271-273), among others.

You are solely responsible for obtaining proper authorization, staying within scope, and
complying with all applicable laws, contracts, rules of engagement, and provider terms of
service. Get written permission before you test, and keep a copy.

This report is provided "as is", without warranty of any kind. The authors accept no liability
for any damage, loss, or legal consequence arising from its use or misuse.`;

const SEVERITY_EMOJI = { critical: '🔴', high: '🟠', medium: '🟡', low: '🟢', info: '🔵' };

/** Export findings as a Markdown report. */
export function exportMarkdown(findings, opts = {}) {
  const bySev = {};
  for (const f of findings) {
    (bySev[f.severity] || (bySev[f.severity] = [])).push(f);
  }
  const order = ['critical', 'high', 'medium', 'low', 'info'];
  const sevRows = order.filter(s => bySev[s]).map(s => `  - ${SEVERITY_EMOJI[s] || '⚪'} ${s}: ${bySev[s].length}`).join('\n');

  let md = `# SwordCLI Audit / Findings Report\n`;
  md += `Generated: ${new Date().toISOString()}\n`;
  md += `Format: markdown | Version: 1.0.0\n`;
  md += `Authorized-use only: true\n`;
  if (opts.session) md += `Session: ${opts.session}\n`;
  if (opts.scope) md += `Scope: ${opts.scope}\n`;
  md += `Total findings: ${findings.length}\n`;
  md += `\n## Findings by Severity\n${sevRows || '  (none)'}\n`;
  md += `\n---\n## Findings\n\n`;
  if (findings.length === 0) {
    md += 'No findings recorded.\n';
  } else {
    for (const f of findings) {
      md += `### ${SEVERITY_EMOJI[f.severity] || '⚪'} ${f.title}\n`;
      md += `- **ID:** ${f.id}\n`;
      md += `- **Severity:** ${f.severity}\n`;
      md += `- **Category:** ${f.category || 'general'}\n`;
      md += `- **Target:** ${f.target}\n`;
      md += `- **Timestamp:** ${f.timestamp}\n`;
      if (f.description) md += `- **Description:** ${f.description}\n`;
      if (f.evidence) md += `- **Evidence:** \`\`\`\n${f.evidence}\n\`\`\`\n`;
      if (f.remediation) md += `- **Remediation:** ${f.remediation}\n`;
      if (f.references.length) md += `- **References:** ${f.references.join(', ')}\n`;
      md += `- **Authorized:** ${f.authorized} | **Scope-validated:** ${f.scopeValidated}\n`;
      md += `\n---\n`;
    }
  }
  md += `\n${LEGAL_DISCLAIMER}\n`;
  return md;
}

/** Write Markdown report to a file path. Returns { path, bytes }. */
export function writeMarkdown(findings, filePath, opts = {}) {
  const content = exportMarkdown(findings, opts);
  return { path: filePath, bytes: Buffer.byteLength(content, 'utf8'), content };
}