import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Loader2, Settings2, Plus, Trash2, Save } from 'lucide-react'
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
  const [mcpDraft, setMcpDraft] = useState<AgentMcpServer[] | null>(null)
  const [newMcp, setNewMcp] = useState({ name: '', command: '', args: '' })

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
    queryFn: () => apiFetch<{ modelId: string; displayName: string; platform: string }[]>('/api/models'),
  })
  const mcp = useQuery({
    queryKey: ['agent', 'mcp'],
    queryFn: getMcpConfig,
  })

  const mcpServers = mcpDraft ?? mcp.data?.servers ?? []
  const setMcpServers = (update: AgentMcpServer[] | ((servers: AgentMcpServer[]) => AgentMcpServer[])) => {
    setMcpDraft(previous => {
      const current = previous ?? mcp.data?.servers ?? []
      return typeof update === 'function' ? update(current) : update
    })
  }

  const saveMcp = useMutation({
    mutationFn: async (servers: AgentMcpServer[]) => {
      const saved = await putMcpConfig(servers)
      await reloadMcp()
      return saved
    },
    onSuccess: () => {
      setMcpDraft(null)
      qc.invalidateQueries({ queryKey: ['agent', 'mcp'] })
      qc.invalidateQueries({ queryKey: ['agent', 'tools'] })
    },
  })

  const items = sessions.data?.sessions ?? []

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Agent Configuration"
        description="Configure existing agent sessions and machine-wide MCP servers. Create and execute agent work from the TUI."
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

      <section className="rounded-xl border bg-card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Shared MCP servers</h2>
            <p className="mt-1 text-xs text-muted-foreground">Saved to the machine-wide Sword config and loaded by the root TUI. Project-specific TUI config still takes precedence.</p>
          </div>
          <Badge variant="secondary">{mcpServers.length} configured</Badge>
        </div>
        {mcp.isLoading && <p className="text-xs text-muted-foreground">Loading MCP configuration…</p>}
        {mcp.isError && <p className="text-xs text-destructive">{(mcp.error as Error).message}</p>}
        <div className="space-y-2">
          {mcpServers.map((server, index) => (
            <div key={index} className="grid gap-2 rounded-lg border p-3 md:grid-cols-[1fr_1fr_1.5fr_auto]">
              <input className="h-9 min-w-0 rounded-md border bg-background px-3 text-xs" value={server.name} aria-label="MCP server name" onChange={e => setMcpServers(prev => prev.map((item, i) => i === index ? { ...item, name: e.target.value } : item))} placeholder="Server name" />
              <input className="h-9 min-w-0 rounded-md border bg-background px-3 text-xs" value={server.command} aria-label="MCP command" onChange={e => setMcpServers(prev => prev.map((item, i) => i === index ? { ...item, command: e.target.value } : item))} placeholder="Command (node, npx…)" />
              <input className="h-9 min-w-0 rounded-md border bg-background px-3 text-xs" value={(server.args ?? []).join(' ')} aria-label="MCP arguments" onChange={e => setMcpServers(prev => prev.map((item, i) => i === index ? { ...item, args: e.target.value.split(/\s+/).filter(Boolean) } : item))} placeholder="Arguments" />
              <Button variant="ghost" size="icon" aria-label={`Remove ${server.name}`} onClick={() => setMcpServers(prev => prev.filter((_, i) => i !== index))}><Trash2 className="size-4" /></Button>
            </div>
          ))}
          <div className="grid gap-2 rounded-lg border border-dashed p-3 md:grid-cols-[1fr_1fr_1.5fr_auto]">
            <input className="h-9 min-w-0 rounded-md border bg-background px-3 text-xs" value={newMcp.name} onChange={e => setNewMcp(prev => ({ ...prev, name: e.target.value }))} placeholder="New server name" />
            <input className="h-9 min-w-0 rounded-md border bg-background px-3 text-xs" value={newMcp.command} onChange={e => setNewMcp(prev => ({ ...prev, command: e.target.value }))} placeholder="Command" />
            <input className="h-9 min-w-0 rounded-md border bg-background px-3 text-xs" value={newMcp.args} onChange={e => setNewMcp(prev => ({ ...prev, args: e.target.value }))} placeholder="Arguments (space-separated)" />
            <Button variant="outline" size="sm" disabled={!newMcp.name.trim() || !newMcp.command.trim()} onClick={() => {
              setMcpServers(prev => [...prev, { name: newMcp.name.trim(), command: newMcp.command.trim(), args: newMcp.args.trim() ? newMcp.args.trim().split(/\s+/) : [] }])
              setNewMcp({ name: '', command: '', args: '' })
            }}><Plus className="mr-1 size-3.5" /> Add</Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-muted-foreground">Keep secrets in environment variables; use {'${env:NAME}'} references rather than literal tokens.</p>
          <Button size="sm" disabled={mcp.isLoading || saveMcp.isPending} onClick={() => saveMcp.mutate(mcpServers)}>
            {saveMcp.isPending ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <Save className="mr-1 size-3.5" />} Save MCP configuration
          </Button>
        </div>
        {saveMcp.isError && <p className="text-xs text-destructive">{(saveMcp.error as Error).message}</p>}
        {saveMcp.isSuccess && <p className="text-xs text-[var(--signal)]">MCP configuration saved and reloaded.</p>}
      </section>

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
              <p className="text-xs text-muted-foreground">Its model, system prompt, turn limits, and denied-tool policy will appear here.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
