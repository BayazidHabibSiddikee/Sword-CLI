import type { ReactNode } from 'react'

export function PageHeader({
  title,
  description,
  actions,
  divider = true,
}: {
  title: string
  description?: string
  actions?: ReactNode
  divider?: boolean
}) {
  return (
    <div className={`flex flex-wrap md:flex-nowrap items-end justify-between gap-6 mb-6 ${divider ? 'pb-6 border-b' : ''}`}>
      <div className="min-w-0">
        <h1 className="flex items-baseline gap-2 text-[1.7rem] font-semibold leading-tight tracking-tight">
          <span className="font-mono text-[0.62em] font-normal text-signal" aria-hidden="true">›</span>
          {title}
        </h1>
        {description && (
          <p className="mt-2 max-w-2xl font-mono text-[0.72rem] leading-relaxed text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  )
}
