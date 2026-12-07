/**
 * SecurityLabPage — Authorized security engagement workspace (Phase 5).
 * Shows active engagements, scope, findings summary, and tool status.
 * All offensive actions require authorization — this is surfaced prominently.
 */
import { Shield, AlertTriangle, Lock, Search, FileText, Wifi } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { apiFetch } from '@/lib/api'

interface ToolCard {
  name: string
  purpose: string
  installed: boolean
  requiresAuth: boolean
  icon: React.ComponentType<{ className?: string }>
  installHint?: string
}

const SECURITY_TOOLS: ToolCard[] = [
  { name: 'nmap',      purpose: 'Network & port scanning',      installed: false, requiresAuth: true, icon: Search,    installHint: 'sudo apt install nmap' },
  { name: 'web_search',purpose: 'Passive web intelligence',      installed: true,  requiresAuth: false, icon: Search },
  { name: 'nikto',     purpose: 'Web server assessment',         installed: false, requiresAuth: true, icon: Shield,   installHint: 'sudo apt install nikto' },
  { name: 'ffuf',      purpose: 'Web content discovery',         installed: false, requiresAuth: true, icon: Search,   installHint: 'sudo apt install ffuf' },
  { name: 'sslscan',   purpose: 'TLS configuration analysis',    installed: false, requiresAuth: false, icon: Lock,    installHint: 'sudo apt install sslscan' },
  { name: 'semgrep',   purpose: 'Static code analysis',          installed: false, requiresAuth: false, icon: FileText, installHint: 'pip install semgrep' },
  { name: 'gitleaks',  purpose: 'Secret detection in code',      installed: false, requiresAuth: false, icon: Lock,    installHint: 'sudo apt install gitleaks' },
  { name: 'trivy',     purpose: 'Dependency & container scan',   installed: false, requiresAuth: false, icon: Shield,  installHint: 'sudo apt install trivy' },
  { name: 'wireshark', purpose: 'Packet analysis (tshark)',       installed: false, requiresAuth: true, icon: Wifi,    installHint: 'sudo apt install tshark' },
]


