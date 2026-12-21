/** Pieces every shell reuses: navigation data, workspace switcher, notifications, user menu. */
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { Bell, CalendarDays, Check, ChevronsUpDown, FolderKanban, HardDrive, Home, LogOut, MessagesSquare, Plus, Settings2, ShieldCheck, Trash2, UserRound, AtSign, CheckSquare, Mail, FileText, Info, Megaphone, Clock, MessageSquare, type LucideIcon } from 'lucide-react'
import { BrandLogo } from '../BrandLogo'
import { invitationInbox, notificationService, type IncomingInvitation } from '../../api/planner'
import { CreateWorkspaceModal } from './CreateWorkspaceModal'
import type { ChatUnreadMessage, Notification } from '../../api/types'
import { useChatUnread, useWorkspaceChatUnread } from '../../features/chat/useChatUnread'
import { useAction, useMe, useWorkspace } from '../../lib/data'
import { cn, hueFrom, timeAgo } from '../../lib/utils'
import { MOTION } from '../../lib/motion'
import { Avatar, Badge, Button, EmptyState, ProfileBio, Skeleton, hueStyle, initials } from '../ui/core'
import { Drawer, Modal, Popover } from '../ui/overlay'
import { tr, useLanguage } from '../../i18n'

export const NAV = [
  { to: '/', get label() { return tr('Overview') }, icon: Home },
  { to: '/projects', get label() { return tr('Projects') }, icon: FolderKanban },
  { to: '/chat', get label() { return tr('Chat') }, icon: MessagesSquare },
  { to: '/calendar', get label() { return tr('Calendar') }, icon: CalendarDays },
  { to: '/files', get label() { return tr('Files') }, icon: HardDrive },
  { to: '/trash', get label() { return tr('Trash') }, icon: Trash2 },
]
export const NAV_SECONDARY = [
  { to: '/workspace', get label() { return tr('Workspace') }, icon: Settings2 },
  { to: '/admin', get label() { return tr('Admin') }, icon: ShieldCheck },
]

