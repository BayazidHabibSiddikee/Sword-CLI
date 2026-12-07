import { Link } from 'react-router-dom'
import {
  Activity, BookOpen, Bot, KeyRound, Plug, Settings2, ShieldCheck, Wrench, MessageSquare, Clock3,
  ArrowUpRight, Terminal,
} from 'lucide-react'
import { PageHeader } from '@/components/page-header'

const SETUP_AREAS = [
  { to: '/cron', icon: Clock3, title: 'Cron Scheduler', description: 'Schedule recurring local tasks and inspect their execution history.', meta: 'Automation' },
  {
    to: '/agents',
    icon: Bot,
    title: 'Agents & MCP',
    description: 'Configure existing agent sessions, system prompts, model selection, tool restrictions, and shared MCP servers.',
    meta: 'Agent configuration',
  },
  {
    to: '/keys',
    icon: KeyRound,
    title: 'Providers & API keys',
    description: 'Connect model providers, manage credentials, and review available models.',
    meta: 'LLM configuration',
  },
  {
    to: '/knowledge',
    icon: BookOpen,
    title: 'Documents & knowledge',
    description: 'Upload reference documents and inspect the searchable knowledge library.',
    meta: 'Knowledge base',
  },
  {
    to: '/connections',
    icon: Plug,
    title: 'External connections',
    description: 'Configure Telegram, Discord, Slack, webhooks, Gmail, and other integrations.',
    meta: 'Integrations',
  },
  {
    to: '/settings',
    icon: Settings2,
    title: 'Platform settings',
    description: 'Set defaults for integrations, routines, bookmarks, and appearance.',
    meta: 'Preferences',
  },
  {
    to: '/usage',
    icon: Activity,
    title: 'Usage & activity',
    description: 'Review provider activity, requests, and token usage.',
    meta: 'Observability',
  },
]

const WORK_AREAS = [
  { to: '/sessions', icon: MessageSquare, title: 'Shared Sessions', description: 'Continue the same persistent agent conversations from the web or terminal.' },
  { to: '/missions', icon: ShieldCheck, title: 'Missions', description: 'Review tracked objectives, findings, and mission artifacts.' },
  { to: '/security', icon: ShieldCheck, title: 'Security Lab', description: 'Inspect the security workspace and its authorization controls.' },
  { to: '/engineering', icon: Wrench, title: 'Engineering Lab', description: 'Check engineering tool availability and supported adapters.' },
]

export default function WorkbenchPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Workbench"
        description="The Sword control plane. Configure the environment your agents will use, then direct execution from the TUI."
      />

      <section className="rounded-xl border border-[var(--signal)/25%] bg-[var(--signal)/5%] p-5">
        <div className="flex items-start gap-3">
          <Terminal className="mt-0.5 size-5 shrink-0 text-[var(--signal)]" />
          <div className="min-w-0 space-y-2">
            <p className="text-sm font-semibold">One platform. Two deliberate interfaces.</p>
            <p className="max-w-3xl text-sm text-muted-foreground">
              Use this web workbench to configure providers, agent settings, documents, APIs, MCP servers, and integrations. Use Shared Sessions in the browser or Sword TUI to continue the same agent conversations, with the same stored history and tool events.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <code className="rounded-md border bg-background px-2.5 py-1.5 text-xs">node sword.mjs</code>
              <span className="text-xs text-muted-foreground">Run from the repository root</span>
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-end justify-between">
          <div>
            <h2 className="text-sm font-semibold">Configure your environment</h2>
            <p className="text-xs text-muted-foreground">Prepare the services and context that the TUI consumes.</p>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Control plane</span>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {SETUP_AREAS.map(area => (
            <Link
              key={area.to}
              to={area.to}
              className="group rounded-xl border bg-card p-4 transition-colors hover:border-[var(--signal)/35%] hover:bg-accent/30"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex size-9 items-center justify-center rounded-lg border bg-muted/40">
                  <area.icon className="size-4 text-[var(--signal)]" />
                </div>
                <ArrowUpRight className="size-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </div>
              <p className="mt-4 text-sm font-semibold">{area.title}</p>
              <p className="mt-1 min-h-10 text-xs leading-relaxed text-muted-foreground">{area.description}</p>
              <p className="mt-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{area.meta}</p>
            </Link>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold">Operational views</h2>
          <p className="text-xs text-muted-foreground">Readiness and project oversight; execute agent work from the terminal.</p>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {WORK_AREAS.map(area => (
            <Link
              key={area.to}
              to={area.to}
              className="group flex items-start gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-[var(--signal)/35%]"
            >
              <area.icon className="mt-0.5 size-4 shrink-0 text-muted-foreground group-hover:text-[var(--signal)]" />
              <div>
                <p className="text-sm font-medium">{area.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">{area.description}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <p className="text-xs text-muted-foreground">
        Shared sessions use the same local agent database as the TUI. Remote agent execution remains disabled unless a separately secured remote-sharing design is enabled.
      </p>
    </div>
  )
}
