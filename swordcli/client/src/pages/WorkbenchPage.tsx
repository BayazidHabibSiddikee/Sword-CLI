/**
 * WorkbenchPage — Unified agent workspace (Phase 5).
 *
 * Replaces the split between SwordPage (text-only) and AgentPage (tool-enabled).
 * Both interaction modes are available in one place: the user selects the
 * backend session type (shared/local) and the tool profile (full/read-only/off).
 *
 * Layout:
 *   Left: conversation panel + prompt input
 *   Right (desktop): inspector — model, session, active tools, permissions
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bot, Terminal, Zap, Info } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import AgentPage from './AgentPage'

type Profile = 'full' | 'read-only' | 'chat'

const PROFILES: Array<{ id: Profile; label: string; icon: React.ComponentType<{ className?: string }>; description: string }> = [
  { id: 'full',      icon: Zap,      label: 'Full',      description: 'All tools — file edits, commands, web search' },
  { id: 'read-only', icon: Terminal, label: 'Read-only', description: 'Read files, search, fetch web — no writes' },
  { id: 'chat',      icon: Bot,      label: 'Chat',      description: 'Text conversation only — no tool calls' },
]

export default function WorkbenchPage() {
  const [profile, setProfile] = useState<Profile>('full')

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Workbench"
        description="Agent workspace with file editing, command execution, web search, and tool approval."
      />

      {/* Tool profile selector */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs text-muted-foreground">Mode:</span>
        {PROFILES.map(p => (
          <button
            key={p.id}
            onClick={() => setProfile(p.id)}
            title={p.description}
            className={[
              'flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-mono text-xs transition-all',
              profile === p.id
                ? 'border-[var(--signal)/40%] bg-[var(--signal)/8%] text-[var(--signal)]'
                : 'border-border text-muted-foreground hover:border-[var(--signal)/20%] hover:text-foreground',
            ].join(' ')}
          >
            <p.icon className="h-3 w-3" />
            {p.label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-1.5 rounded-md border border-dashed border-border px-2.5 py-1.5">
          <Info className="h-3 w-3 text-muted-foreground" />
          <span className="font-mono text-xs text-muted-foreground">{PROFILES.find(p => p.id === profile)?.description}</span>
        </div>
      </div>

      {/* Agent panel — full AgentPage component, inherits the tool profile */}
      <AgentPage toolProfile={profile} />
    </div>
  )
}
