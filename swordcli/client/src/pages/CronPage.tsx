import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, CalendarClock, CheckCircle2, Clock3, Loader2, Pause, Play, RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageHeader } from '@/components/page-header'
import {
  controlCronJob,
  createCronJob,
  getCronJob,
  listCronJobs,
  type CronJob,
  type CronJobStatus,
  type CronRun,
} from '@/lib/cron'

const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

const STATUS_STYLE: Record<CronJobStatus, string> = {
  scheduled: 'text-[var(--signal)]',
  running: 'text-blue-400',
  paused: 'text-yellow-400',
  completed: 'text-green-400',
  failed: 'text-destructive',
  cancelled: 'text-muted-foreground',
}

function formatTime(value: string | null, timezone?: string): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString(undefined, timezone ? { timeZone: timezone } : undefined)
}

function displaySchedule(job: CronJob): string {
  return job.schedule_type === 'once'
    ? `Once · ${formatTime(job.run_at, job.timezone)}`
    : `${job.cron_expression} · ${job.timezone}`
}

export default function CronPage() {
  const queryClient = useQueryClient()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [scheduleType, setScheduleType] = useState<'once' | 'recurring'>('once')
  const [title, setTitle] = useState('')
  const [prompt, setPrompt] = useState('')
  const [workdir, setWorkdir] = useState('')
  const [timezone, setTimezone] = useState(localTimezone)
  const [runAt, setRunAt] = useState('')
  const [cronExpression, setCronExpression] = useState('0 9 * * 1-5')
  const [formError, setFormError] = useState<string | null>(null)

  const jobsQuery = useQuery({
    queryKey: ['cron-jobs'],
    queryFn: listCronJobs,
    refetchInterval: 5_000,
    retry: false,
  })
  const jobs = jobsQuery.data ?? []
  const selected = jobs.find((job) => job.id === selectedId) ?? null
  const detailQuery = useQuery({
    queryKey: ['cron-job', selectedId],
    queryFn: () => getCronJob(selectedId!),
    enabled: Boolean(selectedId),
    refetchInterval: 5_000,
    retry: false,
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['cron-jobs'] })
    if (selectedId) void queryClient.invalidateQueries({ queryKey: ['cron-job', selectedId] })
  }
  const createMutation = useMutation({
    mutationFn: createCronJob,
    onSuccess: (job) => {
      setTitle('')
      setPrompt('')
      setFormError(null)
      setSelectedId(job.id)
      refresh()
    },
    onError: (error) => setFormError(error instanceof Error ? error.message : String(error)),
  })
  const controlMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'pause' | 'resume' | 'cancel' }) => controlCronJob(id, action),
    onSuccess: refresh,
  })

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)
    if (!timezone.trim()) {
      setFormError('Enter an IANA timezone, for example Europe/London.')
      return
    }
    const schedule = scheduleType === 'once'
      ? { scheduleType: 'once' as const, runAt }
      : { scheduleType: 'recurring' as const, cronExpression }
    createMutation.mutate({
      title,
      prompt,
      workdir,
      timezone: timezone.trim(),
      schedule,
    })
  }

  return (
    <div>
      <PageHeader
        title="Cron"
        description="Schedule read-only agent tasks. Each run gets a persistent session, bounded logs, and a run history."
        actions={
          <Button variant="outline" size="sm" onClick={refresh} aria-label="Refresh cron jobs">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        }
      />

      <div className="mb-6 rounded-md border border-blue-500/25 bg-blue-500/5 p-3">
        <p className="font-mono text-xs text-blue-300">
          Scheduled tasks run unattended with read-only tools only. File changes, shell commands, network actions, and MCP tools are blocked.
        </p>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <section className="space-y-3">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">New scheduled task</p>
          <form onSubmit={submit} className="space-y-3 rounded-md border border-border bg-card/40 p-4">
            <label className="block space-y-1">
              <span className="font-mono text-[0.68rem] text-muted-foreground">Title</span>
              <Input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={120} placeholder="Daily project summary" />
            </label>
            <label className="block space-y-1">
              <span className="font-mono text-[0.68rem] text-muted-foreground">Prompt</span>
              <textarea
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                required
                maxLength={10_000}
                rows={4}
                placeholder="Review the current project status and summarize recent changes."
                className="w-full rounded-md border border-input bg-transparent px-2.5 py-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-mono text-[0.68rem] text-muted-foreground">Working directory (absolute path)</span>
              <Input value={workdir} onChange={(event) => setWorkdir(event.target.value)} required placeholder="/home/user/project" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="font-mono text-[0.68rem] text-muted-foreground">Schedule</span>
                <select
                  value={scheduleType}
                  onChange={(event) => setScheduleType(event.target.value as 'once' | 'recurring')}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 font-mono text-xs"
                >
                  <option value="once">One time</option>
                  <option value="recurring">Recurring</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-mono text-[0.68rem] text-muted-foreground">IANA timezone</span>
                <Input value={timezone} onChange={(event) => setTimezone(event.target.value)} required placeholder="America/New_York" />
              </label>
            </div>
            {scheduleType === 'once' ? (
              <label className="block space-y-1">
                <span className="font-mono text-[0.68rem] text-muted-foreground">Local date and time in {timezone || 'selected timezone'}</span>
                <Input type="datetime-local" value={runAt} onChange={(event) => setRunAt(event.target.value)} required />
              </label>
            ) : (
              <label className="block space-y-1">
                <span className="font-mono text-[0.68rem] text-muted-foreground">Five-field cron expression</span>
                <Input value={cronExpression} onChange={(event) => setCronExpression(event.target.value)} required placeholder="0 9 * * 1-5" />
                <span className="block font-mono text-[0.62rem] text-muted-foreground">Minute hour day-of-month month day-of-week</span>
              </label>
            )}
            {formError && <p role="alert" className="font-mono text-xs text-destructive">{formError}</p>}
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? <Loader2 className="animate-spin" /> : <CalendarClock />}
              Schedule task
            </Button>
          </form>
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
              Jobs{jobs.length ? ` · ${jobs.length}` : ''}
            </p>
            {jobsQuery.isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
          </div>
          {jobsQuery.isError && (
            <div role="alert" className="rounded-md border border-destructive/30 p-4 font-mono text-xs text-destructive">
              Could not load scheduled tasks: {jobsQuery.error.message}
            </div>
          )}
          {jobsQuery.isSuccess && jobs.length === 0 && (
            <div className="rounded-md border border-dashed border-border p-8 text-center font-mono text-xs text-muted-foreground">
              No scheduled tasks yet.
            </div>
          )}
          <div className="space-y-2">
            {jobs.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                selected={job.id === selectedId}
                busy={controlMutation.isPending && controlMutation.variables?.id === job.id}
                onSelect={() => setSelectedId(job.id === selectedId ? null : job.id)}
                onAction={(action) => controlMutation.mutate({ id: job.id, action })}
              />
            ))}
          </div>
          {controlMutation.isError && (
            <p role="alert" className="font-mono text-xs text-destructive">{controlMutation.error.message}</p>
          )}
          {selected && (
            <RunHistory
              job={selected}
              runs={detailQuery.data?.runs ?? []}
              runCount={detailQuery.data?.runCount ?? 0}
              loading={detailQuery.isLoading}
              error={detailQuery.isError ? detailQuery.error.message : null}
            />
          )}
        </section>
      </div>
    </div>
  )
}

