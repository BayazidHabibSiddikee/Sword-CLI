import { useState } from 'react'
import { BrainCircuit, ShieldCheck, Wrench } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'

type CatalogMode = 'personas' | 'specialists'

const personas = [
  { name: 'Bayazid', focus: 'Mechatronics, offensive security, electrical and mechanical systems, firmware, CAD, and technical audits.', tags: 'MECHATRONICS · SECURITY' },
  { name: 'Preta', focus: 'Research, knowledge synthesis, systems thinking, and philosophy.', tags: 'RESEARCH · PHILOSOPHY' },
  { name: 'Shafiqul', focus: 'Data-oriented reasoning, vector systems, and general problem solving.', tags: 'DATA · VECTOR SYSTEMS' },
  { name: 'Himel', focus: 'General-purpose reasoning and broad problem exploration.', tags: 'GENERALIST' },
  { name: 'Sarim', focus: 'General-purpose reasoning and cross-domain support.', tags: 'GENERALIST' },
  { name: 'Selim', focus: 'Design-oriented thinking, visual decisions, and general problem solving.', tags: 'DESIGN · CREATIVE SYSTEMS' },
  { name: 'Orko', focus: 'Software engineering, coding, systems, and refactoring.', tags: 'SOFTWARE · SYSTEMS' },
  { name: 'Mohammad', focus: 'Economics-informed reasoning and general analysis.', tags: 'ECONOMICS' },
  { name: 'Apurbo', focus: 'Creative exploration, ideation, and general reasoning.', tags: 'CREATIVE THINKING' },
  { name: 'Kiam', focus: 'Wisdom-oriented reasoning, philosophy, and reflective analysis.', tags: 'WISDOM · PHILOSOPHY' },
  { name: 'Sabbir', focus: 'Computing concepts and broad technical reasoning.', tags: 'COMPUTING' },
  { name: 'Salif', focus: 'Software, computing, and general technical problem solving.', tags: 'SOFTWARE · COMPUTING' },
  { name: 'Ratul', focus: 'Systems-oriented reasoning and general technical analysis.', tags: 'SYSTEMS' },
  { name: 'Abdullah', focus: 'Research-led reasoning and knowledge exploration.', tags: 'RESEARCH' },
  { name: 'Limon', focus: 'Computing concepts and general technical reasoning.', tags: 'COMPUTING' },
]

const specialists = [
  { name: 'Software Developer', id: 'software-dev', focus: 'Application features, implementation, bug fixes, and maintainable code.' },
  { name: 'Frontend Engineer', id: 'frontend-eng', focus: 'UI systems, responsive components, accessibility, and client-side behaviour.' },
  { name: 'Backend Engineer', id: 'backend-eng', focus: 'APIs, service layers, database logic, and system integrations.' },
  { name: 'Systems Engineer', id: 'systems-eng', focus: 'Linux administration, process management, and operating-system workflows.' },
  { name: 'Database Engineer', id: 'db-eng', focus: 'Schema design, migrations, query optimisation, and data integrity.' },
  { name: 'DevOps Engineer', id: 'devops-eng', focus: 'CI/CD, containers, deployment pipelines, and infrastructure configuration.' },
  { name: 'QA Engineer', id: 'qa-eng', focus: 'Test design, automated verification, edge cases, and release confidence.' },
  { name: 'Debugging Specialist', id: 'debug-specialist', focus: 'Failure reproduction, root-cause tracing, and fault isolation.' },
  { name: 'Security Specialist', id: 'security-specialist', focus: 'Authorised security assessment, code review, and vulnerability analysis.' },
  { name: 'Research Specialist', id: 'research-specialist', focus: 'Technical research, documentation analysis, datasheets, and evidence gathering.' },
  { name: 'Documentation Specialist', id: 'docs-specialist', focus: 'Technical guides, API references, architecture records, and runbooks.' },
  { name: 'UI/UX Specialist', id: 'uiux-specialist', focus: 'Design systems, usability, visual hierarchy, and accessibility review.' },
  { name: 'Embedded Engineer', id: 'embedded-eng', focus: 'Arduino, ESP32, STM32, serial protocols, firmware, and hardware workflows.' },
  { name: 'Robotics Engineer', id: 'robotics-eng', focus: 'ROS 2, control systems, URDF, robot modelling, and simulation.' },
  { name: 'Integration Engineer', id: 'integration-eng', focus: 'Branch integration, compatibility checks, release verification, and go/no-go review.', restricted: true },
  { name: 'CAD / Mechanical Designer', id: 'cad-mechanical', focus: 'Parametric design, assemblies, DFMA, 3D printing, and STEP/STL output.' },
]

