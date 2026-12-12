import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageSquarePlus, MessagesSquare, Plus, Search, WifiOff } from 'lucide-react'
import { CHAT_AVAILABLE, chatApi } from '../../api/services'
import type { ChatMessage, ChatRoom, ID } from '../../api/types'
import { useMe, useWorkspace } from '../../lib/data'
import { cn, timeAgo, useMediaQuery } from '../../lib/utils'
import { Button, EmptyState, ErrorState, Skeleton } from '../../components/ui/core'
import { useToast } from '../../components/ui/overlay'
import { NewDirectModal, NewRoomModal } from './ChatModals'
import { RoomIcon, roomName, RoomProjectBadge } from './room'
import { Thread } from './Thread'
import { useChatHub } from './useChatHub'
import { chatRoomKeys, useChatUnread, useMarkRoomRead } from './useChatUnread'
import { useRoomMessages, type RoomMessages } from './useRoomMessages'
import { tr, useLanguage } from '../../i18n'

/** How often the room list is reloaded while the hub is unreachable. */
const ROOM_POLL_MS = 10_000

const GROUPS: { label: string; match: (r: ChatRoom) => boolean }[] = [
  { get label() { return tr('Workspace channels') }, match: (r) => r.kind === 'project_channel' && !r.projectId },
  { get label() { return tr('Project rooms') }, match: (r) => r.kind === 'project_channel' && !!r.projectId },
  { get label() { return tr('Group chats') }, match: (r) => r.kind === 'group' },
  { get label() { return tr('Direct messages') }, match: (r) => r.kind === 'direct' },
]

const roomKeys = chatRoomKeys

const lastActivity = (r: ChatRoom) => Date.parse(r.lastMessage?.createdAt ?? r.createdAt ?? '') || 0

function preview(r: ChatRoom) {
  const last = r.lastMessage
  return last ? last.text || last.attachments[0]?.fileName || tr('Attachment') : tr('No messages yet')
}

type HistoryRef = { current: { roomId: ID; history: RoomMessages } | null }

/** Holds the open room's history, and lends it to the hub handlers above. */
function Conversation({ room, live, visible, historyRef, onBack, onChanged }: {
  room: ChatRoom; live: boolean; visible: boolean; historyRef: HistoryRef; onBack: () => void; onChanged: () => void
}) {
  useLanguage()
  const history = useRoomMessages(room.id, live)
  useMarkRoomRead(room.id, history.messages.at(-1)?.id, visible)
  useEffect(() => {
    historyRef.current = { roomId: room.id, history }
    return () => { historyRef.current = null }
  })
  return <Thread room={room} history={history} onBack={onBack} onChanged={onChanged} />
}

