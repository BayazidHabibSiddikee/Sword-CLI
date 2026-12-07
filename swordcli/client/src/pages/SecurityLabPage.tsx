import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle, CheckCircle2, Clock3, FileText, Loader2, Lock,
  RefreshCw, Search, Shield, Wifi, XCircle,
} from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  getSecurityScan,
  getSecurityTools,
  listSecurityScans,
  runSecurityScan,
  type SecurityFinding,
  type SecurityScanner,
  type SecurityScan,
  type SecurityToolCapability,
} from '@/lib/security'

const SCANNER_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  semgrep: FileText,
  gitleaks: Lock,
  trivy: Shield,
  nmap: Search,
  tshark: Wifi,
}

const SCANNER_OPTIONS: SecurityScanner[] = ['semgrep', 'gitleaks', 'trivy']

function formatTime(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

function severityClass(severity: string): string {
  switch (severity.toLowerCase()) {
    case 'critical':
    case 'high':
      return 'text-destructive'
    case 'medium':
      return 'text-orange-400'
    case 'low':
    case 'info':
      return 'text-[var(--signal)]'
    default:
      return 'text-muted-foreground'
  }
}

export default function SecurityLabPage() {
  const queryClient = useQueryClient()
  const [workdir, setWorkdir] = useState('')
  const [scanner, setScanner] = useState<SecurityScanner>('gitleaks')
  const [approved, setApproved] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const toolsQuery = useQuery({
    queryKey: ['security-tools'],
    queryFn: getSecurityTools,
    retry: false,
  })
  const scansQuery = useQuery({
    queryKey: ['security-scans'],
    queryFn: listSecurityScans,
    refetchInterval: 5_000,
    retry: false,
  })
  const scanQuery = useQuery({
    queryKey: ['security-scan', selectedId],
    queryFn: () => getSecurityScan(selectedId!),
    enabled: Boolean(selectedId),
    refetchInterval: 5_000,
    retry: false,
  })
  const tools = toolsQuery.data?.tools ?? []
  const scans = scansQuery.data ?? []
  const selectedScan = scans.find((scan) => scan.id === selectedId) ?? null
  const activeScanner = tools.find((tool) => tool.name === scanner)
  const enabledScanners = SCANNER_OPTIONS.filter((name) =>
    tools.some((tool) => tool.name === name && tool.executionAllowed),
  )

  const scanMutation = useMutation({
    mutationFn: runSecurityScan,
    onSuccess: ({ scan }) => {
      setSelectedId(scan.id)
      setApproved(false)
      void queryClient.invalidateQueries({ queryKey: ['security-scans'] })
      void queryClient.invalidateQueries({ queryKey: ['security-scan', scan.id] })
      void queryClient.invalidateQueries({ queryKey: ['security-tools'] })
    },
  })

  function submitScan(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    scanMutation.mutate({ tool: scanner, workdir, approved: true })
  }

  return (
    <div>
      <PageHeader
        title="Security Lab"
        description="Local, read-only source and dependency checks with persistent, evidence-linked findings."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void queryClient.invalidateQueries({ queryKey: ['security-tools'] })
              void queryClient.invalidateQueries({ queryKey: ['security-scans'] })
            }}
            aria-label="Refresh security status"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        }
      />

      <div className="mb-6 flex items-start gap-3 rounded-md border border-orange-500/30 bg-orange-500/5 p-4">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-400" />
        <div className="space-y-1">
          <p className="font-mono text-sm font-medium text-orange-300">Local scans only</p>
          <p className="font-mono text-xs text-muted-foreground">
            Every run requires your confirmation and executes in a network-isolated sandbox with the selected workspace mounted read-only.
            Nmap and packet-capture execution are not enabled here; remote-target testing remains outside this interface.
          </p>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="space-y-6">
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Detected capabilities</p>
              <Badge variant="secondary" className="font-mono text-[0.6rem]">
                {tools.filter((tool) => tool.detected).length}/{tools.length} detected
              </Badge>
            </div>
            {toolsQuery.isLoading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
            {toolsQuery.isError && (
              <p role="alert" className="rounded-md border border-destructive/30 p-3 font-mono text-xs text-destructive">
                Could not detect tools: {toolsQuery.error.message}
              </p>
            )}
            <div className="space-y-1.5">
              {tools.map((tool) => <ToolCard key={tool.name} tool={tool} />)}
            </div>
            {toolsQuery.data && (
              <p className="font-mono text-[0.65rem] text-muted-foreground">
                Sandbox: {toolsQuery.data.sandbox}
              </p>
            )}
          </section>

          <section className="space-y-3">
            <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Run a local scan</p>
            <form onSubmit={submitScan} className="space-y-3 rounded-md border border-border bg-card/40 p-4">
              <label className="block space-y-1">
                <span className="font-mono text-[0.68rem] text-muted-foreground">Scanner</span>
                <select
                  value={scanner}
                  onChange={(event) => setScanner(event.target.value as SecurityScanner)}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 font-mono text-xs"
                >
                  {SCANNER_OPTIONS.map((name) => {
                    const capability = tools.find((tool) => tool.name === name)
                    return (
                      <option key={name} value={name} disabled={!capability?.executionAllowed}>
                        {name}{capability?.executionAllowed ? '' : ' — unavailable'}
                      </option>
                    )
                  })}
                </select>
                <span className="block font-mono text-[0.62rem] text-muted-foreground">
                  {activeScanner?.policy ?? 'Capability detection is loading.'}
                </span>
              </label>
              <label className="block space-y-1">
                <span className="font-mono text-[0.68rem] text-muted-foreground">Absolute local project directory</span>
                <Input
                  value={workdir}
                  onChange={(event) => setWorkdir(event.target.value)}
                  required
                  placeholder="/home/user/project"
                />
              </label>
              {scanner === 'semgrep' && (
                <p className="font-mono text-[0.62rem] text-muted-foreground">
                  Semgrep requires a local .semgrep.yml or semgrep.yml rules file. Registry rules are not fetched.
                </p>
              )}
              {scanner === 'trivy' && (
                <p className="font-mono text-[0.62rem] text-muted-foreground">
                  Trivy uses cached databases only. Missing databases cause the scan to fail; no update is attempted.
                </p>
              )}
              <label className="flex items-start gap-2 font-mono text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={approved}
                  onChange={(event) => setApproved(event.target.checked)}
                  className="mt-0.5 accent-[var(--signal)]"
                />
                <span>I approve a read-only scan of this exact local directory. Results will be saved in scan history.</span>
              </label>
              {scanMutation.isError && (
                <p role="alert" className="font-mono text-xs text-destructive">{scanMutation.error.message}</p>
              )}
              {scanMutation.data?.scan.status === 'failed' && (
                <p role="alert" className="font-mono text-xs text-destructive">{scanMutation.data.scan.error}</p>
              )}
              <Button
                type="submit"
                disabled={
                  scanMutation.isPending ||
                  !approved ||
                  !workdir.trim() ||
                  !activeScanner?.executionAllowed ||
                  enabledScanners.length === 0
                }
              >
                {scanMutation.isPending ? <Loader2 className="animate-spin" /> : <Shield />}
                {scanMutation.isPending ? 'Scanning…' : 'Start approved scan'}
              </Button>
            </form>
          </section>
        </div>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Scan history</p>
            {scansQuery.isFetching && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
          </div>
          {scansQuery.isError && (
            <p role="alert" className="rounded-md border border-destructive/30 p-3 font-mono text-xs text-destructive">
              Could not load scan history: {scansQuery.error.message}
            </p>
          )}
          {scans.length === 0 && scansQuery.isSuccess && (
            <div className="rounded-md border border-dashed border-border p-8 text-center font-mono text-xs text-muted-foreground">
              No scans recorded.
            </div>
          )}
          <div className="space-y-2">
            {scans.map((scan) => (
              <ScanCard
                key={scan.id}
                scan={scan}
                selected={scan.id === selectedId}
                onSelect={() => setSelectedId(scan.id === selectedId ? null : scan.id)}
              />
            ))}
          </div>
          {selectedScan && (
            <ScanDetails
              scan={scanQuery.data?.scan ?? selectedScan}
              findings={scanQuery.data?.findings ?? []}
              loading={scanQuery.isLoading}
              error={scanQuery.isError ? scanQuery.error.message : null}
            />
          )}
        </section>
      </div>
    </div>
  )
}

