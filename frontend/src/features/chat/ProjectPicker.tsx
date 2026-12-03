/** Which project a channel belongs to. A native <select> can't show the colour dot, so these are radios. */
import { useId } from 'react'
import { Check } from 'lucide-react'
import type { ID, Project } from '../../api/types'
import { cn } from '../../lib/utils'
import { ProjectBadge } from '../../components/ui/ProjectBadge'
import { tr, useLanguage } from '../../i18n'

interface Props {
  projects: Project[]
  /** An empty string means no project. */
  value: ID
  onChange: (id: ID) => void
  loading: boolean
}

interface Option {
  id: ID
  label: string
  project?: Project
}

export function ProjectPicker({ projects, value, onChange, loading }: Props) {
  useLanguage()
  const name = useId()
  const options: Option[] = [{ id: '', label: tr('None (workspace channel)') },
    ...projects.map((p) => ({ id: p.id, label: p.name, project: p }))]
  return (
    <fieldset className="min-w-0">
      <legend className="label mb-1.5">{tr('Project')}</legend>
      <div className="project-options">
        {options.map((o) => (
          <label key={o.id} className={cn('pick-row', value === o.id && 'channel-on')}>
            <input type="radio" className="sr-only" name={name} value={o.id} checked={value === o.id} onChange={() => onChange(o.id)} />
            {o.project && <ProjectBadge code={o.project.code} color={o.project.color} />}
            <span className="min-w-0 flex-1 truncate">{o.label}</span>
            {value === o.id && <Check size={15} className="shrink-0 text-accent" />}
          </label>
        ))}
        {loading && <p className="p-2 text-sm text-muted" role="status">{tr('Loading projects…')}</p>}
      </div>
    </fieldset>
  )
}
