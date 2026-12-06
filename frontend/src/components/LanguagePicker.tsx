import { Check, Globe } from 'lucide-react'
import { Flag, LANGUAGES, setLanguage, tr, useLanguage } from '../i18n'
import { cn } from '../lib/utils'
import { Popover } from './ui/overlay'

/** Compact globe button with a menu of languages, for headers. */
export function LanguagePicker({ className }: { className?: string }) {
  const current = useLanguage()
  return (
    <Popover align="right" className="max-h-[70vh] w-52 overflow-y-auto p-1.5" wrapClass={className}
      trigger={({ open, toggle }) => (
        <button type="button" className="icon-btn" onClick={toggle} aria-expanded={open} aria-label={tr('Language')} title={tr('Language')}>
          <Globe size={18} />
        </button>
      )}>
      {(close) => LANGUAGES.map((language) => (
        <button key={language.code} type="button" lang={language.code} dir="auto" aria-current={language.code === current || undefined}
          className={cn('menu-item', language.code === current && 'font-semibold')}
          onClick={() => { setLanguage(language.code); close() }}>
          <Flag code={language.code} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">{language.label}</span>
          {language.code === current && <Check size={15} className="shrink-0 text-accent" />}
        </button>
      ))}
    </Popover>
  )
}

/** Labelled dropdown of languages, for the settings page. */
export function LanguageSelect() {
  const current = useLanguage()
  return (
    <div role="radiogroup" aria-label={tr('Language')} className="flex flex-wrap gap-2">
      {LANGUAGES.map((language) => (
        <button key={language.code} type="button" role="radio" aria-checked={language.code === current} lang={language.code}
          className={cn('btn btn-md btn-outline gap-2', language.code === current && 'selected-card')}
          onClick={() => setLanguage(language.code)}>
          <Flag code={language.code} className="shrink-0" />
          <span className="truncate">{language.label}</span>
        </button>
      ))}
    </div>
  )
}
