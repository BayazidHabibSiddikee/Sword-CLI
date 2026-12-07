/**
 * SecurityLabPage — Authorized security engagement workspace (Phase 5).
 * Shows active engagements, scope, findings summary, and tool status.
 * All offensive actions require authorization — this is surfaced prominently.
 */
import { Shield, AlertTriangle, Lock, Search, FileText, Wifi } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { useQuery } from '@tanstack/react-query'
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
        description="Authorized engagements, local tool readiness, evidence, and assessment reports. Active scan adapters are not connected yet."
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
            <p className="mt-1 font-mono text-[0.65rem] text-muted-foreground">This page detects local binaries only. It does not launch scans; engagement-aware execution adapters and evidence collection are a separate implementation step.</p>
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
              { n: 5, title: 'Active scan adapters', cmd: 'nmap / nikto / ffuf', desc: 'Inventory only in this build; active scan execution is not connected yet.' },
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
    </div>
  )
}
