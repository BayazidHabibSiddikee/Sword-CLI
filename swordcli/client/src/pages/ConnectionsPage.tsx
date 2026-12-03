import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Ban, CheckCircle2, Loader2, Plus, Send, Trash2,
  MessageCircle, Webhook, Mail, Terminal, Hash, Zap,
} from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  PLATFORMS, deleteChannel, listChannels, saveChannel, sendChannel, verifyChannel,
  type ChannelConnection, type Platform,
} from '@/lib/channels'

// ── Platform registry with icons + terminal-green colour tokens ──────────────
const PLATFORM_META: Record<Platform, {
  Icon: React.ComponentType<{ className?: string }>
  color: string        // tailwind text-* class
  ring: string         // tailwind ring-* / border-* class
  bg: string           // tailwind bg-* class (subtle)
  description: string
}> = {
  telegram: {
    Icon: MessageCircle,
    color: 'text-[oklch(0.82_0.17_150)]',
    ring: 'border-[oklch(0.82_0.17_150/40%)]',
    bg: 'bg-[oklch(0.82_0.17_150/6%)]',
    description: 'Send agent output to any Telegram chat or channel.',
  },
  discord: {
    Icon: Hash,
    color: 'text-[oklch(0.72_0.14_265)]',
    ring: 'border-[oklch(0.72_0.14_265/40%)]',
    bg: 'bg-[oklch(0.72_0.14_265/6%)]',
    description: 'Post to Discord via a webhook URL.',
  },
  slack: {
    Icon: Zap,
    color: 'text-[oklch(0.80_0.14_55)]',
    ring: 'border-[oklch(0.80_0.14_55/40%)]',
    bg: 'bg-[oklch(0.80_0.14_55/6%)]',
    description: 'Post to Slack via an incoming webhook.',
  },
  webhook: {
    Icon: Webhook,
    color: 'text-[oklch(0.66_0_0)]',
    ring: 'border-[oklch(0.66_0_0/40%)]',
    bg: 'bg-[oklch(0.66_0_0/6%)]',
    description: 'Send JSON payloads to any HTTPS endpoint.',
  },
  gmail: {
    Icon: Mail,
    color: 'text-[oklch(0.72_0.18_28)]',
    ring: 'border-[oklch(0.72_0.18_28/40%)]',
    bg: 'bg-[oklch(0.72_0.18_28/6%)]',
    description: 'Email agent output to any address.',
  },
  mcp: {
    Icon: Terminal,
    color: 'text-[oklch(0.82_0.17_150)]',
    ring: 'border-[oklch(0.82_0.17_150/40%)]',
    bg: 'bg-[oklch(0.82_0.17_150/6%)]',
    description: 'Connect an MCP server via URL or stdio command.',
  },
}

const FIELD = [
  'h-9 w-full rounded border border-input bg-transparent px-3',
  'font-mono text-sm shadow-xs outline-none',
  'focus-visible:border-[var(--signal)] focus-visible:ring-2 focus-visible:ring-[var(--signal)/30%]',
  'transition-colors',
].join(' ')