function ToolCard({ tool }: { tool: SecurityToolCapability }) {
  const Icon = SCANNER_ICONS[tool.name] ?? Shield
  return (
    <article className="flex items-start gap-3 rounded-md border border-border p-3">
      <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${tool.executionAllowed ? 'text-[var(--signal)]' : 'text-muted-foreground/50'}`} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-medium">{tool.name}</span>
          <span className={`font-mono text-[0.62rem] ${tool.executionAllowed ? 'text-[var(--signal)]' : 'text-muted-foreground'}`}>
            {tool.executionAllowed ? 'ready' : tool.detected ? 'detected · disabled' : 'not installed'}
          </span>
          {tool.version && <span className="font-mono text-[0.58rem] text-muted-foreground">{tool.version}</span>}
        </div>
        <p className="font-mono text-[0.65rem] text-muted-foreground">{tool.purpose}</p>
        {tool.reason && <p className="mt-1 font-mono text-[0.6rem] text-muted-foreground/80">{tool.reason}</p>}
      </div>
    </article>
  )
}

function ScanCard({
  scan,
  selected,
  onSelect,
}: {
  scan: SecurityScan
  selected: boolean
  onSelect: () => void
}) {
  const Icon = scan.status === 'succeeded' ? CheckCircle2 : scan.status === 'running' ? Clock3 : XCircle
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full rounded-md border p-3 text-left ${selected ? 'border-[var(--signal)/35%] bg-[var(--signal)/5%]' : 'border-border bg-card/40'}`}
    >
      <div className="flex items-center gap-2">
        <Icon className={`h-3.5 w-3.5 ${scan.status === 'succeeded' ? 'text-green-400' : scan.status === 'failed' ? 'text-destructive' : 'text-blue-400'}`} />
        <span className="font-mono text-xs font-medium">{scan.tool}</span>
        <span className="font-mono text-[0.62rem] text-muted-foreground">{scan.status}</span>
        <span className="ml-auto font-mono text-[0.62rem] text-muted-foreground">{scan.findings_count} findings</span>
      </div>
      <p className="mt-1 truncate font-mono text-[0.65rem] text-muted-foreground">{scan.workdir}</p>
      <p className="mt-1 font-mono text-[0.62rem] text-muted-foreground">{formatTime(scan.started_at)}</p>
      {scan.error && <p className="mt-1 truncate font-mono text-[0.62rem] text-destructive">{scan.error}</p>}
    </button>
  )
}

