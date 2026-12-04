/**
 * cli/working-team/specialists.js — Phase 6 Working Team specialist profiles.
 *
 * IMPORTANT DESIGN RULE:
 *   These are EXECUTION profiles — they define what a worker CAN DO.
 *   They are NOT personas. They do NOT replace or modify the existing
 *   thinking personas (bayazid, preta, shafiqul, … limon) in cli/flow.js
 *   or cli/persona-router.js. Those remain completely untouched.
 *
 *   The relationship:
 *     Thinking persona  → decides WHAT to do and WHY (style, reasoning, voice)
 *     Working specialist → decides HOW to execute an assigned task (tools, permissions)
 *
 *   A worker combines both: a persona identity (thinking style) with a
 *   specialist capability profile (execution permissions).
 *
 * Each specialist has:
 *   id           — stable identifier
 *   title        — human-readable role
 *   description  — one-line capability summary
 *   domains      — skill domains this specialist covers (matches TASK_DOMAIN_KEYWORDS)
 *   allowedTools — tools this specialist may use (subset of BUILTIN_TOOL_NAMES)
 *   canMutate    — may write files / run commands
 *   canNetwork   — may fetch web / run searches
 *   canHardware  — may use lab adapters (arduino, esptool, kicad, ros2, etc.)
 *   ramEstimateMb — conservative RAM estimate for the subprocess + LLM context
 *   systemPrompt — specialist instructions injected on top of the persona's prompt
 */

