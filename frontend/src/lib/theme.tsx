/** Light / dark theme: the `dark` class on <html> (set before first paint by index.html) mirrored in React and localStorage. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Moon, Sun } from 'lucide-react'
import { cn } from './utils'

export type Theme = 'light' | 'dark'
const KEY = 'okligon-theme'

const current = (): Theme => (document.documentElement.classList.contains('dark') ? 'dark' : 'light')

function apply(theme: Theme) {
  const root = document.documentElement
  root.classList.toggle('dark', theme === 'dark')
  root.style.colorScheme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#141312' : '#FAF8F5')
}

interface ThemeValue { theme: Theme; setTheme: (t: Theme) => void; toggleTheme: () => void }
const ThemeContext = createContext<ThemeValue | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(current)
  const setTheme = useCallback((t: Theme) => {
    apply(t)
    try { localStorage.setItem(KEY, t) } catch { /* storage unavailable */ }
    setThemeState(t)
  }, [])
  const toggleTheme = useCallback(() => setTheme(current() === 'dark' ? 'light' : 'dark'), [setTheme])
  // Follow other tabs.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY || (e.newValue !== 'light' && e.newValue !== 'dark')) return
      apply(e.newValue); setThemeState(e.newValue)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  const value = useMemo(() => ({ theme, setTheme, toggleTheme }), [theme, setTheme, toggleTheme])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeValue {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider')
  return ctx
}

/** Sun / moon switch with a label. `compact` shows the icon only (collapsed sidebar). */
export function ThemeToggle({ compact, className }: { compact?: boolean; className?: string }) {
  const { theme, toggleTheme } = useTheme()
  const dark = theme === 'dark'
  const Icon = dark ? Sun : Moon
  const label = dark ? 'Light mode' : 'Dark mode'
  return (
    <button type="button" onClick={toggleTheme} aria-label={`Switch to ${label.toLowerCase()}`} title={compact ? label : undefined}
      className={cn('side-link w-full', compact && 'justify-center', className)}>
      <Icon size={18} className="shrink-0" />
      {!compact && <span className="flex-1 text-left">{label}</span>}
    </button>
  )
}
