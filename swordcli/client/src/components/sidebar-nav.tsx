import { NavLink } from 'react-router-dom'
import {
  LayoutDashboard, Shield, Wrench, BookOpen, Target, Bot, BrainCircuit, MessageSquare,
  Plug, Settings, ChevronRight, Clock3,
} from 'lucide-react'
import { BrandMark } from './brand-mark'

export interface NavSection {
  label: string
  items: Array<{ to: string; icon: React.ComponentType<{ className?: string }>; label: string; badge?: string }>
}

export const NAV_SECTIONS: NavSection[] = [
  {
    label: 'Workspace',
    items: [
      { to: '/workbench', icon: LayoutDashboard, label: 'Workbench' },
      { to: '/sessions',  icon: MessageSquare,  label: 'Sessions' },
      { to: '/agents',    icon: Bot,             label: 'Agents' },
      { to: '/architecture', icon: BrainCircuit, label: 'Architecture' },
      { to: '/missions',  icon: Target,          label: 'Missions' },
      { to: '/cron',      icon: Clock3,          label: 'Cron' },
      { to: '/knowledge', icon: BookOpen,         label: 'Knowledge' },
    ],
  },
  {
    label: 'Labs',
    items: [
      { to: '/security',    icon: Shield,  label: 'Security Lab',    badge: 'Auth required' },
      { to: '/engineering', icon: Wrench,  label: 'Engineering Lab' },
    ],
  },
  {
    label: 'Config',
    items: [
      { to: '/keys',        icon: ChevronRight, label: 'Keys' },
      { to: '/connections', icon: Plug,          label: 'Connections' },
      { to: '/usage',       icon: ChevronRight, label: 'Usage' },
      { to: '/settings',    icon: Settings,      label: 'Settings' },
    ],
  },
]

export function SidebarNav({ onClose }: { onClose?: () => void }) {
  return (
    <nav className="flex h-full flex-col gap-6 py-4">
      {/* Brand */}
      <div className="flex items-center gap-2.5 px-4">
        <BrandMark className="size-6 text-foreground shrink-0" />
        <span className="font-mono text-[0.85rem] font-medium leading-none">
          Sword<span className="text-[0.8em] font-normal text-muted-foreground">CLI</span>
        </span>
        <span className="term-cursor" aria-hidden="true" />
      </div>

      {/* Nav sections */}
      <div className="flex flex-1 flex-col gap-5 px-2 overflow-y-auto">
        {NAV_SECTIONS.map(section => (
          <div key={section.label}>
            <p className="mb-1 px-2 font-mono text-[0.65rem] uppercase tracking-widest text-muted-foreground/60">
              {section.label}
            </p>
            <ul className="space-y-0.5">
              {section.items.map(item => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    onClick={onClose}
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 rounded-md px-2 py-2 text-sm transition-all duration-100 ${
                        isActive
                          ? 'bg-[var(--signal)/12%] text-[var(--signal)] font-medium'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                      }`
                    }
                  >
                    <item.icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="font-mono text-[0.78rem]">{item.label}</span>
                    {item.badge && (
                      <span className="ml-auto rounded-sm border border-[var(--signal)/30%] px-1 py-0 font-mono text-[0.6rem] text-[var(--signal)/70%] leading-4">
                        {item.badge}
                      </span>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* Footer */}
      <div className="px-4 pb-2">
        <p className="font-mono text-[0.6rem] text-muted-foreground/40">v1.0.0 · local-first</p>
      </div>
    </nav>
  )
}
