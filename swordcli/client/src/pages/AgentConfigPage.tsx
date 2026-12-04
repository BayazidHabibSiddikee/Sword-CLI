import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Loader2, Settings2, Wrench } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { apiFetch } from '@/lib/api'
import {
  getMcpConfig, getSession, listSessions, putMcpConfig, reloadMcp,
  type AgentMcpServer,
} from '@/lib/agent'
import { SessionSettings } from './AgentPage'

export default function AgentConfigPage() {
  const qc = useQueryClient()
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const sessions = useQuery({
    queryKey: ['agent', 'sessions'],
    queryFn: listSessions,
  })
  const selected = useQuery({
    queryKey: ['agent', 'session', selectedId],
    queryFn: () => getSession(selectedId!),
    enabled: Boolean(selectedId),
  })
  const models = useQuery({
    queryKey: ['agent', 'models'],
    queryFn: () => apiFetch<any[]>('/api/models'),
  })
  const mcp = useQuery({
    queryKey: ['agent', 'mcp'],
    queryFn: getMcpConfig,
  })

  const saveMcp = useMutation({
    mutationFn: async (servers: AgentMcpServer[]) => {
      const saved = await putMcpConfig(servers)
      await reloadMcp()
      return saved
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agent', 'mcp'] })
      qc.invalidateQueries({ queryKey: ['agent', 'tools'] })
    },
  })

  const items = sessions.data?.sessions ?? []

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Agent Configuration"
        description="Configure existing agent sessions, model defaults, system prompts, tool restrictions, and shared MCP servers. Agent execution stays in the TUI."
      />

      <div className="rounded-xl border border-[var(--signal)/25%] bg-[var(--signal)/5%] p-4 flex items-start gap-3">
        <Bot className="mt-0.5 size-4 shrink-0 text-[var(--signal)]" />
        <div className="space-y-1">
          <p className="text-sm font-medium">Configure here. Execute in the terminal.</p>
          <p className="text-xs text-muted-foreground">
            Create and run agent sessions from the Sword TUI. Select an existing session below to adjust its model, prompt, limits, and denied tools.
          </p>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
        <section className="rounded-xl border bg-card p-3 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium">Agent sessions</h2>
            <Badge variant="secondary">{items.length}</Badge>
          </div>
          {sessions.isLoading && <p className="text-xs text-muted-foreground">Loading sessions…</p>}
          {sessions.isError && <p className="text-xs text-destructive">{(sessions.error as Error).message}</p>}
          {!sessions.isLoading && items.length === 0 && (
            <p className="rounded-lg border border-dashed p-4 text-xs text-muted-foreground">
              No sessions yet. Start Sword in your terminal to create the first agent session.
            </p>
          )}
          <div className="space-y-1">
            {items.map(session => (
              <button
                key={session.id}
                onClick={() => setSelectedId(session.id)}
                className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${selectedId === session.id ? 'border-[var(--signal)/40%] bg-[var(--signal)/8%]' : 'border-transparent hover:bg-accent'}`}
              >
                <span className="block truncate text-xs font-medium">{session.title || session.id.slice(0, 8)}</span>
                <span className="mt-1 block truncate text-[10px] text-muted-foreground">{session.model || 'automatic model'} · {session.workdir}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="min-w-0 space-y-4">
          {selected.isLoading && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading configuration…</div>
          )}
          {selected.isError && <p className="text-sm text-destructive">{(selected.error as Error).message}</p>}
          {selected.data && (
            <SessionSettings
              session={selected.data}
              models={models.data ?? []}
              mcpServers={mcp.data?.servers ?? []}
              onMcp={(servers) => saveMcp.mutateAsync(servers)}
              mcpBusy={saveMcp.isPending}
              onSaved={() => {
                qc.invalidateQueries({ queryKey: ['agent', 'sessions'] })
                qc.invalidateQueries({ queryKey: ['agent', 'session', selectedId] })
              }}
              onClose={() => setSelectedId(null)}
            />
          )}
          {!selected.data && !selected.isLoading && (
            <div className="rounded-xl border border-dashed p-8 text-center space-y-2">
              <Settings2 className="mx-auto size-5 text-muted-foreground" />
              <p className="text-sm font-medium">Select an agent session</p>
              <p className="text-xs text-muted-foreground">Its model, system prompt, tool policy, and shared MCP configuration will appear here.</p>
            </div>
          )}
          {saveMcp.isError && <p className="text-xs text-destructive">{(saveMcp.error as Error).message}</p>}
          {saveMcp.isSuccess && <p className="text-xs text-[var(--signal)]">MCP configuration saved and reloaded.</p>}
        </section>
      </div>
    </div>
  )
}
