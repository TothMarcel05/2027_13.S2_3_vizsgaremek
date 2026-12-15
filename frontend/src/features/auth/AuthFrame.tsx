import type { ReactNode } from 'react'
import { motion } from 'framer-motion'
import { CalendarDays, CheckCircle2, MessagesSquare, Moon, Sun } from 'lucide-react'
import { LanguagePicker } from '../../components/LanguagePicker'
import { BrandLogo } from '../../components/BrandLogo'
import { MOTION } from '../../lib/motion'
import { useTheme } from '../../lib/theme'
import { tr, useLanguage } from '../../i18n'

/** Split-screen frame shared by the auth screens, with the logo above the form. */
export function AuthFrame({ children }: { children: ReactNode }) {
  useLanguage()
  const { theme, toggleTheme } = useTheme()
  const ThemeIcon = theme === 'dark' ? Sun : Moon
  const themeLabel = theme === 'dark' ? tr('Switch to light mode') : tr('Switch to dark mode')
  const content = (
    <motion.div initial="hidden" animate="show" variants={MOTION.page} className="w-full max-w-[23rem]">{children}</motion.div>
  )

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden border-e border-line bg-sand p-12 lg:flex">
        <span aria-hidden />
        <div className="relative h-72">
          {[
            { icon: CheckCircle2, text: tr('Design the editorial grid'), meta: tr('Reserved by you'), pos: 'start-0 top-4 w-72 -rotate-2' },
            { icon: MessagesSquare, text: tr('“Love option B. Let’s test it.”'), meta: '#website-redesign', pos: 'start-24 top-28 w-72 rotate-1' },
            { icon: CalendarDays, text: tr('Design review at 14:00'), meta: tr('Studio room'), pos: 'start-8 top-52 w-64 -rotate-1' },
          ].map((c, i) => (
            <motion.div key={c.text} className={`card absolute flex items-center gap-3 p-4 ${c.pos}`}
              initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: [0, -6, 0] }}
              transition={{ opacity: { delay: 0.2 + i * 0.15 }, y: { duration: 6, repeat: Infinity, delay: i * 0.9, ease: 'easeInOut' } }}>
              <c.icon size={18} className="shrink-0 text-accent" />
              <span><span className="block text-sm font-medium">{c.text}</span><span className="text-xs text-muted">{c.meta}</span></span>
            </motion.div>
          ))}
        </div>
        <div>
          <p className="display max-w-md text-4xl leading-tight">{tr('A quieter place for your team’s best work.')}</p>
          <p className="mt-3 max-w-sm text-sm text-muted">{tr('Projects, conversations, files and plans in one calm workspace.')}</p>
        </div>
      </aside>
      <main className="relative flex flex-col items-center justify-center gap-0 px-5 pb-4 pt-14 sm:py-4">
        <div className="absolute end-4 top-4 flex items-center gap-1">
          <LanguagePicker />
          <button type="button" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}
          className="icon-btn">
          <ThemeIcon size={18} />
          </button>
        </div>
        <span className="auth-logo"><BrandLogo /></span>
        {content}
      </main>
    </div>
  )
}
