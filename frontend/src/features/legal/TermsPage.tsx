import { Link } from 'react-router'
import { ArrowLeft, Moon, Sun } from 'lucide-react'
import { LanguagePicker } from '../../components/LanguagePicker'
import { useTheme } from '../../lib/theme'
import { BrandLogo } from '../../components/BrandLogo'
import { tr, useLanguage } from '../../i18n'
import { TermsContent, termsTitle, useTermsLang } from './TermsContent'

/** Public page at /aszf and /terms, readable signed in or out. */
export function TermsPage() {
  useLanguage()
  const lang = useTermsLang()
  const { theme, toggleTheme } = useTheme()
  const ThemeIcon = theme === 'dark' ? Sun : Moon
  const themeLabel = theme === 'dark' ? tr('Switch to light mode') : tr('Switch to dark mode')
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-5 py-10">
      <div className="flex items-center justify-between gap-4">
        <Link to="/" className="link inline-flex items-center gap-1.5 text-sm"><ArrowLeft size={16} />{tr('Back to Okligon')}</Link>
        <div className="flex items-center gap-1">
          <LanguagePicker />
          <button type="button" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel} className="icon-btn">
            <ThemeIcon size={18} />
          </button>
          <BrandLogo variant="icon" />
        </div>
      </div>
      <article className="card flex flex-col gap-5 p-6 sm:p-8">
        <h1 lang={lang} className="display break-words text-3xl">{termsTitle(lang)}</h1>
        <TermsContent lang={lang} />
      </article>
    </main>
  )
}
