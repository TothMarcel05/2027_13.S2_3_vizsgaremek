/** The application frame: a full-width top bar, with the sidebar (a drawer on small screens) and the page below it. */
import { LanguagePicker } from '../LanguagePicker'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router'
import { AnimatePresence, motion } from 'framer-motion'
import { Menu } from 'lucide-react'
import { MOTION } from '../../lib/motion'
import { cn } from '../../lib/utils'
import { Button } from '../ui/core'
import { ThemeToggle } from '../../lib/theme'
import { useChatUnreadSync } from '../../features/chat/useChatUnread'
import { Brand, isActive, NavBadge, NotificationBell, useNavItems, UserMenu, WorkspaceSwitcher } from './shared'
import { tr, useLanguage } from '../../i18n'

/** Shared by the collapsed sidebar and the menu button's column above it, so their icons stay in line. */
const SIDEBAR_COLLAPSED = '4.75rem'

interface ShellProps { children: ReactNode; signOut: () => void }

function useNavDrawer() {
  useLanguage()
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  // Following a link closes the drawer.
  const [openedOn, setOpenedOn] = useState(pathname)
  if (openedOn !== pathname) {
    setOpenedOn(pathname)
    setOpen(false)
  }
  return { open, setOpen }
}

function useWide() {
  const query = '(min-width: 1375px)'
  const [wide, setWide] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
}

/** The small-screen sidebar. It covers only the area under the top bar, so the menu button can close it too. */
function NavDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  useLanguage()
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const frame = requestAnimationFrame(() => panel.current?.focus())
    // A modal opened from the drawer (create workspace, invitations) takes Escape first.
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) close.current() }
    document.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [open])
  return (
    <AnimatePresence>
      {open && (
        <div className="absolute inset-0 z-30">
          <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div ref={panel} id="nav-drawer" tabIndex={-1} className="drawer drawer-left" initial={{ x: '-105%' }} animate={{ x: 0 }} exit={{ x: '-105%' }} transition={MOTION.spring}>
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
              <SideLinks group="mobile" />
              <div className="mt-auto border-t border-line pt-3"><WorkspaceSwitcher placement="top" /></div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}

function SideLinks({ collapsed, group }: { collapsed?: boolean; group: string }) {
  useLanguage()
  const { main, secondary } = useNavItems()
  const { pathname } = useLocation()
  const link = ({ to, label, icon: Icon }: (typeof main)[number]) => {
    const active = isActive(pathname, to)
    return (
      <NavLink key={to} to={to} end={to === '/'} className={cn('side-link', active && 'side-on', collapsed && 'side-link-compact')} aria-label={collapsed ? label : undefined} title={collapsed ? label : undefined}>
        {active && <motion.span layoutId={`side-${group}`} className="side-pill" transition={MOTION.spring} />}
        <Icon size={18} className="relative shrink-0" />
        {!collapsed && <span className="relative min-w-0 flex-1 truncate">{label}</span>}
        <NavBadge to={to} className={collapsed ? 'absolute end-1 top-0.5' : 'relative'} />
      </NavLink>
    )
  }
  return (
    <nav aria-label={tr('Main')} className={cn('flex flex-col', collapsed ? 'gap-1.5' : 'gap-0.5')}>
      {main.map(link)}
      <div className="menu-sep !my-3" />
      {secondary.map(link)}
    </nav>
  )
}

export function Shell({ children, signOut }: ShellProps) {
  useLanguage()
  const [preference, setPreference] = useState(() => {
    const stored = localStorage.getItem('ws.sidebar')
    return stored ? stored === 'collapsed' : window.matchMedia('(max-width: 1375px)').matches
  })
  const collapsed = preference
  const wide = useWide()
  const nav = useNavDrawer()
  useChatUnreadSync()
  const toggle = () => { localStorage.setItem('ws.sidebar', preference ? 'open' : 'collapsed'); setPreference(!preference) }
  // Widening the window swaps the drawer for the sidebar.
  if (wide && nav.open) nav.setOpen(false)
  const menuLabel = wide ? (collapsed ? tr('Expand sidebar') : tr('Collapse sidebar')) : nav.open ? tr('Close panel') : tr('Open navigation')
  return (
    <div className="flex h-dvh flex-col">
      <header className={cn('topbar', wide && '!gap-0 !ps-0')}>
        {/* pe-px matches the sidebar's right border, which takes 1px of its width. */}
        <div className={cn('flex shrink-0 items-center justify-center', wide && 'pe-px')} style={wide ? { width: SIDEBAR_COLLAPSED } : undefined}>
          <Button variant="ghost" icon={<Menu size={20} />} aria-label={menuLabel} title={menuLabel}
            aria-expanded={wide ? !collapsed : nav.open} aria-controls={wide ? 'sidebar' : 'nav-drawer'}
            onClick={() => (wide ? toggle() : nav.setOpen(!nav.open))} />
        </div>
        {/* ps-7 is .app-main's left padding, so the logo starts on the page content's line. */}
        <div className={cn('shrink-0 max-sm:[&_.display]:hidden', wide && 'ps-7')}><Brand /></div>
        <div className="ms-auto flex items-center gap-2"><LanguagePicker /><ThemeToggle /><NotificationBell /><UserMenu signOut={signOut} /></div>
      </header>
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {wide && <motion.aside id="sidebar" className="sidebar" initial={false} animate={{ width: collapsed ? SIDEBAR_COLLAPSED : '15.75rem', paddingInline: collapsed ? '.5rem' : '.75rem' }} transition={MOTION.spring}>
          <div className="min-h-0 flex-1 overflow-y-auto"><SideLinks collapsed={collapsed} group="desktop" /></div>
          <div className="border-t border-line pt-3">
            <div className={cn('flex', collapsed && 'justify-center')}>
              <WorkspaceSwitcher compact={collapsed} placement={collapsed ? 'side' : 'top'} />
            </div>
          </div>
        </motion.aside>}
        <main id="app-scroll" className="min-w-0 flex-1 overflow-y-auto" inert={nav.open}><div className="app-main">{children}</div></main>
        {!wide && <NavDrawer open={nav.open} onClose={() => nav.setOpen(false)} />}
      </div>
    </div>
  )
}
