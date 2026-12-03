import { cn } from '../../lib/utils'
import { tr, useLanguage } from '../../i18n'

/** A project's colour dot beside its five-character code. */
export function ProjectBadge({ code, color, className }: { code: string; color: string; className?: string }) {
  useLanguage()
  return (
    <span className={cn('project-badge', className)} title={tr('Project {{code}}', { code })}>
      <span className="project-badge-dot" style={{ background: color }} aria-hidden />
      {code}
    </span>
  )
}