function ChatWorkspace() {
  useLanguage()
  const { workspace } = useWorkspace()
  const me = useMe()
  const client = useQueryClient()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  // `/chat?room=<id>`: a link to one conversation, such as an unread message in the notification bell.
  const linked = params.get('room')
  const [selected, setSelected] = useState<ID | null>(linked)
  const [search, setSearch] = useState('')
  const [mobileThread, setMobileThread] = useState(!!linked)
  const wide = useMediaQuery('(min-width: 960px)')
  const [dialog, setDialog] = useState<'direct' | 'room' | null>(null)
  const unreadQuery = useChatUnread()
  const unread = new Map(unreadQuery.data?.rooms.map((r) => [r.roomId, r.unreadCount]))
  const historyRef: HistoryRef = useRef(null)
  const listKey = roomKeys.list(workspace.id)
  const reloadRooms = () => void client.invalidateQueries({ queryKey: listKey })

  const live = useChatHub({
    onMessage: (message: ChatMessage) => {
      const open = historyRef.current
      if (open?.roomId === message.roomId) open.history.add(message)
      const known = client.getQueryData<ChatRoom[]>(listKey)
      if (!known?.some((r) => r.id === message.roomId)) reloadRooms()
      else client.setQueryData<ChatRoom[]>(listKey, known.map((r) => (r.id === message.roomId ? { ...r, lastMessage: message } : r)))
    },
    onDeleted: ({ roomId, messageId }) => {
      const open = historyRef.current
      if (open?.roomId === roomId) open.history.remove(messageId)
      reloadRooms()
    },
    // Not filtered by workspace: a conversation with a system admin is listed in every workspace.
    onRoom: () => reloadRooms(),
    onRemoved: ({ roomId }) => {
      if (selected === roomId) setSelected(null)
    },
    onResync: () => {
      reloadRooms()
      void historyRef.current?.history.refresh()
    },
  })

  const query = useQuery({ queryKey: listKey, queryFn: () => chatApi.rooms(workspace.id), refetchInterval: live ? false : ROOM_POLL_MS })
  const access = useQuery({ queryKey: roomKeys.access(workspace.id), queryFn: () => chatApi.canCreateRoom(workspace.id) })
  const rooms = [...(query.data ?? [])].sort((a, b) => lastActivity(b) - lastActivity(a))
  const active = rooms.find((r) => r.id === selected)

  // The link stays in the address until another room is chosen, so a remount still lands on it.
  const select = (id: ID) => {
    setSelected(id)
    if (linked && linked !== id) setParams({}, { replace: true })
  }

  const [followed, setFollowed] = useState(linked)
  if (linked !== followed) {
    setFollowed(linked)
    if (linked) {
      setSelected(linked)
      setMobileThread(true)
    }
  }
  // The linked room may be newer than the cached list.
  useEffect(() => {
    if (linked) void client.invalidateQueries({ queryKey: roomKeys.list(workspace.id) })
  }, [linked, client, workspace.id])

  // Leaving the thread drops the link, so following the same one again reopens it.
  const back = () => {
    setMobileThread(false)
    if (linked) setParams({}, { replace: true })
  }

  // Chosen once, so the open conversation doesn't change when another room gets a message. Only while
  // nothing is selected: a room just opened may not be in the list yet.
  // The first room with unread messages wins, else the most recent one; this also opens a conversation
  // that arrives live (a new direct message or room) while nothing is open.
  const fallback = (rooms.find((r) => unread.get(r.id)) ?? rooms[0])?.id
  if (selected === null && fallback && !unreadQuery.isPending) setSelected(fallback)
  // The open room is gone from a fresh list (the user left it or was removed): fall back to another.
  if (selected && selected !== linked && query.data && !query.isFetching && !query.data.some((r) => r.id === selected)) setSelected(null)

  const opened = (room: ChatRoom) => {
    client.setQueryData<ChatRoom[]>(listKey, (list = []) => (list.some((r) => r.id === room.id) ? list : [...list, room]))
    reloadRooms()
    select(room.id)
    setSearch('')
    setMobileThread(true)
    setDialog(null)
  }

  // `/chat?dm=<userId>`: open (or create) the one-to-one room with that person and focus it.
  const dmTarget = params.get('dm')
  const handledDm = useRef<string | null>(null)
  useEffect(() => {
    if (!dmTarget || handledDm.current === dmTarget) return
    handledDm.current = dmTarget
    setParams({}, { replace: true })
    chatApi.directRoom(workspace.id, dmTarget).then(opened).catch((e: Error) => toast(e.message, 'error'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dmTarget])
  useEffect(() => { if (!dmTarget) handledDm.current = null }, [dmTarget])

  const term = search.trim().toLowerCase()
  const matching = rooms.filter((r) => roomName(r, me?.id).toLowerCase().includes(term))

  return (
    <div className="chat-frame">
      <h1 className="sr-only">{tr('Team chat')}</h1>
      <aside className={cn('chat-list', mobileThread && 'max-md:hidden')}>
        <div className="flex flex-col gap-2 border-b border-line p-3">
          <label className="search-box !w-full"><Search size={14} /><input aria-label={tr('Find a conversation')} placeholder={tr('Find a conversation')} value={search} onChange={(e) => setSearch(e.target.value)} /></label>
          <div className="flex gap-2">
            <Button size="sm" className="flex-1" icon={<MessageSquarePlus size={14} />} onClick={() => setDialog('direct')}>{tr('Message')}</Button>
            <Button size="sm" className="flex-1" icon={<Plus size={14} />} disabled={!access.data} onClick={() => setDialog('room')}
              title={access.data === false ? tr('You don’t have permission to create rooms') : access.isError ? access.error.message : undefined}>{tr('Room')}</Button>
          </div>
          {!live && !query.isPending && <p className="flex items-center gap-1.5 text-xs text-muted" role="status"><WifiOff size={12} />{tr('Live updates paused, checking periodically')}</p>}
        </div>
        <div className="flex-1 overflow-y-auto p-2">
          {query.isPending && <div className="space-y-2" aria-label={tr('Loading conversations')}>{Array.from({ length: 7 }, (_, i) => <Skeleton key={i} className="h-11" />)}</div>}
          {query.data && term && !matching.length && <p className="p-2 text-sm text-muted">{tr('No conversation matches.')}</p>}
          {GROUPS.map((g) => {
            const rows = matching.filter(g.match)
            return rows.length > 0 && (
              <div key={g.label} className="mb-3">
                <p className="menu-label">{g.label}</p>
                {rows.map((r) => {
                  const count = r.id === active?.id ? 0 : unread.get(r.id) ?? 0
                  return (
                    <button key={r.id} type="button" aria-current={r.id === active?.id} className={cn('channel-row', r.id === active?.id && 'channel-on')} onClick={() => { select(r.id); setMobileThread(true) }}>
                      <RoomIcon room={r} meId={me?.id} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className={cn('min-w-0 truncate text-sm', count ? 'font-semibold' : 'font-medium')}>{roomName(r, me?.id)}</span>
                          <RoomProjectBadge room={r} />
                        </span>
                        <span className="block truncate text-xs text-muted">{preview(r)}</span>
                      </span>
                      {count > 0 ? <span className="count-badge">{count}</span> : <span className="shrink-0 text-[0.68rem] text-muted">{r.lastMessage && timeAgo(r.lastMessage.createdAt).replace(' ago', '')}</span>}
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
      </aside>
      <div className={cn('flex min-w-0 flex-1', !mobileThread && 'max-md:hidden')}>
        {query.isError && !query.data ? <div className="m-auto"><ErrorState error={query.error} retry={() => void query.refetch()} /></div>
          : active ? <Conversation key={active.id} room={active} live={live} visible={wide || mobileThread} historyRef={historyRef} onBack={back} onChanged={reloadRooms} />
          : !query.isPending && (
            <div className="m-auto">
              {rooms.length
                ? <EmptyState icon={<MessagesSquare size={20} />} title={tr('Choose a conversation')} />
                : <EmptyState icon={<MessagesSquare size={20} />} title={tr('No conversations yet')}>{access.data ? tr('Send someone a direct message or create a room to get started.') : tr('Send someone a direct message to get started.')}</EmptyState>}
            </div>
          )}
      </div>
      {dialog === 'direct' && <NewDirectModal onClose={() => setDialog(null)} onOpened={opened} />}
      {dialog === 'room' && <NewRoomModal onClose={() => setDialog(null)} onOpened={opened} />}
    </div>
  )
}

export function Chat() {
  useLanguage()
  const { workspace } = useWorkspace()
  if (!CHAT_AVAILABLE) {
    return (
      <div className="card">
        <EmptyState icon={<MessagesSquare size={20} />} title={tr('Chat needs the live backend')}>{tr('It has no demo data. Start the API and set VITE_USE_MOCK=false to use it.')}</EmptyState>
      </div>
    )
  }
  // Keyed, so switching workspace starts with a clean selection and connection.
  return <ChatWorkspace key={workspace.id} />
}
