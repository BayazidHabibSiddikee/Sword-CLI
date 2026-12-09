import { useEffect, useState, useCallback } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { Moon, Sun, Menu, Command } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BrandMark } from '@/components/brand-mark'
import { SidebarNav } from '@/components/sidebar-nav'
import { CommandPalette } from '@/components/command-palette'

// Pages
import WorkbenchPage    from '@/pages/WorkbenchPage'
import AgentPage       from '@/pages/AgentPage'
import CronPage        from '@/pages/CronPage'
import AgentConfigPage  from '@/pages/AgentConfigPage'
import MissionsPage     from '@/pages/MissionsPage'
import SecurityLabPage  from '@/pages/SecurityLabPage'
import EngineeringLabPage from '@/pages/EngineeringLabPage'
import KeysPage         from '@/pages/KeysPage'
import UsagePage        from '@/pages/UsagePage'
import KnowledgePage    from '@/pages/KnowledgePage'
import ConnectionsPage  from '@/pages/ConnectionsPage'
import SettingsPage     from '@/pages/SettingsPage'
import OnboardingPage   from '@/pages/OnboardingPage'
import { apiFetch } from '@/lib/api'

declare global {
  interface Window {
    __FREEAPI_DESKTOP__?: boolean
  }
}

const queryClient = new QueryClient()
const isDesktopApp = typeof window !== 'undefined' && window.__FREEAPI_DESKTOP__ === true

function getPreferredDark() {
  if (typeof window === 'undefined') return true
  const s = localStorage.getItem('theme')
  return s ? s === 'dark' : true
}

function useDarkMode() {
  const [dark, setDark] = useState(getPreferredDark)
  useEffect(() => { document.documentElement.classList.toggle('dark', dark) }, [dark])
  const toggle = useCallback(() => setDark(prev => { const n = !prev; localStorage.setItem('theme', n ? 'dark' : 'light'); return n }), [])
  return { dark, toggle }
}


function FirstRunRedirect() {
  const { data: keys, isLoading, isError } = useQuery<Array<{ enabled: boolean; status: string }>>({
    queryKey: ['first-run-provider-check'],
    queryFn: () => apiFetch('/api/keys'),
    retry: 1,
  })

  if (isLoading) {
    return <div className="flex min-h-[50vh] items-center justify-center text-sm text-muted-foreground">Checking SwordCLI setup…</div>
  }
  if (isError) return <Navigate to="/workbench" replace />
  return <Navigate to={keys?.some(key => key.enabled && key.status === 'healthy') ? '/workbench' : '/onboarding'} replace />
}

function Shell() {
  const { dark, toggle } = useDarkMode()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

  // Ctrl+K / Cmd+K → command palette
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        setPaletteOpen(prev => !prev)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  if (isDesktopApp) document.documentElement.classList.add('desktop')

  return (
    <div className={`term-shell flex h-screen overflow-hidden ${isDesktopApp ? 'desktop-backdrop' : 'bg-background'}`}>
      {/* ── Sidebar (desktop) ────────────────────────────────────────── */}
      <aside className="hidden w-52 shrink-0 flex-col border-r border-border lg:flex">
        <SidebarNav />
      </aside>

      {/* ── Mobile sidebar drawer ─────────────────────────────────────── */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-background/60 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />
          <aside className="relative z-10 flex h-full w-56 flex-col border-r border-border bg-background">
            <SidebarNav onClose={() => setSidebarOpen(false)} />
          </aside>
        </div>
      )}

      {/* ── Main area ─────────────────────────────────────────────────── */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        {/* Top bar */}
        <header className={`flex h-11 shrink-0 items-center gap-2 border-b border-border px-4 ${isDesktopApp ? 'pl-20' : ''}`}
          style={isDesktopApp ? ({ WebkitAppRegion: 'drag' } as React.CSSProperties) : undefined}>
          {/* Mobile menu button */}
          <button
            className="lg:hidden rounded-md p-1 text-muted-foreground hover:text-foreground transition-colors"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open menu"
            style={isDesktopApp ? ({ WebkitAppRegion: 'no-drag' } as React.CSSProperties) : undefined}
          >
            <Menu className="h-4 w-4" />
          </button>

          {/* Mobile brand */}
          <div className="flex items-center gap-2 lg:hidden">
            <BrandMark className="size-5 text-foreground" />
            <span className="font-mono text-[0.78rem] font-medium">SwordCLI</span>
          </div>

          <div className="flex-1" />

          {/* Command palette trigger */}
          <button
            onClick={() => setPaletteOpen(true)}
            className="hidden sm:flex items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-1 text-muted-foreground hover:text-foreground transition-colors"
            style={isDesktopApp ? ({ WebkitAppRegion: 'no-drag' } as React.CSSProperties) : undefined}
            aria-label="Open command palette (Ctrl+K)"
          >
            <Command className="h-3 w-3" />
            <span className="font-mono text-[0.7rem]">Search…</span>
            <kbd className="ml-1 font-mono text-[0.6rem] opacity-60">⌘K</kbd>
          </button>

          {/* Theme toggle */}
          <Button variant="ghost" size="sm" onClick={toggle}
            aria-label={dark ? 'Switch to light' : 'Switch to dark'}
            style={isDesktopApp ? ({ WebkitAppRegion: 'no-drag' } as React.CSSProperties) : undefined}>
            {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </Button>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto px-5 py-7 sm:px-8">
          <div className="mx-auto max-w-5xl">
            <Routes>
              <Route path="/"            element={<FirstRunRedirect />} />
              <Route path="/onboarding" element={<OnboardingPage />} />
              <Route path="/workbench"   element={<WorkbenchPage />} />
              <Route path="/agent"       element={<AgentPage />} />
              <Route path="/cron"        element={<CronPage />} />
              <Route path="/agents"      element={<AgentConfigPage />} />
              <Route path="/missions"    element={<MissionsPage />} />
              <Route path="/security"    element={<SecurityLabPage />} />
              <Route path="/engineering" element={<EngineeringLabPage />} />
              <Route path="/knowledge"   element={<KnowledgePage />} />
              <Route path="/keys"        element={<KeysPage />} />
              <Route path="/connections" element={<ConnectionsPage />} />
              <Route path="/usage"       element={<UsagePage />} />
              <Route path="/settings"    element={<SettingsPage />} />
              {/* Legacy redirects so bookmarks keep working */}
              <Route path="/sword"       element={<Navigate to="/agent" replace />} />
            </Routes>
          </div>
        </main>
      </div>

      {/* Command palette overlay */}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  )
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <Shell />
      </BrowserRouter>
    </QueryClientProvider>
  )
}

export default App
