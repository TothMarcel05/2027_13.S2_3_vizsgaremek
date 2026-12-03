/**
 * One room's history: the newest page first, older pages on demand, live changes merged in by id.
 * The loaded messages are always the newest N without gaps, so the next page follows from N and
 * stays right however many messages arrived or were deleted in the meantime.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { chatApi, MESSAGE_PAGE_SIZE } from '../../api/services'
import type { ChatMessage, ID } from '../../api/types'
import { tr, useLanguage } from '../../i18n'

const POLL_MS = 5_000

const byTime = (a: ChatMessage, b: ChatMessage) =>
  Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id)

function merge(current: ChatMessage[], incoming: ChatMessage[], removed: ReadonlySet<ID>) {
  const rows = new Map(current.map((m) => [m.id, m]))
  incoming.forEach((m) => rows.set(m.id, m))
  return [...rows.values()].filter((m) => !removed.has(m.id)).sort(byTime)
}

/**
 * Applies a fresh newest page: also drops what was deleted without us hearing about it. `known` holds
 * the ids loaded before the request, so a message that arrived while it was running is kept.
 */
function reconcile(current: ChatMessage[], page: ChatMessage[], known: ReadonlySet<ID>, removed: ReadonlySet<ID>) {
  const full = page.length === MESSAGE_PAGE_SIZE
  const ids = new Set(page.map((m) => m.id))
  // More than a page arrived while away: keeping the old rows would leave a hole.
  if (full && known.size && !page.some((m) => known.has(m.id))) {
    return merge(current.filter((m) => !known.has(m.id)), page, removed)
  }
  const oldest = page[0]
  const kept = current.filter((m) =>
    !known.has(m.id) || ids.has(m.id) || (full && !!oldest && Date.parse(m.createdAt) <= Date.parse(oldest.createdAt)))
  return merge(kept, page, removed)
}

export function useRoomMessages(roomId: ID, live: boolean) {
  useLanguage()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [status, setStatus] = useState<'pending' | 'ready' | 'error'>('pending')
  const [error, setError] = useState<Error | null>(null)
  const [hasOlder, setHasOlder] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [olderError, setOlderError] = useState<Error | null>(null)
  const removed = useRef(new Set<ID>())
  const current = useRef<ChatMessage[]>([])
  const loaded = useRef(false)
  const refreshing = useRef(false)
  useEffect(() => { current.current = messages }, [messages])

  const refresh = useCallback(async () => {
    if (refreshing.current) return
    refreshing.current = true
    const known = new Set(current.current.map((m) => m.id))
    try {
      const page = await chatApi.messages(roomId, 1)
      setMessages((rows) => reconcile(rows, page, known, removed.current))
      if (!loaded.current) setHasOlder(page.length === MESSAGE_PAGE_SIZE)
      loaded.current = true
      setError(null)
      setStatus('ready')
    } catch (e) {
      setError(e instanceof Error ? e : new Error(tr('Messages couldn’t be loaded.')))
      // A failed background refresh keeps the history on screen.
      if (!loaded.current) setStatus('error')
    } finally {
      refreshing.current = false
    }
  }, [roomId])

  useEffect(() => { void refresh() }, [refresh])

  useEffect(() => {
    if (live) return
    const timer = window.setInterval(() => { if (!document.hidden) void refresh() }, POLL_MS)
    return () => window.clearInterval(timer)
  }, [live, refresh])

  const loadOlder = useCallback(async () => {
    setLoadingOlder(true)
    setOlderError(null)
    try {
      const page = await chatApi.messages(roomId, Math.floor(current.current.length / MESSAGE_PAGE_SIZE) + 1)
      setMessages((rows) => merge(rows, page, removed.current))
      setHasOlder(page.length === MESSAGE_PAGE_SIZE)
    } catch (e) {
      setOlderError(e instanceof Error ? e : new Error(tr('Older messages couldn’t be loaded.')))
    } finally {
      setLoadingOlder(false)
    }
  }, [roomId])

  const add = useCallback((message: ChatMessage) => setMessages((rows) => merge(rows, [message], removed.current)), [])
  const remove = useCallback((id: ID) => {
    removed.current.add(id)
    setMessages((rows) => rows.filter((m) => m.id !== id))
  }, [])

  const retry = useCallback(() => {
    setStatus('pending')
    void refresh()
  }, [refresh])

  return {
    messages, status, error, retry, refresh, add, remove,
    hasOlder, loadingOlder, olderError, loadOlder,
  }
}

export type RoomMessages = ReturnType<typeof useRoomMessages>
