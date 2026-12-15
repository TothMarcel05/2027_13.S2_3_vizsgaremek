/** The code and colour inputs of the project form, with a preview of the resulting badge. */
import { Check } from 'lucide-react'
import { cn } from '../../lib/utils'
import { DEFAULT_PROJECT_COLOR, formatProjectCode, isProjectCode, parseHexColor, PROJECT_CODE_LENGTH, projectCodeError, PROJECT_COLORS } from '../../lib/projectVisual'
import { Field } from '../../components/ui/core'
import { ProjectBadge } from '../../components/ui/ProjectBadge'
import { tr, useLanguage } from '../../i18n'

interface Props {
  code: string
  /** The raw text of the hex field, which may be incomplete while being typed. */
  color: string
  onCode: (code: string) => void
  onColor: (color: string) => void
  /** The code's validation message, set once the field has been left. */
  codeError: string | null
  onCodeBlur: () => void
}

export function ProjectVisualFields({ code, color, onCode, onColor, codeError, onCodeBlur }: Props) {
  useLanguage()
  const parsed = parseHexColor(color)
  const complete = isProjectCode(code)
  return (
    <>
      <Field label={tr('Project code')} required>
        {(id) => (
          <>
            <div className="relative">
              {/* No maxLength: it would cut a pasted "web-01" short before the dash is removed. */}
              <input id={id} className="input !pe-12 font-semibold tracking-[0.14em]" value={code} placeholder="WEB01" required
                autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-describedby={`${id}-help`}
                aria-invalid={!!codeError} onBlur={onCodeBlur} onChange={(e) => onCode(formatProjectCode(e.target.value))} />
              <span className={cn('pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs tabular-nums', codeError ? 'text-danger' : 'text-muted')} aria-hidden>
                {code.length}/{PROJECT_CODE_LENGTH}
              </span>
            </div>
            <p id={`${id}-help`} role={codeError ? 'alert' : undefined} className={cn('text-xs', codeError ? 'text-danger' : 'text-muted')}>
              {codeError ?? (code && !complete
                ? projectCodeError(code)
                : tr('Exactly 5 letters or digits. Shown beside the colour dot on the project and its chat channels.'))}
            </p>
          </>
        )}
      </Field>

      <div className="flex flex-col gap-2">
        <p className="label">{tr('Colour')}</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label={tr('Colour swatches')}>
          {PROJECT_COLORS.map((c) => (
            <button key={c.value} type="button" className="swatch" style={{ background: c.value }} title={c.name} aria-label={c.name}
              aria-pressed={parsed === c.value} onClick={() => onColor(c.value)}>
              {parsed === c.value && <Check size={14} />}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input type="color" className="color-well" aria-label={tr('Pick a custom colour')} value={(parsed ?? DEFAULT_PROJECT_COLOR).toLowerCase()}
            onChange={(e) => onColor(e.target.value.toUpperCase())} />
          <input className="input !w-32 font-mono uppercase" aria-label={tr('Hex colour')} value={color} maxLength={7} spellCheck={false}
            aria-invalid={!parsed} onChange={(e) => onColor(e.target.value)} onBlur={() => { if (parsed) onColor(parsed) }} />
          <span className="ms-auto flex items-center gap-2 text-xs text-muted">{tr('Preview')}<ProjectBadge code={code.padEnd(PROJECT_CODE_LENGTH, '•')} color={parsed ?? 'var(--sand-2)'} />
          </span>
        </div>
        {!parsed && <p className="text-xs text-danger" role="alert">{tr('Use a 6-digit hex colour, such as {{DEFAULT_PROJECT_COLOR}}.', { DEFAULT_PROJECT_COLOR })}</p>}
      </div>
    </>
  )
}
