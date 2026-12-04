/**
 * cli/working-team/leader.js — Team Leader coordinator (Phase 6).
 *
 * The Team Leader is a planning agent that:
 *   1. Analyses the goal and the current project state
 *   2. Selects the right specialists (not all 15 — just the ones needed)
 *   3. Assigns each specialist a concrete, bounded task
 *   4. Schedules them resource-awarely
 *   5. Monitors progress and coordinates dependencies
 *   6. Decides when to merge / integrate results
 *
 * The Leader uses the THINKING PERSONA system to reason (default: bayazid).
 * The Leader does NOT execute tasks itself — it delegates and coordinates.
 *
 * Leader planning loop:
 *   goal → project inspection → task breakdown → specialist selection
 *   → resource check → launch workers → monitor → integrate → report
 */

import { SPECIALISTS, selectSpecialists, getSpecialist } from './specialists.js';
import { scheduleWorkers, resourceSnapshot, canLaunchNext } from './scheduler.js';
import { Goal, Job, saveGoal, loadGoal, listJobs, loadJob } from './job-store.js';
import { rankedDomains } from '../persona-router.js';

/** Leader persona — uses bayazid's reasoning by default. Can be overridden. */
export const DEFAULT_LEADER_PERSONA = 'bayazid';

/**
 * Plan a goal: break it into jobs and select specialists.
 * This is the pure planning step — no workers are launched yet.
 *
 * @param {{ cwd: string, objective: string, mode: string, maxWorkers?: number }} opts
 * @returns {{ goal: Goal, jobs: Job[], schedule: ReturnType<scheduleWorkers> }}
 */
export async function planGoal({ cwd, objective, mode = 'dev', maxWorkers = 5 }) {
  // 1. Identify relevant domains from the objective text
  const domains = rankedDomains(objective);

  // 2. Select specialists based on domains + mode
  const modeToSpecialists = {
    security: ['security-specialist', 'debug-specialist', 'docs-specialist', 'integration-eng'],
    sysadmin: ['systems-eng', 'devops-eng', 'debug-specialist', 'docs-specialist', 'integration-eng'],
    embedded: ['embedded-eng', 'qa-eng', 'docs-specialist', 'integration-eng'],
    robotics: ['robotics-eng', 'embedded-eng', 'qa-eng', 'integration-eng'],
    design:   ['embedded-eng', 'uiux-specialist', 'docs-specialist', 'integration-eng'],
    dev:      ['software-dev', 'qa-eng', 'docs-specialist', 'integration-eng'],
    frontend: ['frontend-eng', 'uiux-specialist', 'qa-eng', 'integration-eng'],
    backend:  ['backend-eng', 'db-eng', 'qa-eng', 'integration-eng'],
  };

  const canonicalMode = mode === 'coding' ? 'dev' : mode;
  let selectedIds = modeToSpecialists[canonicalMode] ?? [];

  // Also add specialists that match the domain keywords in the objective
  const domainSpecialists = selectSpecialists(domains, { maxWorkers });
  for (const s of domainSpecialists) {
    if (!selectedIds.includes(s.id)) selectedIds.push(s.id);
  }

  // Deduplicate and cap at maxWorkers + integration-eng
  selectedIds = [...new Set(selectedIds)].slice(0, maxWorkers + 1);
  const specialists = selectedIds.map(id => getSpecialist(id)).filter(Boolean);

  // 3. Create the goal
  const goal = new Goal({ cwd, objective, mode: canonicalMode });
  await goal.save();

  // 4. Break objective into one task per specialist
  const jobs = specialists.map(specialist => {
    const task = buildSpecialistTask(objective, specialist, mode);
    const job = new Job({
      cwd, goalId: goal.id,
      specialistId: specialist.id,
      persona: pickPersonaForSpecialist(specialist.id),
      task,
      ramEstimateMb: specialist.ramEstimateMb,
      branch: `agent/${specialist.id}/${goal.id.slice(0, 8)}`,
    });
    return job;
  });

  for (const job of jobs) await job.save();
  goal.jobs = jobs.map(j => j.id);
  await goal.save();

  // 5. Calculate safe schedule
  const schedule = scheduleWorkers(jobs);

  return { goal, jobs, schedule };
}

/**
 * Build a concrete task description for a specialist given the goal objective.
 * This is what the specialist's system prompt will be seeded with.
 */