function ScanDetails({
  scan,
  findings,
  loading,
  error,
}: {
  scan: SecurityScan
  findings: SecurityFinding[]
  loading: boolean
  error: string | null
}) {
  return (
    <div className="space-y-3 rounded-md border border-border p-4">
      <div className="flex items-center justify-between">
        <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Evidence-linked findings</p>
        <span className="font-mono text-[0.65rem] text-muted-foreground">{findings.length}</span>
      </div>
      {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      {error && <p role="alert" className="font-mono text-xs text-destructive">{error}</p>}
      {scan.status === 'failed' && scan.error && (
        <p className="font-mono text-xs text-destructive">{scan.error}</p>
      )}
      {!loading && findings.length === 0 && scan.status === 'succeeded' && (
        <p className="font-mono text-xs text-muted-foreground">No findings in this scan.</p>
      )}
      <div className="space-y-2">
        {findings.map((finding) => (
          <article key={finding.id ?? `${finding.rule_id}:${finding.file_path}:${finding.line_start}`} className="rounded-md border border-border/70 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`font-mono text-[0.62rem] uppercase ${severityClass(finding.severity)}`}>{finding.severity}</span>
              <span className="font-mono text-xs font-medium">{finding.title}</span>
              <Badge variant="secondary" className="font-mono text-[0.58rem]">{finding.rule_id}</Badge>
            </div>
            <p className="mt-1 font-mono text-[0.65rem] text-muted-foreground">
              {finding.file_path}{finding.line_start ? `:${finding.line_start}${finding.line_end && finding.line_end !== finding.line_start ? `-${finding.line_end}` : ''}` : ''}
            </p>
            <p className="mt-1 font-mono text-[0.62rem] text-muted-foreground">{finding.evidence}</p>
          </article>
        ))}
      </div>
    </div>
  )
}
