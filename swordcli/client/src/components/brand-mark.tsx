import { useId } from 'react'
import { cn } from '@/lib/utils'

/**
 * The SwordCLI mark: a blade that draws itself on mount, then catches a light
 * sweep every few seconds. Decorative — the wordmark next to it carries the name.
 * All motion is disabled under prefers-reduced-motion (see index.css).
 */
export function BrandMark({ className }: { className?: string }) {
  const clipId = `sword-blade-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cn('sword-mark', className)}>
      <defs>
        <clipPath id={clipId}>
          <path d="M12 2.4 L14.3 8.7 V15.2 H9.7 V8.7 Z" />
        </clipPath>
      </defs>

      <path className="sword-mark__blade" d="M12 2.4 L14.3 8.7 V15.2 H9.7 V8.7 Z"
        stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
      <path className="sword-mark__detail" d="M12 5.1 V14.1"
        stroke="currentColor" strokeWidth="0.75" strokeLinecap="round" opacity="0.5" />
      <path className="sword-mark__detail" d="M5.9 16.1 H18.1"
        stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
      <path className="sword-mark__detail" d="M12 16.9 V20.7"
        stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      <path className="sword-mark__detail" d="M10.6 21.4 H13.4"
        stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />

      <g clipPath={`url(#${clipId})`}>
        <path className="sword-mark__glint" d="M7 5.5 L17 11.5"
          stroke="var(--signal)" strokeWidth="2.2" strokeLinecap="round" />
      </g>
    </svg>
  )
}