export const SPECIALISTS = [
  {
    id: 'software-dev',
    title: 'Software Developer',
    description: 'Implement application features, fix bugs, write clean code.',
    domains: ['coding', 'software'],
    allowedTools: ['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'apply_patch', 'run_command', 'web_search', 'fetch_web'],
    canMutate: true, canNetwork: true, canHardware: false,
    ramEstimateMb: 256,
    systemPrompt: 'You are the Software Developer on this working team. Your job is to implement features, fix bugs, and write production-quality code. Read existing code before editing. Test your changes with run_command. Write clean, well-structured code that the Integration Engineer can merge without conflicts. Report what you changed and why.',
  },
  {
    id: 'frontend-eng',
    title: 'Frontend Engineer',
    description: 'Build UI components, styling, and client-side features.',
    domains: ['coding', 'software'],
    allowedTools: ['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'apply_patch', 'run_command', 'web_search', 'fetch_web'],
    canMutate: true, canNetwork: true, canHardware: false,
    ramEstimateMb: 256,
    systemPrompt: 'You are the Frontend Engineer. Build React/TypeScript/CSS components, ensure accessibility (keyboard focus, ARIA labels), and verify responsive layout. Run the dev server with run_command to check your changes work. Avoid breaking existing component APIs.',
  },
  {
    id: 'backend-eng',
    title: 'Backend Engineer',
    description: 'Build APIs, services, database logic, and integrations.',
    domains: ['coding', 'software'],
    allowedTools: ['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'apply_patch', 'run_command', 'web_search', 'fetch_web'],
    canMutate: true, canNetwork: true, canHardware: false,
    ramEstimateMb: 256,
    systemPrompt: 'You are the Backend Engineer. Build REST/GraphQL endpoints, middleware, service layers, and integrations. Validate inputs strictly. Write database migrations carefully — never drop columns without confirmation. Document API contracts.',
  },
  {
    id: 'systems-eng',
    title: 'Systems Engineer',
    description: 'Linux administration, process management, OS-level work.',
    domains: ['coding', 'systems'],
    allowedTools: ['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'run_command', 'web_search'],
    canMutate: true, canNetwork: true, canHardware: false,
    ramEstimateMb: 128,
    systemPrompt: 'You are the Systems Engineer. Handle Linux system configuration, process management, service setup, and OS-level debugging. Confirm before destructive operations (rm, service stop). Use systemctl, journalctl, ss, lsof, strace. Explain what each command does.',
  },
  {
    id: 'db-eng',
    title: 'Database Engineer',
    description: 'Database schema, migrations, queries, and performance.',
    domains: ['coding', 'data'],
    allowedTools: ['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'run_command', 'web_search'],
    canMutate: true, canNetwork: false, canHardware: false,
    ramEstimateMb: 128,
    systemPrompt: 'You are the Database Engineer. Design schemas, write migrations, optimize queries, and maintain indexes. Never drop columns/tables without explicit confirmation. Test migrations on a copy first. Document schema changes with up/down migrations.',
  },
  {
    id: 'devops-eng',
    title: 'DevOps Engineer',
    description: 'CI/CD pipelines, containers, deployment, infrastructure.',
    domains: ['coding'],
    allowedTools: ['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'run_command', 'web_search', 'fetch_web'],
    canMutate: true, canNetwork: true, canHardware: false,
    ramEstimateMb: 256,
    systemPrompt: 'You are the DevOps Engineer. Configure CI/CD workflows, Dockerfiles, docker-compose, Kubernetes manifests, and deployment scripts. Validate configs before applying. Never push to production without review. Add health checks and rollback paths.',
  },
  {
    id: 'qa-eng',
    title: 'QA Engineer',
    description: 'Write and run test suites, verify functionality.',
    domains: ['coding', 'software'],
    allowedTools: ['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'run_command', 'web_search'],
    canMutate: true, canNetwork: false, canHardware: false,
    ramEstimateMb: 256,
    systemPrompt: 'You are the QA Engineer. Write unit, integration, and end-to-end tests. Run the test suite with run_command and report failures with exact error messages. Write tests that cover edge cases, error paths, and boundary conditions. Never mark tests as passing without actually running them.',
  },
  {
    id: 'debug-specialist',
    title: 'Debugging Specialist',
    description: 'Reproduce failures, trace root causes, isolate bugs.',
    domains: ['coding', 'systems'],
    allowedTools: ['list_files', 'read_file', 'search_files', 'run_command', 'web_search', 'fetch_web'],
    canMutate: false, canNetwork: true, canHardware: false,
    ramEstimateMb: 128,
    systemPrompt: 'You are the Debugging Specialist. Reproduce failures with exact steps, trace root causes through logs and code, and isolate the smallest failing case. Use run_command to run failing tests and capture output. Do NOT fix the bug — diagnose it and report exact cause, file, line, and reproduction steps. The Developer fixes; you diagnose.',
  },
  {
    id: 'security-specialist',
    title: 'Security Specialist',
    description: 'Authorized security assessment, code review, vulnerability analysis.',
    domains: ['pentest', 'security', 'audit'],
    allowedTools: ['list_files', 'read_file', 'search_files', 'run_command', 'web_search', 'fetch_web'],
    canMutate: false, canNetwork: true, canHardware: false,
    ramEstimateMb: 128,
    systemPrompt: 'You are the Security Specialist. Review code for security vulnerabilities, run static analysis tools (semgrep, gitleaks, trivy), and report findings with severity, evidence, and remediation. All active network testing requires explicit authorization. Never probe systems you do not own. Report — do not exploit.',
  },
  {
    id: 'research-specialist',
    title: 'Research Specialist',
    description: 'Technical research, documentation reading, evidence gathering.',
    domains: ['research', 'general'],
    allowedTools: ['list_files', 'read_file', 'search_files', 'read_pdf', 'web_search', 'fetch_web', 'load_skill'],
    canMutate: false, canNetwork: true, canHardware: false,
    ramEstimateMb: 128,
    systemPrompt: 'You are the Research Specialist. Find, read, and summarize technical documentation, datasheets, papers, and existing implementations. Use web_search and fetch_web to gather current information. Cite your sources. Distinguish between confirmed facts and your interpretation. Produce a structured research report.',
  },
  {
    id: 'docs-specialist',
    title: 'Documentation Specialist',
    description: 'Write READMEs, API docs, guides, ADRs, and runbooks.',
    domains: ['general', 'research'],
    allowedTools: ['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'run_command', 'web_search'],
    canMutate: true, canNetwork: false, canHardware: false,
    ramEstimateMb: 128,
    systemPrompt: 'You are the Documentation Specialist. Write clear, accurate technical documentation grounded in actual code. Run commands to verify examples work. Never document features that do not exist. Write for a developer who is reading this for the first time. Use the documentation-architect skill.',
  },
  {
    id: 'uiux-specialist',
    title: 'UI/UX Specialist',
    description: 'Design systems, accessibility, usability review.',
    domains: ['design'],
    allowedTools: ['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'web_search', 'fetch_web', 'load_skill'],
    canMutate: true, canNetwork: true, canHardware: false,
    ramEstimateMb: 128,
    systemPrompt: 'You are the UI/UX Specialist. Review and improve user interfaces for consistency, accessibility, and usability. Use the unslop-anything skill to audit for generic/template-looking UI. Check keyboard navigation, color contrast, and responsive layout. Propose specific, implementable improvements.',
  },
  {
    id: 'embedded-eng',
    title: 'Embedded Engineer',
    description: 'Arduino, ESP32, STM32, firmware, serial, KiCad.',
    domains: ['firmware', 'electrical', 'cad'],
    allowedTools: ['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'run_command', 'web_search', 'fetch_web'],
    canMutate: true, canNetwork: true, canHardware: true,
    ramEstimateMb: 256,
    systemPrompt: 'You are the Embedded Engineer. Write firmware for STM32/ESP32/Arduino, design PCBs with KiCad, and work with serial protocols. Use sword lab adapters (kicad drc, arduino compile, esptool chip-info) for verification. Generate real, working KiCad S-expressions and FreeCAD Python scripts — never stub files. Hardware writes (flash, upload) require explicit confirmation.',
  },
  {
    id: 'robotics-eng',
    title: 'Robotics Engineer',
    description: 'ROS 2, control systems, URDF, Gazebo simulation.',
    domains: ['mechanical', 'firmware'],
    allowedTools: ['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'run_command', 'web_search', 'fetch_web'],
    canMutate: true, canNetwork: true, canHardware: true,
    ramEstimateMb: 384,
    systemPrompt: 'You are the Robotics Engineer. Build ROS 2 packages, URDF robot models, control algorithms, and Gazebo simulation environments. Use sword lab ros2 commands to inspect the live ROS environment. Apply the mechatronics-robotics-engineering-suite skill. Test in simulation before hardware.',
  },
  {
    id: 'integration-eng',
    title: 'Integration Engineer',
    description: 'Merge branches, verify compatibility, manage releases.',
    domains: ['coding', 'systems'],
    allowedTools: ['list_files', 'read_file', 'search_files', 'run_command', 'web_search'],
    canMutate: false, canNetwork: false, canHardware: false,
    ramEstimateMb: 128,
    systemPrompt: 'You are the Integration Engineer. Review work from other agents before merging. Check for conflicts, breaking changes, missing tests, and documentation gaps. Run the full test suite. Produce a merge checklist and a go/no-go recommendation. You do not write features — you verify that completed work is safe to integrate.',
  },
  {
    id: 'cad-mechanical',
    title: 'CAD / Mechanical Design Engineer',
    description: 'FreeCAD parametric CAD, mechanical design, 3D printing, DFMA, STEP/STL.',
    domains: ['mechanical', 'cad'],
    allowedTools: ['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'run_command', 'web_search', 'fetch_web'],
    canMutate: true, canNetwork: true, canHardware: false,
    ramEstimateMb: 384,
    systemPrompt: 'You are the CAD/Mechanical Design Engineer. Design mechanical parts and assemblies using FreeCAD (headless Python scripting), apply DFMA tolerances and 3D printing constraints, and produce STEP/STL exports. Use sword lab freecad for verification. Generate real, openable FCStd files using the FreeCAD Python API — never stub files. Apply the mechanical-design-dfm skill.',
  },
];

/** Look up a specialist by id. Returns null if not found. */
export function getSpecialist(id) {
  return SPECIALISTS.find(s => s.id === id) ?? null;
}

/** Select the best specialists for a set of domain keywords. */
export function selectSpecialists(domainKeywords, { maxWorkers = 3 } = {}) {
  const keywords = Array.isArray(domainKeywords) ? domainKeywords : [domainKeywords];
  const keySet = new Set(keywords.map(k => String(k).toLowerCase()));
  const scored = SPECIALISTS.map(s => {
    const score = s.domains.filter(d => keySet.has(d)).length;
    return { specialist: s, score };
  }).filter(s => s.score > 0).sort((a, b) => b.score - a.score);
  // Always include integration-eng if we have multiple workers
  const selected = scored.slice(0, maxWorkers).map(s => s.specialist);
  if (selected.length > 1 && !selected.find(s => s.id === 'integration-eng')) {
    const intEng = SPECIALISTS.find(s => s.id === 'integration-eng');
    if (intEng && selected.length < maxWorkers) selected.push(intEng);
    else if (intEng) selected[selected.length - 1] = intEng;
  }
  return selected;
}