function buildSpecialistTask(objective, specialist, mode) {
  const taskTemplates = {
    'software-dev':      `Implement the following: ${objective}. Read existing code first, write clean implementation, verify with tests.`,
    'frontend-eng':      `Build the frontend/UI for: ${objective}. Ensure accessibility, responsiveness, and consistent styling.`,
    'backend-eng':       `Implement backend/API for: ${objective}. Validate inputs, write clean service layer, document endpoints.`,
    'systems-eng':       `Handle system-level setup for: ${objective}. Configure services, check permissions, verify system health.`,
    'db-eng':            `Design and implement database changes for: ${objective}. Write reversible migrations, optimize queries.`,
    'devops-eng':        `Set up CI/CD and deployment for: ${objective}. Write Dockerfile/compose, pipeline config, health checks.`,
    'qa-eng':            `Write comprehensive tests for: ${objective}. Cover happy path, edge cases, and error conditions. Run and report.`,
    'debug-specialist':  `Investigate and diagnose any failures in: ${objective}. Reproduce failures, identify root cause, do NOT fix.`,
    'security-specialist': `Security review of: ${objective}. Run static analysis, check for vulnerabilities, report findings with severity.`,
    'research-specialist': `Research the technical requirements for: ${objective}. Find documentation, examples, best practices. Produce report.`,
    'docs-specialist':   `Write documentation for: ${objective}. README, API docs, usage examples — grounded in actual code.`,
    'uiux-specialist':   `Review and improve UI/UX for: ${objective}. Check accessibility, usability, design consistency. Use unslop-anything.`,
    'embedded-eng':      `Implement embedded/hardware work for: ${objective}. Write firmware, design PCB, verify with lab adapters.`,
    'robotics-eng':      `Implement robotics/ROS 2 work for: ${objective}. Build nodes, URDF, control logic. Test in simulation first.`,
    'integration-eng':   `Review all completed work for: ${objective}. Run tests, check for conflicts, produce merge go/no-go report.`,
  };
  return taskTemplates[specialist.id] ?? `Complete your part of: ${objective}. Use your specialist skills.`;
}

/**
 * Map specialist IDs to thinking personas.
 * The persona provides the reasoning style; the specialist provides the tool access.
 */
function pickPersonaForSpecialist(specialistId) {
  const map = {
    'software-dev':       'rishad',
    'frontend-eng':       'salif',
    'backend-eng':        'rishad',
    'systems-eng':        'ratul',
    'db-eng':             'shafiqul',
    'devops-eng':         'ratul',
    'qa-eng':             'kiam',
    'debug-specialist':   'bayazid',
    'security-specialist':'bayazid',
    'research-specialist':'preta',
    'docs-specialist':    'abdullah',
    'uiux-specialist':    'selim',
    'embedded-eng':       'bayazid',
    'robotics-eng':       'bayazid',
    'integration-eng':    'preta',
  };
  return map[specialistId] ?? 'bayazid';
}

/**
 * Get a summary of a goal's current status across all its jobs.
 */
export async function goalStatus(cwd, goalId) {
  const goal = await loadGoal(cwd, goalId);
  const jobs = await listJobs(cwd, goalId);
  const resources = resourceSnapshot();

  const byStatus = {};
  for (const j of jobs) {
    byStatus[j.status] = (byStatus[j.status] ?? 0) + 1;
  }

  const activeWorkers = jobs.filter(j => j.status === 'running').map(j => ({
    jobId: j.id,
    specialistId: j.specialistId,
    persona: j.persona,
    task: j.task.slice(0, 80),
    branch: j.branch,
    startedAt: j.startedAt,
  }));

  return {
    goal: { id: goal.id, objective: goal.objective, mode: goal.mode, status: goal.status },
    jobs: { total: jobs.length, byStatus },
    activeWorkers,
    resources,
  };
}

/**
 * Format goal status for the terminal bottom bar and /goal status command.
 */
export function formatGoalStatus(status) {
  const { goal, jobs, activeWorkers, resources } = status;
  const active = activeWorkers.map(w => `${w.persona ?? w.specialistId}`).join(', ') || 'none';
  const done = jobs.byStatus?.done ?? 0;
  const total = jobs.total ?? 0;
  return `Goal: ${goal.objective.slice(0, 40)} | ${done}/${total} done | Active: ${active} | RAM ${resources.usedPercent}%`;
}
