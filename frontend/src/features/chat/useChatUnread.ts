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

export function useChatUnread() {
  return useQuery({ queryKey: UNREAD_KEY, queryFn: chatApi.unread, enabled: CHAT_AVAILABLE })
}

/**
 * Keeps the chat counters and the notification list current: pushed by the hub, polled while it is
 * unreachable. Mounted once, by the application frame.
 */
export function useChatUnreadSync() {
  const client = useQueryClient()
  const reload = useCallback(() => void client.invalidateQueries({ queryKey: UNREAD_KEY }), [client])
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