function JobCard({
  job,
  selected,
  busy,
  onSelect,
  onAction,
}: {
  job: CronJob
  selected: boolean
  busy: boolean
  onSelect: () => void
  onAction: (action: 'pause' | 'resume' | 'cancel') => void
}) {
  return (
    <article className={`rounded-md border p-3 ${selected ? 'border-[var(--signal)/35%] bg-[var(--signal)/5%]' : 'border-border bg-card/40'}`}>
      <div className="flex items-start gap-3">
        <button type="button" onClick={onSelect} className="min-w-0 flex-1 text-left">
          <div className="mb-1 flex items-center gap-2">
            <Clock3 className={`h-3.5 w-3.5 ${STATUS_STYLE[job.status]}`} />
            <span className={`font-mono text-[0.65rem] uppercase ${STATUS_STYLE[job.status]}`}>{job.status}</span>
            <span className="ml-auto font-mono text-[0.6rem] text-muted-foreground">{job.run_count ?? 0} runs</span>
          </div>
          <p className="truncate font-mono text-sm font-medium">{job.title}</p>
          <p className="mt-1 truncate font-mono text-[0.65rem] text-muted-foreground">{displaySchedule(job)}</p>
          {job.status === 'scheduled' && (
            <p className="mt-1 font-mono text-[0.62rem] text-muted-foreground">Next: {formatTime(job.next_run_at, job.timezone)}</p>
          )}
        </button>
        <div className="flex shrink-0 items-center gap-1">
          {job.status === 'paused' ? (
            <Button size="icon-sm" variant="ghost" disabled={busy} onClick={() => onAction('resume')} aria-label="Resume job">
              <Play />
            </Button>
          ) : ['scheduled', 'running'].includes(job.status) ? (
            <Button size="icon-sm" variant="ghost" disabled={busy} onClick={() => onAction('pause')} aria-label="Pause job">
              <Pause />
            </Button>
          ) : null}
          {['scheduled', 'running', 'paused'].includes(job.status) && (
            <Button size="icon-sm" variant="ghost" disabled={busy} onClick={() => onAction('cancel')} aria-label="Cancel job">
              <X />
            </Button>
          )}
        </div>
      </div>
    </article>
  )
}

