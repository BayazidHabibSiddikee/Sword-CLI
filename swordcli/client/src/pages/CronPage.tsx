import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, Play, Pause, Trash2, Loader2, Clock3, History } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { apiFetch } from '@/lib/api'

interface ScheduledJob {
  id: string
  title: string
  prompt: string
  cron_expr: string
  timezone: string
  workdir: string
  session_id: string
  enabled: number
  last_run_key: string | null
  run_count: number
  last_status: string | null
}
interface ScheduledRun {
  id: number
  status: string
  output: string
  error: string | null
  started_at: string
  finished_at: string | null
}

const initial = { title: '', prompt: '', cron: '0 9 * * 1-5', timezone: 'Asia/Dhaka', workdir: '' }

export default function CronPage() {
  const qc = useQueryClient()
  const [form, setForm] = useState(initial)
  const [selected, setSelected] = useState<string | null>(null)
  const [showRuns, setShowRuns] = useState(false)
  const jobs = useQuery({
    queryKey: ['cron', 'jobs'],
    queryFn: () => apiFetch<{ data: { jobs: ScheduledJob[] } }>('/api/cron').then(r => r.data.jobs),
    refetchInterval: 15000,
  })
  const runs = useQuery({
    queryKey: ['cron', 'runs', selected],
    queryFn: () => apiFetch<{ data: { runs: ScheduledRun[] } }>(`/api/cron/${selected}/runs`).then(r => r.data.runs),
    enabled: Boolean(selected && showRuns),
  })
  const create = useMutation({
    mutationFn: () => apiFetch('/api/cron', { method: 'POST', body: JSON.stringify(form) }),
    onSuccess: () => { setForm(initial); qc.invalidateQueries({ queryKey: ['cron', 'jobs'] }) },
  })
  const update = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => apiFetch(`/api/cron/${id}`, { method: 'PATCH', body: JSON.stringify({ enabled }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['cron', 'jobs'] }),
  })
  const runNow = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/cron/${id}/run`, { method: 'POST' }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['cron', 'jobs'] }); if (selected) qc.invalidateQueries({ queryKey: ['cron', 'runs', selected] }) },
  })
  const remove = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/cron/${id}`, { method: 'DELETE' }),
    onSuccess: () => { setSelected(null); qc.invalidateQueries({ queryKey: ['cron', 'jobs'] }) },
  })
  const items = jobs.data ?? []

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Cron Scheduler" description="Schedule recurring SwordCLI tasks on this machine. The companion API must be running at scheduled times; job definitions and run history persist across restarts." />
      <div className="rounded-xl border border-[var(--signal)/25%] bg-[var(--signal)/5%] p-4">
        <div className="flex items-center gap-2 text-sm font-semibold"><CalendarClock className="size-4 text-[var(--signal)]" /> Local scheduler · persistent SQLite jobs</div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Scheduled jobs currently run with all tools disabled. They can generate text responses, but cannot read project files, browse the web, execute shell commands, edit files, or perform network scans. Each job has a persistent session you can open from Shared Sessions.
        </p>
      </div>

      <section className="rounded-xl border bg-card p-4">
        <h2 className="mb-3 text-sm font-semibold">Create a scheduled task</h2>
        <form className="grid gap-3 md:grid-cols-2" onSubmit={e => { e.preventDefault(); create.mutate() }}>
          <label className="space-y-1 text-xs"><span className="text-muted-foreground">Task name</span><input required maxLength={120} className="h-9 w-full rounded-md border bg-background px-3" value={form.title} onChange={e => setForm(v => ({ ...v, title: e.target.value }))} placeholder="Daily project review" /></label>
          <label className="space-y-1 text-xs"><span className="text-muted-foreground">Cron expression (minute hour day month weekday)</span><input required className="h-9 w-full rounded-md border bg-background px-3 font-mono" value={form.cron} onChange={e => setForm(v => ({ ...v, cron: e.target.value }))} placeholder="0 9 * * 1-5" /></label>
          <label className="space-y-1 text-xs"><span className="text-muted-foreground">Timezone (IANA)</span><input required className="h-9 w-full rounded-md border bg-background px-3" value={form.timezone} onChange={e => setForm(v => ({ ...v, timezone: e.target.value }))} placeholder="Asia/Dhaka" /></label>
          <label className="space-y-1 text-xs"><span className="text-muted-foreground">Absolute working directory</span><input required className="h-9 w-full rounded-md border bg-background px-3 font-mono" value={form.workdir} onChange={e => setForm(v => ({ ...v, workdir: e.target.value }))} placeholder="/home/user/project" /></label>
          <label className="space-y-1 text-xs md:col-span-2"><span className="text-muted-foreground">Task instructions</span><textarea required rows={4} maxLength={12000} className="w-full rounded-md border bg-background px-3 py-2" value={form.prompt} onChange={e => setForm(v => ({ ...v, prompt: e.target.value }))} placeholder="Generate a concise checklist from these instructions." /></label>
          <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-2">
            <p className="text-[11px] text-muted-foreground">Examples: <code>0 9 * * 1-5</code> weekdays at 09:00 · <code>*/15 * * * *</code> every 15 minutes</p>
            <Button size="sm" type="submit" disabled={create.isPending || !form.title.trim() || !form.prompt.trim() || !form.workdir.startsWith('/')}>{create.isPending && <Loader2 className="mr-1 size-3.5 animate-spin" />} Create task</Button>
          </div>
          {create.isError && <p className="text-xs text-destructive md:col-span-2">{(create.error as Error).message}</p>}
        </form>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Scheduled tasks</h2><Badge variant="secondary">{items.length} jobs</Badge></div>
        {jobs.isError && <p className="text-xs text-destructive">{(jobs.error as Error).message}</p>}
        {jobs.isLoading && <p className="text-xs text-muted-foreground">Loading scheduler…</p>}
        {!jobs.isLoading && items.length === 0 && <div className="rounded-xl border border-dashed p-8 text-center text-xs text-muted-foreground">No scheduled tasks yet.</div>}
        <div className="space-y-2">
          {items.map(job => (
            <article key={job.id} className="rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold">{job.title}</h3><Badge variant={job.enabled ? 'default' : 'secondary'}>{job.enabled ? 'Active' : 'Paused'}</Badge>{job.last_status && <Badge variant="outline">{job.last_status}</Badge>}</div>
                  <p className="mt-1 font-mono text-xs text-[var(--signal)]">{job.cron_expr} · {job.timezone}</p>
                  <p className="mt-1 truncate text-xs text-muted-foreground">{job.workdir}</p>
                  <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">{job.prompt}</p>
                  <p className="mt-2 text-[10px] text-muted-foreground">{job.run_count} run(s) · session {job.session_id.slice(0, 8)} · {job.last_run_key ? `last tick ${job.last_run_key}` : 'not run yet'}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <Button size="sm" variant="outline" onClick={() => runNow.mutate(job.id)} disabled={runNow.isPending}><Play className="mr-1 size-3" /> Run now</Button>
                  <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: job.id, enabled: !job.enabled })}>{job.enabled ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}</Button>
                  <Button size="sm" variant="ghost" onClick={() => { setSelected(job.id); setShowRuns(true) }}><History className="size-3.5" /></Button>
                  <Button size="sm" variant="ghost" onClick={() => remove.mutate(job.id)} disabled={remove.isPending}><Trash2 className="size-3.5" /></Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {showRuns && selected && (
        <section className="rounded-xl border bg-card p-4">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold">Run history</h2><Button variant="ghost" size="sm" onClick={() => setShowRuns(false)}>Close</Button></div>
          {runs.isLoading && <p className="text-xs text-muted-foreground">Loading runs…</p>}
          {(runs.data ?? []).map(run => <div key={run.id} className="border-t py-3">
            <div className="flex items-center gap-2 text-xs"><Clock3 className="size-3" /><span>{run.started_at}</span><Badge variant={run.status === 'completed' ? 'default' : 'destructive'}>{run.status}</Badge></div>
            {run.error && <p className="mt-2 text-xs text-destructive">{run.error}</p>}
            {run.output && <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-xs">{run.output}</pre>}
          </div>)}
          {!runs.isLoading && !(runs.data ?? []).length && <p className="text-xs text-muted-foreground">No runs recorded.</p>}
        </section>
      )}
    </div>
  )
}