export function useNavItems() {
  useLanguage()
  const me = useMe()
  return { main: NAV, secondary: NAV_SECONDARY.filter((n) => n.to !== '/admin' || me?.systemRole === 'super_admin') }
}
export const isActive = (pathname: string, to: string) => (to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`))

export function Brand({ compact }: { compact?: boolean }) {
  useLanguage()
  return (
    <span className="flex items-center gap-2.5">
      <BrandLogo variant="icon" alt={compact ? 'Okligon' : ''} />
      {!compact && <span className="display text-xl">Okligon</span>}
    </span>
  )
}

const WsTile = ({ name, hue }: { name: string; hue: number }) => <span className="ws-tile" style={hueStyle(hue)}>{initials(name)}</span>

export function WorkspaceSwitcher({ compact, placement = 'bottom' }: { compact?: boolean; placement?: 'bottom' | 'top' | 'side' | 'side-start' }) {
  useLanguage()
  const { workspace, workspaces, setWorkspace } = useWorkspace()
  const navigate = useNavigate()
  const me = useMe()
  const [creating, setCreating] = useState(false)
  const [showInvites, setShowInvites] = useState(false)
  const invites = useQuery({ queryKey: ['my-invitations'], queryFn: invitationInbox.list })
  const respond = useAction((v: { invitation: IncomingInvitation; accept: boolean }) => invitationInbox.respond(v.invitation, v.accept))
  const pending = invites.data?.length ?? 0
  return (
    <>
      <Popover
        placement={placement} className="max-h-[calc(100dvh-10rem)] w-72 overflow-y-auto p-1.5 max-md:max-w-[calc(min(19rem,88vw)-2.5rem)]" wrapClass="min-w-0"
        trigger={({ open, toggle }) => (
          <button type="button" onClick={toggle} aria-expanded={open} aria-label={tr('Workspace: {{name}}. Switch workspace', { name: workspace.name })} className={cn('ws-trigger', compact && 'ws-trigger-compact')}>
            <span className="relative">
              <WsTile name={workspace.name} hue={workspace.hue} />
              {pending > 0 && <span className="absolute -end-1 -top-1 size-2.5 rounded-full border-2 border-surface bg-accent" />}
            </span>
            {!compact && (<>
              <span className="min-w-0 flex-1 text-start">
                <span className="block truncate text-sm font-semibold" title={workspace.name}>{workspace.name}</span>
                <span className="block text-xs text-muted">{workspace.plan ? tr('{{plan}} plan', { plan: workspace.plan }) : workspace.ownerId === me?.id ? tr('Owned by you') : tr('Shared with you')}</span>
              </span>
              <ChevronsUpDown size={14} className="shrink-0 text-muted" />
            </>)}
          </button>
        )}
      >
        {(close) => (<>
          <p className="menu-label">{tr('Workspaces')}</p>
          {workspaces.map((w) => (
            <button key={w.id} type="button" className="menu-item" onClick={() => { setWorkspace(w.id); close(); navigate('/') }}>
              <WsTile name={w.name} hue={w.hue} /><span className="min-w-0 flex-1 truncate" title={w.name}>{w.name}</span>
              {w.id === workspace.id && <Check size={15} className="shrink-0 text-accent" />}
            </button>
          ))}
          <div className="menu-sep" />
          <button type="button" className="menu-item" onClick={() => { setCreating(true); close() }}><Plus size={16} />{' '}{tr('Create workspace')}</button>
          <button type="button" className="menu-item" onClick={() => { setShowInvites(true); close() }}>
            <Mail size={16} /><span className="flex-1">{tr('Pending invitations')}</span>{pending > 0 && <span className="count-badge">{pending}</span>}
          </button>
        </>)}
      </Popover>

      <CreateWorkspaceModal open={creating} onClose={() => setCreating(false)} onCreated={(id) => { setWorkspace(id); navigate('/') }} />

      <Modal open={showInvites} onClose={() => setShowInvites(false)} title={tr('Pending invitations')} description={tr('Workspaces and projects you’ve been invited to.')}>
        {invites.isError && <p className="text-sm text-danger" role="alert">{invites.error.message}</p>}
        {invites.isPending && <Skeleton className="h-14" />}
        {invites.isSuccess && !pending && <EmptyState icon={<Mail size={18} />} title={tr('You’re all caught up')} />}
        <AnimatePresence initial={false}>
          {invites.data?.map((i) => (
            <motion.div key={i.id} layout exit={{ opacity: 0, height: 0 }} className="row-card flex flex-wrap items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 break-words text-sm font-medium">{i.targetName} <Badge>{tr(i.kind)}</Badge></p>
                <p className="break-words text-xs text-muted">{i.role ? tr('{{name}} invited you as {{role}}', { name: i.invitedBy, role: i.role }) : tr('{{name}} invited you', { name: i.invitedBy })} · {timeAgo(i.sentAt)}</p>
              </div>
              <Button size="sm" variant="ghost" disabled={respond.isPending} onClick={() => respond.mutate({ invitation: i, accept: false })}>{tr('Decline')}</Button>
              <Button size="sm" variant="primary" disabled={respond.isPending} onClick={() => respond.mutate({ invitation: i, accept: true })}>{tr('Accept')}</Button>
            </motion.div>
          ))}
        </AnimatePresence>
      </Modal>
    </>
  )
}

const capped = (count: number) => (count > 99 ? '99+' : count)

/** The unread-message count beside a navigation entry; nothing for other entries or when all is read. */
export function NavBadge({ to, className }: { to: string; className?: string }) {
  useLanguage()
  const { workspace } = useWorkspace()
  const count = useWorkspaceChatUnread(workspace.id)
  if (to !== '/chat' || !count) return null
  return <span className={cn('count-badge', className)} aria-label={tr('{{count}} unread messages', { count })}>{capped(count)}</span>
}

function UnreadMessageRow({ m, onOpen }: { m: ChatUnreadMessage; onOpen: () => void }) {
  useLanguage()
  const sender = m.senderName ?? tr('Former member')
  const room = m.roomName === null ? tr('Direct message') : m.roomName
  return (
    <li className="note-row note-unread">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 gap-3 text-start">
        <Avatar user={{ name: sender, hue: hueFrom(m.roomId), avatarUrl: m.senderAvatarUrl }} size={29} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{sender}</span>
            <span className="shrink-0 text-[0.7rem] text-muted">{timeAgo(m.createdAt)}</span>
          </span>
          <span className="block truncate text-[0.7rem] text-muted">{room}</span>
          <span className="line-clamp-2 break-words text-xs">{m.preview}</span>
        </span>
      </button>
    </li>
  )
}

const NOTE_ICON: Record<Notification['type'], LucideIcon> = {
  task: CheckSquare, mention: AtSign, invite: Mail, file: FileText, system: Info,
  broadcast: Megaphone, deadline: Clock, chat: MessageSquare, role: ShieldCheck,
}

function NotificationRow({ n, onOpen, onRead, onRemove }: { n: Notification; onOpen: () => void; onRead: () => void; onRemove: () => void }) {
  useLanguage()
  const Icon = NOTE_ICON[n.type]
  return (
    <motion.li layout className={cn('note-row', !n.read && 'note-unread')}>
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 gap-3 text-start">
        <span className="note-icon shrink-0"><Icon size={14} /></span>
        <span className="min-w-0">
          <span className="line-clamp-2 break-words text-sm font-medium" title={n.title}>{n.title}</span>
          {n.body && <span className="line-clamp-3 break-words text-xs text-muted" title={n.body}>{n.body}</span>}
          <span className="mt-0.5 block text-[0.7rem] text-muted">{timeAgo(n.createdAt)}</span>
        </span>
      </button>
      {!n.read && <Button size="sm" variant="ghost" className="shrink-0" icon={<Check size={14} />} aria-label={tr('Mark “{{title}}” as read', { title: n.title })} title={tr('Mark as read')} onClick={onRead} />}
      <Button size="sm" variant="ghost" className="shrink-0" icon={<Trash2 size={14} />} aria-label={tr('Delete “{{title}}”', { title: n.title })} title={tr('Delete')} onClick={onRemove} />
    </motion.li>
  )
}

export function NotificationBell({ placement = 'bottom', align = 'right' }: { placement?: 'bottom' | 'side'; align?: 'left' | 'right' }) {
  useLanguage()
  const navigate = useNavigate()
  const [drawer, setDrawer] = useState(false)
  const [filter, setFilter] = useState<'all' | 'unread'>('all')
  const query = useQuery({ queryKey: ['notifications'], queryFn: notificationService.list })
  const list = query.data?.items ?? []
  const unread = query.data?.unread ?? 0
  const chat = useChatUnread()
  const messages = chat.data?.messages ?? []
  const unreadMessages = chat.data?.totalCount ?? 0
  const total = unread + unreadMessages
  const { workspace, workspaces, setWorkspace } = useWorkspace()
  const openRoom = (m: ChatUnreadMessage, close: () => void) => {
    close()
    // A room is listed in its own workspace. A system admin's direct room may belong to one
    // the user isn't in; it is listed in every workspace, so there is nothing to switch to.
    if (m.workspaceId !== workspace.id && workspaces.some((w) => w.id === m.workspaceId)) setWorkspace(m.workspaceId)
    navigate(`/chat?room=${m.roomId}`)
  }
  const markRead = useAction(notificationService.markRead)
  const remove = useAction(notificationService.remove)
  const markAll = useAction(notificationService.markAllRead, { success: tr('All caught up') })
  const rows = (items: Notification[], close: () => void) => (
    <ul className="flex flex-col">
      {items.map((n) => (
        <NotificationRow key={n.id} n={n} onRead={() => markRead.mutate(n.id)} onRemove={() => remove.mutate(n.id)}
          onOpen={() => { if (!n.read) markRead.mutate(n.id); close(); navigate(n.link) }} />
      ))}
    </ul>
  )
  const header = (
    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
      <p className="section-title">{tr('Notifications')}</p>
      <Button size="sm" variant="ghost" disabled={!unread} onClick={() => markAll.mutate()}>{tr('Mark all as read')}</Button>
    </div>
  )
  return (
    <>
      <Popover
        align={align} placement={placement} wrapClass="max-sm:static" className="w-[min(23rem,calc(100vw-2rem))] p-1.5 max-sm:!start-auto max-sm:!end-4"
        trigger={({ open, toggle }) => (
          <button type="button" className="icon-btn" onClick={toggle} aria-expanded={open} aria-label={tr('Notifications, {{total}} unread', { total })}>
            <motion.span key={total} animate={total ? { rotate: [0, -14, 12, -7, 0] } : {}} transition={{ duration: 0.55 }}><Bell size={18} /></motion.span>
            <AnimatePresence>
              {total > 0 && <motion.span className="bell-count" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={MOTION.spring}>{capped(total)}</motion.span>}
            </AnimatePresence>
          </button>
        )}
      >
        {(close) => (<>
          {header}
          <div className="max-h-[min(26rem,60dvh)] overflow-y-auto">
            {chat.isError && !chat.data && <p className="p-3 text-sm text-danger" role="alert">{chat.error.message}</p>}
            {unreadMessages > 0 && (
              <section aria-label={tr('Unread messages')} className="mb-1 border-b border-line pb-1">
                <p className="menu-label">{tr('Unread messages ({{value}})', { value: capped(unreadMessages) })}</p>
                <ul className="flex flex-col">
                  {messages.slice(0, 5).map((m) => <UnreadMessageRow key={m.messageId} m={m} onOpen={() => openRoom(m, close)} />)}
                </ul>
                {unreadMessages > Math.min(messages.length, 5) && (
                  <Button size="sm" variant="ghost" className="w-full" onClick={() => { close(); navigate('/chat') }}>
                    {unreadMessages - Math.min(messages.length, 5)}{' '}{tr('more in Chat')}</Button>
                )}
              </section>
            )}
            {query.isPending ? <div className="space-y-2 p-2"><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
              : query.isError ? <p className="p-3 text-sm text-danger" role="alert">{query.error.message}</p>
              : list.length ? rows(list.slice(0, 4), close) : !unreadMessages && <EmptyState icon={<Bell size={18} />} title={tr('Nothing yet')} />}
          </div>
          <Button variant="soft" className="mt-1 w-full" onClick={() => { close(); setDrawer(true) }}>{tr('View all notifications')}</Button>
        </>)}
      </Popover>
      <Drawer open={drawer} onClose={() => setDrawer(false)} title={tr('Notifications')}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1">
            {(['all', 'unread'] as const).map((f) => <Button key={f} size="sm" variant={filter === f ? 'soft' : 'ghost'} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f === 'all' ? tr('All') : tr('Unread ({{unread}})', { unread })}</Button>)}
          </div>
          <Button size="sm" variant="ghost" disabled={!unread} onClick={() => markAll.mutate()}>{tr('Mark all as read')}</Button>
        </div>
        {rows(list.filter((n) => filter === 'all' || !n.read), () => setDrawer(false))}
        {query.isError && <p className="text-sm text-danger" role="alert">{query.error.message}</p>}
        {filter === 'all' && query.isSuccess && !list.length && <EmptyState icon={<Bell size={18} />} title={tr('Nothing yet')} />}
        {filter === 'unread' && !unread && <EmptyState icon={<Check size={18} />} title={tr('No unread notifications')} />}
      </Drawer>
    </>
  )
}

export function UserMenu({ signOut, placement = 'bottom', align = 'right', detailed }: { signOut: () => void; placement?: 'bottom' | 'top' | 'side'; align?: 'left' | 'right'; detailed?: boolean }) {
  useLanguage()
  const me = useMe()
  const navigate = useNavigate()
  return (
    <Popover
      placement={placement} align={align} className="w-60 p-1.5" wrapClass={detailed ? 'min-w-0 flex-1' : ''}
      trigger={({ open, toggle }) => (
        <button type="button" onClick={toggle} aria-expanded={open} aria-label={tr('Account menu')} className={cn('flex items-center gap-2.5 rounded-full', detailed && 'w-full min-w-0')}>
          <Avatar user={me} size={detailed ? 32 : placement === 'side' ? 48 : 32} />
          {detailed && <span className="min-w-0 text-start"><span className="block truncate text-sm font-medium">{me?.name}</span><span className="block truncate text-xs text-muted">{me?.title || me?.email}</span></span>}
        </button>
      )}
    >
      {(close) => (<>
        <div className="px-2.5 py-2"><p className="truncate text-sm font-semibold" title={me?.name}>{me?.name}</p><p className="truncate text-xs text-muted" title={me?.email}>{me?.email}</p></div>
        <ProfileBio bio={me?.bio} className="mx-1 mb-1 max-h-28 overflow-y-auto !text-xs" />
        <div className="menu-sep" />
        <button type="button" className="menu-item" onClick={() => { close(); navigate('/profile') }}><UserRound size={16} />{' '}{tr('Profile settings')}</button>
        {/* <button type="button" className="menu-item" onClick={() => { close(); navigate('/workspace') }}><Settings2 size={16} />{' '}{tr('Workspace settings')}</button> */}
        <button type="button" className="menu-item" onClick={signOut}><LogOut size={16} />{' '}{tr('Sign out')}</button>
      </>)}
    </Popover>
  )
}