function RunHistory({
  job,
  runs,
  runCount,
  loading,
  error,
}: {
  job: CronJob
  runs: CronRun[]
  runCount: number
  loading: boolean
  error: string | null
}) {
  return (
    <div className="space-y-3 rounded-md border border-border p-4">
      <div className="flex items-center justify-between">
        <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Run history</p>
        <span className="font-mono text-[0.65rem] text-muted-foreground">{runCount} total</span>
      </div>
      {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      {error && <p role="alert" className="font-mono text-xs text-destructive">{error}</p>}
      {!loading && runs.length === 0 && <p className="font-mono text-xs text-muted-foreground">No runs yet.</p>}
      {runs.map((run) => (
        <RunCard key={run.id} run={run} timezone={job.timezone} />
      ))}
    </div>
  )
}

function RunCard({ run, timezone }: { run: CronRun; timezone: string }) {
  const [expanded, setExpanded] = useState(false)
  const succeeded = run.status === 'succeeded'
  const Icon = succeeded ? CheckCircle2 : run.status === 'running' ? Loader2 : AlertCircle
  return (
    <article className="rounded-md border border-border/70 p-3">
      <button type="button" className="flex w-full items-center gap-2 text-left" onClick={() => setExpanded(!expanded)}>
        <Icon className={`h-3.5 w-3.5 shrink-0 ${succeeded ? 'text-green-400' : run.status === 'running' ? 'animate-spin text-blue-400' : 'text-orange-400'}`} />
        <span className="font-mono text-[0.68rem]">{run.status}</span>
        <span className="ml-auto font-mono text-[0.62rem] text-muted-foreground">{formatTime(run.started_at, timezone)}</span>
      </button>
      {expanded && (
        <div className="mt-3 space-y-2 border-t border-border/70 pt-3">
          {run.error && <p className="whitespace-pre-wrap font-mono text-[0.68rem] text-destructive">{run.error}</p>}
          {run.output
            ? <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-[0.65rem] text-muted-foreground">{run.output}</pre>
            : <p className="font-mono text-[0.65rem] text-muted-foreground">No output captured.</p>}
          {run.agent_session_id && (
            <p className="font-mono text-[0.6rem] text-muted-foreground">Agent session: {run.agent_session_id}</p>
          )}
        </div>
      )}
    </article>
  )
}
