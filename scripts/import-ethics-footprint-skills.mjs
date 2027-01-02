#!/usr/bin/env node
// Import a reviewed, defensive subset of the local ethics_footprint corpus.
// The full source tree is not copied: it also contains applications, large
// model weights, and unrelated personal material.
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const source = resolve(process.argv[2] || '/home/bayazid/Documents/ethics_footprint');
const target = resolve('cli/skills/ethics-footprint/library');
const cyberRoot = join(source, 'Anthropic-Cybersecurity-Skills');
const skillsRoot = join(cyberRoot, 'skills');
const positive = /^(analyz|auditing|building-(incident|threat-intelligence|detection|security|vulnerabilit|patch|soc|identity)|configur|conducting-(incident|malware-incident|cloud-incident|compliance|cyber-risk)|detect|hardening|implement|investigat|managing-(risk|vulnerabilit|security)|performing-(forensic|malware-analysis|malware-triage|mobile-device-forensics|threat-hunt|alert-triage|vulnerability-management|vulnerability-scanning|endpoint-vulnerability|container-security|disk-forensics|memory-forensics|cloud-forensics|network-forensics|incident|ransomware-response|privacy)|prioritiz|remediat|responding|triaging|hunting-for-supply-chain)/i;
const negative = /(cobalt|command-and-control|\bc2\b|exfiltration|evasion|weapon|red-team|penetration|persistence|credential|privesc|privilege-escalation|social-engineering|payload|implant|shellcode|brute-force|password-crack|password-spray|token-theft|exploit|bypass|phish|attacking|attacks|abuse|injection|\bxss\b|\bsqli\b|\bssrf\b|\brce\b|\bxxe\b|open-redirect|business-logic-vulnerabilit|jwt-vulnerabilit|authentication.*vulnerabilit|ransomware-payment)/i;
const existingDirs = ['cli/skills', 'vendor/agent-scripts/skills'];
const existing = new Set();
async function collectNames(dir) {
  let names;
  try { names = await readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of names) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const child = join(dir, entry.name);
    try { await readFile(join(child, 'SKILL.md')); existing.add(entry.name); } catch { /* no top-level skill */ }
  }
}
for (const dir of existingDirs) await collectNames(resolve(dir));

const imported = [];
const mappings = [];
async function importSkill(file, destName, sourceName = destName) {
  const dest = join(target, destName, 'SKILL.md');
  await mkdir(join(target, destName), { recursive: true });
  const text = await readFile(file, 'utf8');
  const sourceAvailability = sourceName.startsWith('ruview-')
    ? '\n> Source availability: this reference describes the upstream RuView repository (https://github.com/ruvnet/RuView). Its firmware, scripts, docs, and build outputs are not included in SwordCLI. Treat the commands and paths below as upstream examples; verify the checkout, hardware, and authorization before acting.\n'
    : '';
  const updated = text.replace(/^---\n([\s\S]*?)\n---/, (whole, frontmatter) => {
    const normalized = frontmatter.replace(/^name:\s*.*$/m, `name: ${destName}`);
    return `---\n${normalized}\n---\n\n> SwordCLI import note: identifier normalized from source entry “${sourceName}”; source body otherwise preserved. SwordCLI adds defensive-use boundaries at load time.\n${sourceAvailability}`;
  });
  if (updated === text) throw new Error(`Missing supported YAML frontmatter in ${file}`);
  await writeFile(dest, updated);
  imported.push(destName);
  mappings.push({ name: destName, source: sourceName });
}

for (const entry of await readdir(skillsRoot, { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
  const name = entry.name;
  if (!positive.test(name) || negative.test(name) || existing.has(name)) continue;
  await importSkill(join(skillsRoot, name, 'SKILL.md'), name, name);
}

// Additional guides are included only where the source skill is useful for a
// defensive workflow. They remain knowledge resources; the preamble enforced
// by SwordCLI's loader forbids treating them as permission to run active scans.
const add = [
  [join(source, 'apk-reverse/skills/apk-reverse/SKILL.md'), 'apk-reverse-reference'],
  [join(source, 'RuView/plugins/ruview/skills/ruview-configure/SKILL.md'), 'ruview-configure'],
  [join(source, 'RuView/plugins/ruview/skills/ruview-hardware-setup/SKILL.md'), 'ruview-hardware-setup'],
  [join(source, 'RuView/plugins/ruview/skills/ruview-verify/SKILL.md'), 'ruview-verify'],
  [join(source, 'strix/skills/application-security-testing/SKILL.md'), 'strix-appsec-planning'],
];
for (const [file, name] of add) await importSkill(file, name);

const licenses = join(target, 'licenses');
await mkdir(licenses, { recursive: true });
for (const [file, out] of [
  [join(cyberRoot, 'LICENSE'), 'Apache-2.0-cybersecurity-skills.txt'],
  [join(source, 'apk-reverse/LICENSE'), 'MIT-apk-reverse.txt'],
  [join(source, 'RuView/LICENSE'), 'MIT-RuView.txt'],
  [join(source, 'strix/LICENSE'), 'Apache-2.0-Strix.txt'],
]) await cp(file, join(licenses, out));

await writeFile(join(target, 'SOURCE.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  sources: [
    { name: 'Anthropic-Cybersecurity-Skills', revision: '54a79883', license: 'Apache-2.0', importedSkills: imported.length - 5 },
    { name: 'apk-reverse', revision: '7b6c693', license: 'MIT', importedSkills: ['apk-reverse-reference'] },
    { name: 'RuView', revision: '0df48df7', license: 'MIT', importedSkills: ['ruview-configure', 'ruview-hardware-setup', 'ruview-verify'] },
    { name: 'strix', revision: '910c1ea', license: 'Apache-2.0', importedSkills: ['strix-appsec-planning'] },
  ],
  selection: 'Defensive analysis, detection, incident response, hardening, remediation, and security governance. Excludes clearly offensive skill topics and all application/runtime code.',
  firstPartyGuides: ['spiderfoot-authorized-inventory'],
  excluded: ['RuView/Strix/SpiderFoot application code and dependencies', 'the personal fraud complaint PDF', 'private keys, caches, build outputs, and model weights'],
  thirdPartySkillCount: imported.length,
  skillMappings: mappings,
}, null, 2) + '\n');
console.log(`Imported ${imported.length} skill references to ${target}`);