export default function AgentArchitecturePage() {
  const [mode, setMode] = useState<CatalogMode>('personas')
  const isPersonas = mode === 'personas'

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Agent Architecture"
        description="Separate the reasoning perspective from the execution capability. Combine both to create a focused working agent."
      />

      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-xl border bg-card p-4">
          <div className="flex items-center gap-2 text-sm font-semibold"><BrainCircuit className="size-4 text-[var(--signal)]" /> Thinking persona</div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Defines the point of view, domain emphasis, priorities, and the questions an agent asks — WHAT and WHY.</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="flex items-center gap-2 text-sm font-semibold"><Wrench className="size-4 text-[var(--signal)]" /> Execution specialist</div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Defines the practical workflow, tools, and execution boundaries used to complete the task — HOW.</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border bg-muted/50 p-1" role="group" aria-label="Agent catalog">
          <button
            type="button"
            aria-pressed={isPersonas}
            onClick={() => setMode('personas')}
            className={\`rounded-md px-3 py-2 text-xs font-medium transition-colors \${isPersonas ? 'bg-[var(--signal)] text-slate-950 shadow-sm' : 'text-muted-foreground hover:text-foreground'}\`}
          >
            Thinking personas
          </button>
          <button
            type="button"
            aria-pressed={!isPersonas}
            onClick={() => setMode('specialists')}
            className={\`rounded-md px-3 py-2 text-xs font-medium transition-colors \${!isPersonas ? 'bg-[var(--signal)] text-slate-950 shadow-sm' : 'text-muted-foreground hover:text-foreground'}\`}
          >
            Execution specialists
          </button>
        </div>
        <Badge variant="secondary">{isPersonas ? '15 personas' : '16 specialists'}</Badge>
      </div>

      {isPersonas ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {personas.map((persona, index) => (
            <article key={persona.name} className="rounded-xl border bg-card p-4 transition-colors hover:border-[var(--signal)/35%]">
              <div className="flex items-start justify-between gap-3">
                <span className="font-mono text-[10px] text-muted-foreground">{String(index + 1).padStart(2, '0')} / PERSONA</span>
                <BrainCircuit className="size-4 text-[var(--signal)]" />
              </div>
              <h2 className="mt-3 text-sm font-semibold">{persona.name}</h2>
              <p className="mt-2 min-h-12 text-xs leading-relaxed text-muted-foreground">{persona.focus}</p>
              <p className="mt-3 border-t pt-3 font-mono text-[9px] tracking-wider text-[var(--signal)]">{persona.tags}</p>
            </article>
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {specialists.map((specialist, index) => (
            <article key={specialist.id} className="rounded-xl border bg-card p-4 transition-colors hover:border-[var(--signal)/35%]">
              <div className="flex items-start justify-between gap-3">
                <span className="font-mono text-[10px] text-muted-foreground">{String(index + 1).padStart(2, '0')} / SPECIALIST</span>
                {specialist.restricted ? <ShieldCheck className="size-4 text-amber-400" /> : <Wrench className="size-4 text-[var(--signal)]" />}
              </div>
              <h2 className="mt-3 text-sm font-semibold">{specialist.name}</h2>
              <p className="mt-2 min-h-12 text-xs leading-relaxed text-muted-foreground">{specialist.focus}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3">
                <span className="font-mono text-[9px] tracking-wider text-[var(--signal)]">{specialist.id}</span>
                {specialist.restricted && <Badge variant="outline" className="text-[9px]">Read-only · No network</Badge>}
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="rounded-xl border border-[var(--signal)/20%] bg-[var(--signal)/5%] p-4">
        <p className="text-xs font-medium">A working agent = persona × specialist</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">For example, Orko × Frontend Engineer combines a software-and-systems reasoning perspective with frontend implementation capability. The Integration Engineer remains verification-only: it cannot mutate files or access the network.</p>
      </div>
      <p className="text-[11px] text-muted-foreground">This catalog is the platform's reasoning and execution model. The separate legacy voice-character roster remains available in session configuration.</p>
    </div>
  )
}
