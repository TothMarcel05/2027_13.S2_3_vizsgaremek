/** The application frame: collapsible sidebar and top bar, with a drawer on small screens. */
import { LanguagePicker } from '../LanguagePicker'
import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router'
import { motion } from 'framer-motion'
import { PanelLeft, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { MOTION } from '../../lib/motion'
import { cn } from '../../lib/utils'
import { Button } from '../ui/core'
import { Drawer } from '../ui/overlay'
import { ThemeToggle } from '../../lib/theme'
import { useChatUnreadSync } from '../../features/chat/useChatUnread'
import { Brand, isActive, NavBadge, NotificationBell, useNavItems, UserMenu, WorkspaceSwitcher } from './shared'
import { dateLocale, tr, useLanguage } from '../../i18n'
import { useToday } from '../../lib/useToday'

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
  const today = useToday()
  const [preference, setPreference] = useState(() => {
    const stored = localStorage.getItem('ws.sidebar')
    return stored ? stored === 'collapsed' : window.matchMedia('(max-width: 1375px)').matches
  })
  const collapsed = preference
  const wide = useWide()
  const nav = useNavDrawer()
  useChatUnreadSync()
  const toggle = () => { localStorage.setItem('ws.sidebar', preference ? 'open' : 'collapsed'); setPreference(!preference) }
  return (
    <div className="flex min-h-dvh">
      {wide && <motion.aside className="sidebar" initial={false} animate={{ width: collapsed ? '4.75rem' : '15.75rem', paddingInline: collapsed ? '.5rem' : '.75rem' }} transition={MOTION.spring}>
        <div className={cn('mb-4 flex items-center', collapsed ? 'justify-center' : 'ps-3')}>
          <Brand compact={collapsed} />
        </div>
        <SideLinks collapsed={collapsed} group="desktop" />
        <div className="mt-auto border-t border-line pt-3">
          <div className={cn('flex', collapsed && 'justify-center')}>
            <WorkspaceSwitcher compact={collapsed} placement={collapsed ? 'side' : 'top'} />
          </div>
        </div>
      </motion.aside>}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="topbar">
          <Button variant="ghost" icon={wide ? (collapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />) : <PanelLeft size={19} />} aria-label={wide ? (collapsed ? tr('Expand sidebar') : tr('Collapse sidebar')) : tr('Open navigation')} title={wide ? (collapsed ? tr('Expand sidebar') : tr('Collapse sidebar')) : tr('Open navigation')} onClick={() => (wide ? toggle() : nav.setOpen(true))} />
          <p className="text-sm text-muted max-md:hidden">{today.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <div className="ms-auto flex items-center gap-2"><LanguagePicker /><ThemeToggle /><NotificationBell /><UserMenu signOut={signOut} /></div>
        </header>
        <main className="app-main">{children}</main>
      </div>
      <Drawer side="left" open={nav.open} onClose={() => nav.setOpen(false)} title={<Brand />}>
        <div className="flex min-h-full flex-col">
          <SideLinks group="mobile" />
          <div className="mt-auto border-t border-line pt-3"><WorkspaceSwitcher placement="top" /></div>
        </div>
      </Drawer>
    </div>
  )
}
