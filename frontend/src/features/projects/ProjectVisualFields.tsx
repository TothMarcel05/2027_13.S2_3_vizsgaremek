/** The code and colour inputs of the project form, with a preview of the resulting badge. */
import { Check } from 'lucide-react'
import { cn } from '../../lib/utils'
import { DEFAULT_PROJECT_COLOR, formatProjectCode, isProjectCode, parseHexColor, PROJECT_CODE_LENGTH, PROJECT_COLORS } from '../../lib/projectVisual'
import { Field } from '../../components/ui/core'
import { ProjectBadge } from '../../components/ui/ProjectBadge'

interface Props {
  code: string
  /** The raw text of the hex field, which may be incomplete while being typed. */
  color: string
  onCode: (code: string) => void
  onColor: (color: string) => void
}

export function ProjectVisualFields({ code, color, onCode, onColor }: Props) {
  const parsed = parseHexColor(color)
  const complete = isProjectCode(code)
  return (
    <>
      <Field label="Project code">
        {(id) => (
          <>
            <div className="relative">
              {/* No maxLength: it would cut a pasted "web-01" short before the dash is removed. */}
              <input id={id} className="input !pr-12 font-semibold tracking-[0.14em]" value={code} placeholder="WEB01" required
                autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-describedby={`${id}-help`}
                aria-invalid={!!code && !complete} onChange={(e) => onCode(formatProjectCode(e.target.value))} />
              <span className={cn('pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs tabular-nums', complete ? 'text-muted' : code ? 'text-danger' : 'text-muted')} aria-hidden>
                {code.length}/{PROJECT_CODE_LENGTH}
              </span>
            </div>
            <p id={`${id}-help`} className={cn('text-xs', code && !complete ? 'text-danger' : 'text-muted')}>
              {code && !complete
                ? `Enter exactly ${PROJECT_CODE_LENGTH} characters (${PROJECT_CODE_LENGTH - code.length} more).`
                : 'Exactly 5 letters or digits. Shown beside the colour dot on the project and its chat channels.'}
            </p>
          </>
        )}
      </Field>

      <div className="flex flex-col gap-2">
        <p className="label">Colour</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Colour swatches">
          {PROJECT_COLORS.map((c) => (
            <button key={c.value} type="button" className="swatch" style={{ background: c.value }} title={c.name} aria-label={c.name}
              aria-pressed={parsed === c.value} onClick={() => onColor(c.value)}>
              {parsed === c.value && <Check size={14} />}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input type="color" className="color-well" aria-label="Pick a custom colour" value={(parsed ?? DEFAULT_PROJECT_COLOR).toLowerCase()}
            onChange={(e) => onColor(e.target.value.toUpperCase())} />
          <input className="input !w-32 font-mono uppercase" aria-label="Hex colour" value={color} maxLength={7} spellCheck={false}
            aria-invalid={!parsed} onChange={(e) => onColor(e.target.value)} onBlur={() => { if (parsed) onColor(parsed) }} />
          <span className="ml-auto flex items-center gap-2 text-xs text-muted">
            Preview
            <ProjectBadge code={code.padEnd(PROJECT_CODE_LENGTH, '•')} color={parsed ?? 'var(--sand-2)'} />
          </span>
        </div>
        {!parsed && <p className="text-xs text-danger" role="alert">Use a 6-digit hex colour, such as {DEFAULT_PROJECT_COLOR}.</p>}
      </div>
    </>
  )
}
