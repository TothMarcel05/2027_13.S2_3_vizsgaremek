/** Small pieces shared by the viewers on the dark preview stage. */
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '../../lib/utils'

/** The floating, translucent control bar used by the PDF and image viewers. */
export function Pill({ children, className, label }: { children: ReactNode; className?: string; label: string }) {
  return (
    <div role="toolbar" aria-label={label}
      className={cn('flex items-center gap-0.5 rounded-full border border-white/10 bg-zinc-900/90 px-1.5 py-1 text-sm text-white shadow-xl backdrop-blur', className)}>
      {children}
    </div>
  )
}

export function PillButton({ active, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button type="button" {...rest}
      className={cn('inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-full px-2.5 text-xs font-medium transition-colors hover:bg-white/10 disabled:opacity-40 disabled:hover:bg-transparent',
        active && 'bg-white/15', className)} />
  )
}

export const PillDivider = () => <span className="mx-1 h-4 w-px bg-white/15" aria-hidden />
