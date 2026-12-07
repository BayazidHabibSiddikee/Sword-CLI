import { useEffect, useState, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, LayoutDashboard, Shield, Wrench, BookOpen, Target, Plug, Settings, ChevronRight, MessageSquare, Clock3 } from 'lucide-react'

interface Command {
  id: string
  label: string
  description?: string
  icon: React.ComponentType<{ className?: string }>
  action: () => void
  keywords?: string[]
}

function useCommands(navigate: (to: string) => void): Command[] {
  return [
    { id: 'workbench',   label: 'Workbench',       description: 'Agent + tool workspace',  icon: LayoutDashboard, action: () => navigate('/workbench'),   keywords: ['agent', 'chat', 'work'] },
    { id: 'cron',        label: 'Cron Scheduler', description: 'Schedule recurring local agent tasks', icon: Clock3, action: () => navigate('/cron'), keywords: ['schedule', 'cron', 'automation', 'recurring'] },
    { id: 'sessions',    label: 'Shared Sessions', description: 'Continue terminal and web agent conversations', icon: MessageSquare, action: () => navigate('/sessions'), keywords: ['chat', 'terminal', 'history'] },
    { id: 'missions',    label: 'Missions',         description: 'View and manage missions', icon: Target,          action: () => navigate('/missions'),     keywords: ['task', 'engagement', 'project'] },
    { id: 'security',    label: 'Security Lab',     description: 'Authorized assessments',   icon: Shield,          action: () => navigate('/security'),     keywords: ['pentest', 'hack', 'recon', 'audit'] },
    { id: 'engineering', label: 'Engineering Lab',  description: 'KiCad, Arduino, ROS2…',   icon: Wrench,          action: () => navigate('/engineering'),  keywords: ['kicad', 'esp32', 'ros', 'freecad', 'ngspice'] },
    { id: 'knowledge',   label: 'Knowledge',        description: 'RAG and document store',   icon: BookOpen,        action: () => navigate('/knowledge'),    keywords: ['rag', 'docs', 'search'] },
    { id: 'connections', label: 'Connections',      description: 'Telegram, Discord, MCP…', icon: Plug,            action: () => navigate('/connections'),  keywords: ['telegram', 'discord', 'webhook', 'mcp'] },
    { id: 'keys',        label: 'Keys',             description: 'API keys and providers',   icon: ChevronRight,    action: () => navigate('/keys'),         keywords: ['api', 'openai', 'provider', 'key'] },
    { id: 'settings',    label: 'Settings',         description: 'Configuration',            icon: Settings,        action: () => navigate('/settings'),     keywords: ['config', 'preferences'] },
  ]
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const navigate = useNavigate()
  const commands = useCommands(navigate)

  const filtered = query.trim()
    ? commands.filter(c => {
        const q = query.toLowerCase()
        return c.label.toLowerCase().includes(q) ||
               c.description?.toLowerCase().includes(q) ||
               c.keywords?.some(k => k.includes(q))
      })
    : commands

  const run = useCallback((cmd: Command) => {
    cmd.action()
    onClose()
    setQuery('')
  }, [onClose])

  // Keyboard: Escape closes, Enter runs first result
  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); setQuery('') }
      if (e.key === 'Enter' && filtered.length > 0) run(filtered[0])
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, filtered, run, onClose])

  // Ctrl+K / Cmd+K global shortcut handled by parent
  if (!open) return null

  return (
    /* Backdrop */
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh] px-4"
      onClick={onClose}
    >
      {/* Backdrop blur */}
      <div className="absolute inset-0 bg-background/60 backdrop-blur-sm" aria-hidden="true" />

      {/* Palette */}
      <div
        className="relative w-full max-w-lg rounded-lg border border-[var(--signal)/20%] bg-card shadow-2xl ring-1 ring-inset ring-white/5"
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
      >
        {/* Search input */}
        <div className="flex items-center gap-3 border-b border-border px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            type="text"
            placeholder="Search pages, tools, actions…"
            value={query}
            onChange={e => setQuery(e.target.value)}
            className="flex-1 bg-transparent font-mono text-sm outline-none placeholder:text-muted-foreground/50"
          />
          <kbd className="hidden rounded border border-border px-1.5 py-0.5 font-mono text-[0.6rem] text-muted-foreground sm:block">ESC</kbd>
        </div>

        {/* Results */}
        <ul className="max-h-80 overflow-y-auto py-2" role="listbox">
          {filtered.length === 0 && (
            <li className="px-4 py-6 text-center font-mono text-xs text-muted-foreground">
              No matches for &ldquo;{query}&rdquo;
            </li>
          )}
          {filtered.map((cmd, i) => (
            <li key={cmd.id} role="option" aria-selected={i === 0}>
              <button
                className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-accent ${i === 0 && query ? 'bg-accent/50' : ''}`}
                onClick={() => run(cmd)}
              >
                <cmd.icon className="h-4 w-4 shrink-0 text-[var(--signal)]" />
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-sm font-medium leading-none">{cmd.label}</p>
                  {cmd.description && (
                    <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">{cmd.description}</p>
                  )}
                </div>
                {i === 0 && query && (
                  <kbd className="ml-auto shrink-0 rounded border border-[var(--signal)/30%] px-1 py-0 font-mono text-[0.6rem] text-[var(--signal)/70%]">↵</kbd>
                )}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
