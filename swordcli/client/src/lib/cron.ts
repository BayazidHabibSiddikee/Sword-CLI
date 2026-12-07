import { apiFetch } from './api'

export type CronJobStatus = 'scheduled' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled'

export interface CronJob {
  id: string
  title: string
  prompt: string
  workdir: string
  schedule_type: 'once' | 'recurring'
  cron_expression: string | null
  run_at: string | null
  timezone: string
  next_run_at: string
  status: CronJobStatus
  model: string | null
  created_at: string
  updated_at: string
  last_run_at: string | null
  run_count?: number
}

export interface CronRun {
  id: string
  job_id: string
  agent_session_id: string | null
  status: 'running' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted'
  output: string
  error: string | null
  started_at: string
  finished_at: string | null
  duration_ms: number | null
  created_at: string
}

export async function listCronJobs(): Promise<CronJob[]> {
  const response = await apiFetch<{ data: { jobs: CronJob[] } }>('/api/cron/jobs')
  return response.data.jobs
}

export async function getCronJob(id: string): Promise<{ job: CronJob; runs: CronRun[]; runCount: number }> {
  const response = await apiFetch<{ data: { job: CronJob; runs: CronRun[]; runCount: number } }>(
    `/api/cron/jobs/${encodeURIComponent(id)}?limit=50`,
  )
  return response.data
}

export async function createCronJob(body: {
  title: string
  prompt: string
  workdir: string
  timezone: string
  schedule:
    | { scheduleType: 'once'; runAt: string }
    | { scheduleType: 'recurring'; cronExpression: string }
}): Promise<CronJob> {
  const response = await apiFetch<{ data: CronJob }>('/api/cron/jobs', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return response.data
}

export async function controlCronJob(id: string, action: 'pause' | 'resume' | 'cancel'): Promise<CronJob> {
  const response = await apiFetch<{ data: { job: CronJob } }>(`/api/cron/jobs/${encodeURIComponent(id)}/${action}`, {
    method: 'POST',
  })
  return response.data.job
}