function SecurityEngagements() {
  const queryClient = useQueryClient()
  const [target, setTarget] = useState('')
  const [authorizationStatement, setAuthorizationStatement] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')
  const engagements = useQuery({
    queryKey: ['security', 'engagements'],
    queryFn: () => apiFetch<{ engagements: Array<{ id: string; target: string; status: string; expiresAt: string; scans: Array<{ id: number; status: string; output: string; error: string | null }> }> }>('/api/security/engagements'),
    refetchInterval: 5000,
  })
  const create = useMutation({
    mutationFn: () => apiFetch('/api/security/engagements', {
      method: 'POST',
      body: JSON.stringify({ target: target.trim(), authorizationStatement: authorizationStatement.trim(), confirmAuthorization: true, durationHours: 4 }),
    }),
    onSuccess: () => {
      setTarget('')
      setAuthorizationStatement('')
      setConfirmed(false)
      setError('')
      void queryClient.invalidateQueries({ queryKey: ['security', 'engagements'] })
    },
    onError: (cause: Error) => setError(cause.message),
  })
  const scan = useMutation({
    mutationFn: (id: string) => apiFetch('/api/security/engagements/' + encodeURIComponent(id) + '/scans', {
      method: 'POST',
      body: JSON.stringify({ confirmScan: true }),
    }),
    onSuccess: () => {
      setError('')
      void queryClient.invalidateQueries({ queryKey: ['security', 'engagements'] })
    },
    onError: (cause: Error) => setError(cause.message),
  })

  return (
    <section className="mt-7 space-y-4">
      <div>
        <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Scoped Nmap adapter</p>
        <p className="mt-1 text-xs text-muted-foreground">Single-IP TCP connect + service detection, top 100 ports. Each engagement expires automatically within 24 hours. No CIDR sweeps, arbitrary flags, exploit modules, or unattended Cron scans.</p>
      </div>
      <form className="space-y-3 rounded-md border border-border p-4" onSubmit={event => {
        event.preventDefault()
        setError('')
        create.mutate()
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="font-mono text-muted-foreground">Target IP (one host only)</span>
            <input value={target} onChange={event => setTarget(event.target.value)} placeholder="192.0.2.10" required maxLength={64} className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-sm" />
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-mono text-muted-foreground">Authorization statement</span>
            <textarea value={authorizationStatement} onChange={event => setAuthorizationStatement(event.target.value)} placeholder="I have written authorization to assess this IP address under the agreed scope..." required minLength={40} maxLength={1200} rows={3} className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs" />
          </label>
        </div>
        <label className="flex items-start gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} className="mt-0.5" />
          I confirm I own this target or have written permission to test it, and the IP is within the approved scope
        </label>
        <button type="submit" disabled={!confirmed || !target.trim() || authorizationStatement.trim().length < 40 || create.isPending} className="rounded-md border border-[var(--signal)] px-3 py-2 font-mono text-xs text-[var(--signal)] disabled:opacity-40">
          {create.isPending ? 'Creating…' : 'Create 4-hour engagement'}
        </button>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </form>
      <div className="space-y-2">
        {engagements.isLoading && <p className="text-xs text-muted-foreground">Loading engagements…</p>}
        {engagements.data?.engagements.map(item => (
          <div key={item.id} className="space-y-3 rounded-md border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-mono text-xs font-medium">{item.target}</p>
                <p className="font-mono text-[0.65rem] text-muted-foreground">Expires {new Date(item.expiresAt).toLocaleString()} · {item.id.slice(0, 8)}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={item.status === 'active' ? 'secondary' : 'outline'}>{item.status}</Badge>
                <button type="button" disabled={item.status !== 'active' || scan.isPending} onClick={() => {
                  if (window.confirm('Run the fixed Nmap TCP connect + service scan against ' + item.target + '? Confirm the written authorization is still valid.')) scan.mutate(item.id)
                }} className="rounded-md border border-border px-2.5 py-1.5 font-mono text-[0.65rem] disabled:opacity-40">
                  {scan.isPending ? 'Scanning…' : 'Run approved scan'}
                </button>
              </div>
            </div>
            {item.scans.map(run => (
              <div key={run.id} className="space-y-1 border-t border-border pt-2">
                <p className="font-mono text-[0.65rem] text-muted-foreground">Run #{run.id} · {run.status}</p>
                {run.error && <p className="text-xs text-destructive">{run.error}</p>}
                {run.output && <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-muted/40 p-2 font-mono text-[0.65rem]">{run.output}</pre>}
              </div>
            ))}
          </div>
        ))}
        {engagements.isError && <p role="alert" className="text-xs text-destructive">{(engagements.error as Error).message}</p>}
        {!engagements.isLoading && !engagements.data?.engagements.length && <p className="text-xs text-muted-foreground">No engagements created.</p>}
      </div>
    </section>
  )
}

export default function SecurityLabPage() {
  const inventory = useQuery({
    queryKey: ['security', 'tools'],
    queryFn: () => apiFetch<{ data: { tools: Array<{ name: string; installed: boolean; executable: string | null }> } }>('/api/agent/security-tools').then(r => r.data.tools),
    refetchInterval: 60000,
  })
  const detected = new Map((inventory.data ?? []).map(tool => [tool.name, tool]))
  const installed = SECURITY_TOOLS.filter(t => t.name === 'web_search' || detected.get(t.name)?.installed).length
  const total = SECURITY_TOOLS.length

  return (
    <div>
      <PageHeader
        title="Security Lab"
        description="Authorized engagements, local tool readiness, and bounded assessment execution."
      />

      {/* Auth notice — always visible */}
      <div className="mb-6 flex items-start gap-3 rounded-md border border-orange-500/30 bg-orange-500/5 p-4">
        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-orange-400" />
        <div className="space-y-1">
          <p className="font-mono text-sm font-medium text-orange-300">Authorization required for all active testing</p>
          <p className="font-mono text-xs text-muted-foreground">
            Only perform security assessments on systems you own or have explicit written authorization to test.
            Create an engagement first: in the terminal type <code className="text-[var(--signal)]">/mission new My audit --mode security</code>
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Tool inventory */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Tool inventory</p>
            <Badge variant="secondary" className="font-mono text-[0.6rem]">{installed}/{total} installed</Badge>
          </div>
          <div className="space-y-1.5">
            {SECURITY_TOOLS.map(tool => {
              const live = detected.get(tool.name)
              const ready = tool.name === 'web_search' || Boolean(live?.installed)
              return (
              <div key={tool.name}
                className="flex items-center gap-3 rounded-md border border-border p-3">
                <tool.icon className={`h-3.5 w-3.5 shrink-0 ${ready ? 'text-[var(--signal)]' : 'text-muted-foreground/40'}`} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-medium">{tool.name}</span>
                    {tool.requiresAuth && (
                      <span className="rounded-sm border border-orange-500/30 px-1 font-mono text-[0.55rem] text-orange-400">auth</span>
                    )}
                  </div>
                  <p className="font-mono text-[0.65rem] text-muted-foreground">{tool.purpose}</p>
                  {!ready && tool.installHint && <p className="mt-1 font-mono text-[0.6rem] text-muted-foreground/70">{tool.installHint}</p>}
                </div>
                {ready ? (
                  <span className="font-mono text-[0.65rem] text-[var(--signal)]">{inventory.isLoading ? 'checking…' : 'detected'}</span>
                ) : (
                  <span className="font-mono text-[0.65rem] text-muted-foreground/50">not installed</span>
                )}
              </div>
              )
            })}
          </div>
          {inventory.isError && <p className="text-xs text-destructive">Tool detection unavailable: {(inventory.error as Error).message}</p>}
          <div className="rounded-md border border-dashed border-border p-3">
            <p className="font-mono text-xs font-medium">Integration status</p>
            <p className="mt-1 font-mono text-[0.65rem] text-muted-foreground">The first active adapter is a fixed Nmap profile. It requires a time-bounded engagement and a separate scan confirmation; other tools remain inventory-only.</p>
          </div>
          <div className="rounded-md border border-dashed border-border p-3">
            <p className="font-mono text-xs text-muted-foreground mb-1.5">Install hints</p>
            <p className="font-mono text-xs text-muted-foreground">Examples are shown beside missing tools. Package availability varies by distribution; refresh this page after installing.</p>
          </div>
        </section>

        {/* Workflow guide */}
        <section className="space-y-3">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Authorized workflow</p>
          <ol className="space-y-3">
            {[
              { n: 1, title: 'Audit local source code', cmd: '/code-audit', desc: 'Read-only local analysis; no remote target traffic.' },
              { n: 2, title: 'Create an engagement', cmd: '/mission new "Site audit" --mode security', desc: 'For authorized remote work: define targets, exclusions, authorization reference, and time window.' },
              { n: 3, title: 'Switch to security mode', cmd: '/mode security', desc: 'Loads network-recon, web-security, and forensics skills.' },
              { n: 4, title: 'Passive recon first', cmd: 'DNS / WHOIS / certificate checks', desc: 'Keep passive information gathering separate from active probing.' },
              { n: 5, title: 'Active scan adapters', cmd: 'nmap / nikto / ffuf', desc: 'Fixed, single-IP Nmap profile below; Nikto and FFUF remain inventory-only.' },
              { n: 6, title: 'Export report', cmd: '/mission report <id>', desc: 'Export the current engagement report from the TUI.' },
            ].map(step => (
              <li key={step.n} className="flex gap-3">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--signal)/30%] font-mono text-[0.65rem] text-[var(--signal)]">{step.n}</span>
                <div className="space-y-0.5">
                  <p className="font-mono text-xs font-medium">{step.title}</p>
                  <code className="block font-mono text-[0.65rem] text-[var(--signal)]">{step.cmd}</code>
                  <p className="font-mono text-[0.65rem] text-muted-foreground">{step.desc}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>
      <SecurityEngagements />
    </div>
  )
}
