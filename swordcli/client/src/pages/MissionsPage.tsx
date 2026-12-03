/**
 * MissionsPage — View and manage persistent missions (Phase 5).
 * Missions are created by the CLI (/mission new) or the API.
 * This page lists them and shows detail on click.
 */
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Target, Plus, Trash2, FileText, CheckCircle2, XCircle, PauseCircle, Clock, Loader2 } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { apiFetch } from '@/lib/api'

type MissionStatus = 'pending' | 'active' | 'paused' | 'done' | 'failed' | 'cancelled'

interface Mission {
  id: string
  title: string
  mode: string
  status: MissionStatus
  objective?: string
  createdAt: string
  updatedAt: string
  artifacts?: string[]
  findings?: Array<{ id: string; title: string; severity: string }>
  events?: Array<{ tool: string; ok: boolean; at: string }>
}

function listMissions(): Promise<{ missions: Mission[] }> {
  return apiFetch('/api/missions')
}

const STATUS_ICONS: Record<MissionStatus, React.ComponentType<{ className?: string }>> = {
  pending: Clock, active: Target, paused: PauseCircle,
  done: CheckCircle2, failed: XCircle, cancelled: XCircle,
}

const STATUS_COLORS: Record<MissionStatus, string> = {
  pending: 'text-muted-foreground',
  active:  'text-[var(--signal)]',
  paused:  'text-yellow-500',
  done:    'text-green-500',
  failed:  'text-destructive',
  cancelled: 'text-muted-foreground',
}

export default function MissionsPage() {
  const qc = useQueryClient()
  const [selected, setSelected] = useState<string | null>(null)
  const missions = useQuery({ queryKey: ['missions'], queryFn: listMissions, retry: false })
  const items: Mission[] = missions.data?.missions ?? []
  const current = items.find(m => m.id === selected)

  return (
    <div>
      <PageHeader
        title="Missions"
        description="Persistent task records with tool events, decisions, artifacts, and findings."
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        {/* Mission list */}
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
              {items.length > 0 ? `${items.length} mission${items.length !== 1 ? 's' : ''}` : 'No missions'}
            </p>
            <p className="font-mono text-xs text-muted-foreground">Create with: <code className="text-[var(--signal)]">/mission new &lt;title&gt;</code></p>
          </div>

          {missions.isLoading && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </div>
          )}
          {missions.isError && (
            <div className="rounded-md border border-dashed border-border p-6 text-center">
              <p className="font-mono text-sm text-muted-foreground">Mission API not available.</p>
              <p className="mt-1 font-mono text-xs text-muted-foreground">Start the backend: <code className="text-[var(--signal)]">sword up</code></p>
            </div>
          )}
          {missions.isSuccess && items.length === 0 && (
            <div className="rounded-md border border-dashed border-border p-8 text-center space-y-2">
              <Target className="mx-auto h-8 w-8 text-muted-foreground/30" />
              <p className="font-mono text-sm text-muted-foreground">No missions yet.</p>
              <p className="font-mono text-xs text-muted-foreground">In the terminal: <code className="text-[var(--signal)]">/mission new My audit</code></p>
            </div>
          )}

          {items.map(m => {
            const Icon = STATUS_ICONS[m.status] ?? Target
            const color = STATUS_COLORS[m.status] ?? 'text-muted-foreground'
            return (
              <button key={m.id}
                onClick={() => setSelected(m.id === selected ? null : m.id)}
                className={[
                  'w-full text-left rounded-md border p-4 transition-all space-y-1.5',
                  selected === m.id
                    ? 'border-[var(--signal)/30%] bg-[var(--signal)/5%]'
                    : 'border-border hover:border-[var(--signal)/15%] bg-card/50',
                ].join(' ')}
              >
                <div className="flex items-center gap-2.5">
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${color}`} />
                  <span className={`font-mono text-xs font-medium ${color}`}>{m.status}</span>
                  <Badge variant="secondary" className="font-mono text-[0.6rem]">{m.mode}</Badge>
                  <span className="ml-auto font-mono text-[0.65rem] text-muted-foreground">{m.id.slice(0, 12)}</span>
                </div>
                <p className="font-mono text-sm font-medium leading-tight">{m.title}</p>
                {m.objective && <p className="font-mono text-xs text-muted-foreground line-clamp-1">{m.objective}</p>}
                <div className="flex items-center gap-3 text-[0.65rem] font-mono text-muted-foreground">
                  {m.findings && m.findings.length > 0 && <span className="text-orange-400">{m.findings.length} finding{m.findings.length !== 1 ? 's' : ''}</span>}
                  {m.artifacts && m.artifacts.length > 0 && <span>{m.artifacts.length} artifact{m.artifacts.length !== 1 ? 's' : ''}</span>}
                  {m.events && m.events.length > 0 && <span>{m.events.length} tool event{m.events.length !== 1 ? 's' : ''}</span>}
                  <span className="ml-auto">{new Date(m.updatedAt).toLocaleDateString()}</span>
                </div>
              </button>
            )
          })}
        </section>

        {/* Detail panel */}
        <aside className="space-y-4">
          {!current ? (
            <div className="rounded-md border border-dashed border-border p-6 text-center">
              <p className="font-mono text-xs text-muted-foreground">Select a mission to inspect.</p>
            </div>
          ) : (
            <div className="rounded-md border border-[var(--signal)/20%] p-5 space-y-4">
              <div>
                <p className="font-mono text-xs text-muted-foreground mb-1">MISSION DETAIL</p>
                <p className="font-mono text-sm font-medium">{current.title}</p>
                <p className="font-mono text-[0.65rem] text-muted-foreground">{current.id}</p>
              </div>
              {current.objective && (
                <div>
                  <p className="font-mono text-[0.65rem] uppercase tracking-widest text-muted-foreground mb-1">Objective</p>
                  <p className="font-mono text-xs">{current.objective}</p>
                </div>
              )}
              {current.findings && current.findings.length > 0 && (
                <div>
                  <p className="font-mono text-[0.65rem] uppercase tracking-widest text-muted-foreground mb-2">Findings ({current.findings.length})</p>
                  <ul className="space-y-1">
                    {current.findings.map(f => (
                      <li key={f.id} className="flex items-center gap-2 font-mono text-xs">
                        <span className={`shrink-0 w-14 ${f.severity === 'critical' || f.severity === 'high' ? 'text-destructive' : f.severity === 'medium' ? 'text-orange-400' : 'text-muted-foreground'}`}>{f.severity}</span>
                        <span className="truncate">{f.title}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {current.artifacts && current.artifacts.length > 0 && (
                <div>
                  <p className="font-mono text-[0.65rem] uppercase tracking-widest text-muted-foreground mb-2">Artifacts</p>
                  <ul className="space-y-0.5">
                    {current.artifacts.map((a, i) => (
                      <li key={i} className="font-mono text-xs text-[var(--signal)] truncate">{a}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex items-center gap-2 pt-2 border-t border-border">
                <p className="font-mono text-[0.65rem] text-muted-foreground">
                  Created {new Date(current.createdAt).toLocaleString()}
                </p>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
