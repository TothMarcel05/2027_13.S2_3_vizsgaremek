import { cn } from '../../lib/utils'

/** A project's colour dot beside its five-character code. */
export function ProjectBadge({ code, color, className }: { code: string; color: string; className?: string }) {
  return (
    <span className={cn('project-badge', className)} title={`Project ${code}`}>
      <span className="project-badge-dot" style={{ background: color }} aria-hidden />
      {code}
    </span>
  )
}