export default function ConnectionsPage() {
  const qc = useQueryClient()
  const channels = useQuery({ queryKey: ['channels'], queryFn: listChannels })

  const [platform, setPlatform] = useState<Platform>('telegram')
  const [label, setLabel] = useState('')
  const [target, setTarget] = useState('')
  const [agentId, setAgentId] = useState('main')
  const [secret, setSecret] = useState('')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [note, setNote] = useState<Record<string, string>>({})
  const [mcpUrl, setMcpUrl] = useState('')
  const [mcpCommand, setMcpCommand] = useState('')
  const [mcpArgs, setMcpArgs] = useState('')
  const [mcpEnv, setMcpEnv] = useState('')

  const spec = PLATFORMS.find(p => p.value === platform)!
  const meta = PLATFORM_META[platform]

  const create = useMutation({
    mutationFn: () => saveChannel({ platform, label: label || undefined, target, agentId, secret: secret || undefined, mcpUrl, mcpCommand, mcpArgs, mcpEnv }),
    onSuccess: () => {
      setLabel(''); setTarget(''); setSecret(''); setMcpUrl(''); setMcpCommand(''); setMcpArgs(''); setMcpEnv('')
      qc.invalidateQueries({ queryKey: ['channels'] })
    },
  })

  const remove = useMutation({
    mutationFn: deleteChannel,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['channels'] }),
  })

  const verify = useMutation({
    mutationFn: verifyChannel,
    onSuccess: (data, id) => setNote(prev => ({ ...prev, [id]: `${data.ok ? '✓' : '✗'} ${data.detail}` })),
    onError: (error, id) => setNote(prev => ({ ...prev, [id]: `✗ ${(error as Error).message}` })),
  })

  const send = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) => sendChannel(id, text),
    onSuccess: (data, { id }) => setNote(prev => ({ ...prev, [id]: `✓ sent${data.messageId ? ` (id ${data.messageId})` : ''}` })),
    onError: (error, { id }) => setNote(prev => ({ ...prev, [id]: `✗ ${(error as Error).message}` })),
  })

  const items: ChannelConnection[] = channels.data?.connections ?? []

  return (
    <div>
      <PageHeader
        title="Connections"
        description="Route agent output to Telegram, Discord, Slack, webhooks, Gmail, or MCP servers. Tokens stored locally, never returned."
      />

      <div className="space-y-8">

        {/* ── Platform picker ──────────────────────────────────────────── */}
        <section className="space-y-3">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Select platform</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {PLATFORMS.map(p => {
              const m = PLATFORM_META[p.value]
              const active = platform === p.value
              return (
                <button
                  key={p.value}
                  onClick={() => setPlatform(p.value)}
                  className={[
                    'flex flex-col items-center gap-1.5 rounded-md border px-3 py-3',
                    'text-xs font-mono transition-all duration-150 cursor-pointer',
                    active
                      ? `${m.ring} ${m.bg} ${m.color} ring-1 ring-inset ring-[var(--signal)/20%]`
                      : 'border-border text-muted-foreground hover:border-[var(--signal)/40%] hover:text-foreground',
                  ].join(' ')}
                  aria-pressed={active}
                >
                  <m.Icon className={`h-4 w-4 ${active ? m.color : ''}`} />
                  {p.label}
                </button>
              )
            })}
          </div>
          <p className="text-xs text-muted-foreground font-mono">{meta.description}</p>
        </section>

        {/* ── Add form ─────────────────────────────────────────────────── */}
        <section className={`rounded-md border p-5 space-y-4 transition-colors ${meta.ring} ${meta.bg}`}>
          <div className="flex items-center gap-2">
            <meta.Icon className={`h-4 w-4 ${meta.color}`} />
            <span className="text-sm font-mono font-medium">Configure {spec.label}</span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="agentId" className="text-xs font-mono text-muted-foreground">Agent id</Label>
              <Input id="agentId" className={FIELD} value={agentId}
                onChange={e => setAgentId(e.target.value)} placeholder="main" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="label" className="text-xs font-mono text-muted-foreground">Label (optional)</Label>
              <Input id="label" className={FIELD} value={label}
                onChange={e => setLabel(e.target.value)} placeholder="Team channel" />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="target" className="text-xs font-mono text-muted-foreground">
                {platform === 'telegram' ? 'Chat id or @channel' : platform === 'gmail' ? 'Email address' : 'Destination URL'}
              </Label>
              <Input id="target" className={FIELD} value={target}
                onChange={e => setTarget(e.target.value)} placeholder={spec.targetHint} />
            </div>

            {spec.needsToken && platform !== 'mcp' && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="secret" className="text-xs font-mono text-muted-foreground">
                  {platform === 'telegram' ? 'Bot token (from @BotFather)' : 'Secret token'}
                </Label>
                <Input id="secret" type="password" className={FIELD} value={secret}
                  onChange={e => setSecret(e.target.value)}
                  placeholder={platform === 'telegram' ? '123456:ABC-DEF…' : '••••••••'}
                  autoComplete="off" />
              </div>
            )}

            {platform === 'mcp' && (
              <>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="mcpUrl" className="text-xs font-mono text-muted-foreground">MCP server URL (SSE)</Label>
                  <Input id="mcpUrl" className={FIELD} value={mcpUrl}
                    onChange={e => setMcpUrl(e.target.value)} placeholder="http://localhost:8000/sse" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="mcpCommand" className="text-xs font-mono text-muted-foreground">Stdio command</Label>
                  <Input id="mcpCommand" className={FIELD} value={mcpCommand}
                    onChange={e => setMcpCommand(e.target.value)} placeholder="python server.py" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="mcpArgs" className="text-xs font-mono text-muted-foreground">Args</Label>
                  <Input id="mcpArgs" className={FIELD} value={mcpArgs}
                    onChange={e => setMcpArgs(e.target.value)} placeholder="--port 8080" />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="mcpEnv" className="text-xs font-mono text-muted-foreground">Env vars (KEY=VALUE …)</Label>
                  <Input id="mcpEnv" className={FIELD} value={mcpEnv}
                    onChange={e => setMcpEnv(e.target.value)} placeholder="API_KEY=sk-…" />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="secret" className="text-xs font-mono text-muted-foreground">Auth token (optional)</Label>
                  <Input id="secret" type="password" className={FIELD} value={secret}
                    onChange={e => setSecret(e.target.value)} placeholder="Bearer token for the MCP server" autoComplete="off" />
                </div>
              </>
            )}
          </div>

          <div className="flex items-center gap-3 pt-1">
            <Button
              className="font-mono text-xs"
              disabled={!target.trim() || (spec.needsToken && platform !== 'mcp' && !secret.trim()) || create.isPending}
              onClick={() => create.mutate()}
            >
              {create.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              Add connection
            </Button>
            {create.isError && (
              <p className="text-xs text-destructive font-mono">{(create.error as Error).message}</p>
            )}
          </div>
        </section>

        {/* ── Existing connections ──────────────────────────────────────── */}
        <section className="space-y-2">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground">
            Active connections {items.length > 0 && <span className="text-[var(--signal)]">({items.length})</span>}
          </p>

          {channels.isLoading && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </div>
          )}
          {channels.isError && (
            <p className="text-sm text-destructive font-mono">{(channels.error as Error).message}</p>
          )}
          {channels.isSuccess && items.length === 0 && (
            <div className="rounded-md border border-dashed border-border p-8 text-center space-y-1">
              <p className="text-sm text-muted-foreground font-mono">No connections yet.</p>
              <p className="text-xs text-muted-foreground">Pick a platform above and add one.</p>
            </div>
          )}

          {items.map(conn => {
            const m = PLATFORM_META[conn.platform as Platform] ?? PLATFORM_META.webhook
            return (
              <div key={conn.id}
                className={`rounded-md border p-4 space-y-3 transition-colors ${m.ring} ${m.bg}`}>
                {/* Header row */}
                <div className="flex flex-wrap items-center gap-2">
                  <m.Icon className={`h-3.5 w-3.5 ${m.color} shrink-0`} />
                  <Badge variant="secondary" className={`font-mono text-xs ${m.color}`}>
                    {conn.platform}
                  </Badge>
                  {conn.label && (
                    <span className="text-sm font-medium">{conn.label}</span>
                  )}
                  <span className="text-xs text-muted-foreground font-mono flex-1 truncate">{conn.target}</span>
                  <span className={`ml-auto text-[10px] font-mono ${conn.hasSecret ? 'text-[var(--signal)]' : 'text-muted-foreground'}`}>
                    {conn.hasSecret ? '● token set' : '○ no token'}
                  </span>
                  <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0"
                    aria-label={`Remove ${conn.label || conn.platform}`}
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(conn.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>

                {/* Session key */}
                <p className="font-mono text-[10px] text-muted-foreground break-all leading-relaxed
                              bg-muted/40 rounded px-2 py-1">
                  {conn.session}
                </p>

                {/* Send row */}
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    className={`${FIELD} flex-1 min-w-0`}
                    value={drafts[conn.id] ?? ''}
                    onChange={e => setDrafts(prev => ({ ...prev, [conn.id]: e.target.value }))}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && (drafts[conn.id] ?? '').trim()) {
                        send.mutate({ id: conn.id, text: drafts[conn.id] })
                      }
                    }}
                    placeholder="Test message…"
                    aria-label={`Message to ${conn.label || conn.platform}`}
                  />
                  <Button variant="outline" size="sm" className="font-mono text-xs shrink-0"
                    disabled={verify.isPending}
                    onClick={() => verify.mutate(conn.id)}>
                    {verify.isPending
                      ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      : <CheckCircle2 className="h-3.5 w-3.5" />}
                    Verify
                  </Button>
                  <Button size="sm" className="font-mono text-xs shrink-0"
                    disabled={!(drafts[conn.id] ?? '').trim() || send.isPending}
                    onClick={() => send.mutate({ id: conn.id, text: drafts[conn.id] })}>
                    {send.isPending
                      ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      : <Send className="h-3.5 w-3.5" />}
                    Send
                  </Button>
                </div>

                {note[conn.id] && (
                  <p className={`text-xs font-mono flex items-center gap-1.5 ${
                    note[conn.id].startsWith('✓') ? 'text-[var(--signal)]' : 'text-destructive'
                  }`}>
                    {note[conn.id].startsWith('✗') && <Ban className="h-3 w-3 shrink-0" />}
                    {note[conn.id]}
                  </p>
                )}
              </div>
            )
          })}
        </section>
      </div>
    </div>
  )
}
