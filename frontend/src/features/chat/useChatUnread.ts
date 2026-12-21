/** Unread chat state, shared by the navigation badge, the notification bell and the chat screen. Also keeps notifications fresh. */
import { useCallback, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CHAT_AVAILABLE, chatApi } from '../../api/services'
import type { ChatUnreadSummary, ID } from '../../api/types'
import { useChatHub } from './useChatHub'

const UNREAD_KEY = ['chat', 'unread'] as const
/** How often the counters are reloaded while the hub is unreachable. */
const POLL_MS = 15_000
const NOTIFICATIONS_KEY = ['notifications'] as const
/** How often notifications are reloaded while the hub is unreachable. */
const NOTIFICATION_POLL_MS = 30_000

export const chatRoomKeys = {
  list: (workspaceId: ID) => ['chat', 'rooms', workspaceId] as const,
  access: (workspaceId: ID) => ['chat', 'access', workspaceId] as const,
}
const ROOMS_PREFIX = ['chat', 'rooms'] as const

export function useChatUnread() {
  return useQuery({ queryKey: UNREAD_KEY, queryFn: chatApi.unread, enabled: CHAT_AVAILABLE })
}

/**
 * The unread count for the active workspace only. The server counts every room the user belongs to,
 * but the chat screen lists one workspace's rooms (plus system-admin direct rooms), so the badge
 * counts just those, sharing the room list's query with the chat screen.
 */
export function useWorkspaceChatUnread(workspaceId: ID): number {
  const summary = useChatUnread().data
  const rooms = useQuery({ queryKey: chatRoomKeys.list(workspaceId), queryFn: () => chatApi.rooms(workspaceId), enabled: CHAT_AVAILABLE })
  if (!summary || !rooms.data) return 0
  const visible = new Set(rooms.data.map((r) => r.id))
  return summary.rooms.reduce((sum, r) => (visible.has(r.roomId) ? sum + r.unreadCount : sum), 0)
}

/**
 * Keeps the chat counters and the notification list current: pushed by the hub, polled while it is
 * unreachable. Mounted once, by the application frame.
 */
export function useChatUnreadSync() {
  const client = useQueryClient()
  // Rooms are reloaded too: the badge only counts rooms of the active workspace's list.
  const reload = useCallback(() => {
    void client.invalidateQueries({ queryKey: UNREAD_KEY })
    void client.invalidateQueries({ queryKey: ROOMS_PREFIX })
  }, [client])
  const reloadNotifications = useCallback(() => void client.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }), [client])
  const live = useChatHub({
    onMessage: reload, onDeleted: reload, onRoom: reload, onRead: reload,
    onNotification: reloadNotifications,
    onResync: () => { reload(); reloadNotifications() },
  })

  useEffect(() => {
    if (!CHAT_AVAILABLE || live) return
    const timer = window.setInterval(() => { if (!document.hidden) reload() }, POLL_MS)
    const notifications = window.setInterval(() => { if (!document.hidden) reloadNotifications() }, NOTIFICATION_POLL_MS)
    return () => {
      window.clearInterval(timer)
      window.clearInterval(notifications)
    }
  }, [live, reload, reloadNotifications])
}

const without = (summary: ChatUnreadSummary, roomId: ID): ChatUnreadSummary => {
  const count = summary.rooms.find((r) => r.roomId === roomId)?.unreadCount ?? 0
  return {
    totalCount: summary.totalCount - count,
    rooms: summary.rooms.filter((r) => r.roomId !== roomId),
    messages: summary.messages.filter((m) => m.roomId !== roomId),
  }
}

/**
 * Marks the open room as read whenever its newest message changes, while it is really on screen:
 * a hidden tab marks it on return.
 */
export function useMarkRoomRead(roomId: ID, newestMessageId: ID | undefined, visible: boolean) {
  const client = useQueryClient()
  useEffect(() => {
    if (!visible || !newestMessageId) return
    const mark = () => {
      if (document.hidden) return
      // Cleared at once; the reload afterwards brings the server's count, or restores it on failure.
      void client.cancelQueries({ queryKey: UNREAD_KEY })
      client.setQueryData<ChatUnreadSummary>(UNREAD_KEY, (summary) => summary && without(summary, roomId))
      void chatApi.markRead(roomId)
        .catch(() => undefined)
        .finally(() => void client.invalidateQueries({ queryKey: UNREAD_KEY }))
    }
    mark()
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [client, roomId, newestMessageId, visible])
}
