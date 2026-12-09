import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, CheckCircle2, Circle, ExternalLink, KeyRound, RefreshCw, ShieldCheck } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { Button } from '@/components/ui/button'

type ProviderKey = {
  id: number
  platform: string
  label: string
  enabled: boolean
  status: string
}

type ProviderHealth = {
  keys: Array<{ id: number; platform: string; status: string; enabled: boolean }>
}

const providerNames: Record<string, string> = {
  google: 'Google AI Studio',
  groq: 'Groq',
  cerebras: 'Cerebras',
  nvidia: 'NVIDIA',
  mistral: 'Mistral',
  openrouter: 'OpenRouter',
  github: 'GitHub Models',
  cohere: 'Cohere',
  cloudflare: 'Cloudflare Workers AI',
  zhipu: 'Zhipu AI',
  ollama: 'Ollama Cloud',
  kilo: 'Kilo Gateway',
  pollinations: 'Pollinations',
  llm7: 'LLM7',
  huggingface: 'Hugging Face',
  opencode: 'OpenCode Zen',
  ovh: 'OVH AI Endpoints',
  custom: 'Custom endpoint',
}

export default function OnboardingPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { data: keys = [], isLoading, isError } = useQuery<ProviderKey[]>({
    queryKey: ['onboarding-keys'],
    queryFn: () => apiFetch('/api/keys'),
    refetchInterval: 3000,
  })
  const { data: health } = useQuery<ProviderHealth>({
    queryKey: ['onboarding-health'],
    queryFn: () => apiFetch('/api/health'),
    refetchInterval: 3000,
  })
  const verifyProviders = useMutation({
    mutationFn: () => apiFetch('/api/health/check-all', { method: 'POST' }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['onboarding-health'] }),
        queryClient.invalidateQueries({ queryKey: ['onboarding-keys'] }),
      ])
    },
  })

  const enabledKeys = useMemo(() => keys.filter(key => key.enabled), [keys])
  const healthyIds = new Set((health?.keys ?? [])
    .filter(key => key.enabled && key.status === 'healthy')
    .map(key => key.id))
  const healthyCount = enabledKeys.filter(key => healthyIds.has(key.id)).length
  const hasProvider = enabledKeys.length > 0
  const hasHealthyProvider = healthyCount > 0

  return (
    <div className="mx-auto max-w-3xl space-y-8 py-5">
      <div className="space-y-3">
        <div className="inline-flex items-center gap-2 rounded-full border border-border bg-muted/40 px-3 py-1 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5" />
          LOCAL FIRST-RUN SETUP
        </div>
        <h1 className="text-3xl font-semibold tracking-tight">Set up SwordCLI</h1>
        <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
          Before launching the agent, connect an AI provider and verify that SwordCLI can reach it.
          Your provider credentials are stored by the local API and encrypted at rest.
        </p>
      </div>

      <div className="rounded-2xl border bg-card p-5 sm:p-6 space-y-5">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-muted p-2.5"><KeyRound className="size-5" /></div>
          <div className="min-w-0 flex-1">
            <h2 className="font-medium">1. Add an AI provider</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Choose a supported provider, paste its API key, and save it. You can also use a custom
              OpenAI-compatible endpoint or a supported keyless provider.
            </p>
            {hasProvider && (
              <p className="mt-2 text-xs text-muted-foreground">
                {enabledKeys.length} enabled provider credential{enabledKeys.length === 1 ? '' : 's'} configured.
              </p>
            )}
          </div>
          <CheckCircle2 className={hasProvider ? 'size-5 shrink-0 text-emerald-500' : 'size-5 shrink-0 text-muted-foreground/40'} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => navigate('/keys')}>
            {hasProvider ? 'Manage providers' : 'Configure provider'} <ArrowRight className="ml-2 size-4" />
          </Button>
          <a href="https://swordcli.swordhall.tech/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            Setup guide <ExternalLink className="size-3" />
          </a>
        </div>
      </div>

      <div className="rounded-2xl border bg-card p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-muted p-2.5"><RefreshCw className="size-5" /></div>
          <div className="min-w-0 flex-1">
            <h2 className="font-medium">2. Test provider connectivity</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              SwordCLI will check the configured provider credentials. A healthy result confirms that
              at least one provider can be used by the model router.
            </p>
          </div>
          <CheckCircle2 className={hasHealthyProvider ? 'size-5 shrink-0 text-emerald-500' : 'size-5 shrink-0 text-muted-foreground/40'} />
        </div>

        {isLoading ? (
          <p className="text-xs text-muted-foreground">Checking saved provider configuration…</p>
        ) : isError ? (
          <p className="text-xs text-destructive">The local API could not be reached. Check that SwordCLI is running, then refresh this page.</p>
        ) : hasProvider ? (
          <div className="space-y-3">
            <div className="space-y-2">
              {enabledKeys.map(key => {
                const healthy = healthyIds.has(key.id)
                return (
                  <div key={key.id} className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2 text-sm">
                    <span>{providerNames[key.platform] ?? key.platform}{key.label ? ` · ${key.label}` : ''}</span>
                    <span className={healthy ? 'text-emerald-500 text-xs' : 'text-muted-foreground text-xs'}>
                      {healthy ? 'Healthy' : key.status === 'rate_limited' ? 'Rate limited' : key.status === 'invalid' ? 'Invalid credentials' : key.status === 'error' ? 'Connection error' : 'Not verified'}
                    </span>
                  </div>
                )
              })}
            </div>
            {verifyProviders.isError && (
              <p className="text-xs text-destructive">{(verifyProviders.error as Error).message}</p>
            )}
            {hasHealthyProvider && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400">
                At least one provider is healthy. You can start using the agent.
              </p>
            )}
            <Button variant="outline" onClick={() => verifyProviders.mutate()} disabled={verifyProviders.isPending}>
              {verifyProviders.isPending ? 'Testing providers…' : 'Test providers'}
            </Button>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Add a provider first. No API key is required for supported keyless providers.</p>
        )}
      </div>

      <div className="rounded-2xl border bg-card p-5 sm:p-6 space-y-3">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-muted p-2.5"><CheckCircle2 className="size-5" /></div>
          <div>
            <h2 className="font-medium">3. Start building</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Once setup is complete, launch the SwordCLI agent from your terminal.
            </p>
          </div>
        </div>
        <div className="rounded-lg border bg-muted/40 p-3 font-mono text-sm">sword</div>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => navigate('/workbench')} disabled={!hasHealthyProvider}>
            Open Workbench <ArrowRight className="ml-2 size-4" />
          </Button>
          {!hasHealthyProvider && <span className="text-xs text-muted-foreground">Verify at least one provider to enable the next step.</span>}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1 text-xs text-muted-foreground">
          <Link to="/connections" className="hover:text-foreground">MCP connections</Link>
          <Link to="/settings" className="hover:text-foreground">Platform settings</Link>
          <Link to="/engineering" className="hover:text-foreground">Engineering tools</Link>
        </div>
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Circle className="size-3" />
        This dashboard is local by default at 127.0.0.1. Do not expose it directly to the public internet.
      </div>
    </div>
  )
}
