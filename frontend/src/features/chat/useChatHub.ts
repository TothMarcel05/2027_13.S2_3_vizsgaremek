/**
 * The SignalR connection to `/hubs/chat`. The hub only pushes (chat messages, room changes and new
 * notifications); sending and deleting go through REST.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { HubConnectionBuilder, HubConnectionState, LogLevel, type HubConnection } from '@microsoft/signalr'
import { API_BASE, sessionStore } from '../../api/client'
import { userApi } from '../../api/users'
import { CHAT_AVAILABLE, toChatMessage } from '../../api/services'
import type { ChatMessage, ChatMessageDto, MessageDeletedEvent, RoomCreatedEvent } from '../../api/types'

const HUB_URL = `${API_BASE.replace(/\/api\/?$/, '')}/hubs/chat`
const RETRY_MS = 15_000

export interface ChatHubHandlers {
  onMessage?: (message: ChatMessage) => void
  onDeleted?: (event: MessageDeletedEvent) => void
  /** A room was created, or its members changed. */
  onRoom?: (event: RoomCreatedEvent) => void
  /** The user was taken out of a room, or left it (here or in another tab). */
  onRemoved?: (event: RoomCreatedEvent) => void
  /** A new notification was stored for the user. */
  onNotification?: () => void
  /** The user read a room, here or in another tab. */
  onRead?: () => void
  /** Events may have been missed: reload what is on screen. */
  onResync?: () => void
}

function isExpired(token: string) {
  try {
    const payload: unknown = JSON.parse(atob((token.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/')))
    return typeof payload === 'object' && payload !== null && 'exp' in payload
      && typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()
  } catch {
    return false
  }
}

/** The session's access token. SignalR has no refresh of its own, so an ordinary request renews it first. */
async function accessToken(): Promise<string> {
  const token = sessionStore.get()?.accessToken
  if (token && isExpired(token)) await userApi.me()
  return sessionStore.get()?.accessToken ?? ''
}

type Subscriber = { handlers: () => ChatHubHandlers }

const subscribers = new Set<Subscriber>()
let isLive = false
let disconnect: (() => void) | null = null
let activeConnection: HubConnection | null = null
/** The conversation on screen. The server doesn't raise notifications for it. */
let viewedRoom: string | null = null

/** Tells the hub which room this connection is looking at. A failure only means an extra notification. */
function callRoom(method: 'JoinRoom' | 'LeaveRoom', roomId: string) {
  if (activeConnection?.state !== HubConnectionState.Connected) return
  void activeConnection.invoke(method, roomId).catch(() => { /* re-sent after reconnecting */ })
}
const liveListeners = new Set<() => void>()

function watchLive(listener: () => void) {
  liveListeners.add(listener)
  return () => void liveListeners.delete(listener)
}

const each = (run: (subscriber: Subscriber) => void) => subscribers.forEach(run)

function setAllLive(live: boolean) {
  isLive = live
  liveListeners.forEach((listener) => listener())
}

/** Opens the one shared connection and returns how to close it. */
function connect() {
  const connection = new HubConnectionBuilder()
    .withUrl(HUB_URL, { accessTokenFactory: accessToken })
    .withAutomaticReconnect()
    .configureLogging(LogLevel.None)
    .build()
  activeConnection = connection
  let stopped = false
  let retry: number | undefined

  connection.on('ReceiveMessage', (dto: ChatMessageDto) => each((s) => s.handlers().onMessage?.(toChatMessage(dto))))
  connection.on('MessageDeleted', (event: MessageDeletedEvent) => each((s) => s.handlers().onDeleted?.(event)))
  connection.on('RoomCreated', (event: RoomCreatedEvent) => each((s) => s.handlers().onRoom?.(event)))
  connection.on('RoomMembersChanged', (event: RoomCreatedEvent) => each((s) => s.handlers().onRoom?.(event)))
  connection.on('RemovedFromRoom', (event: RoomCreatedEvent) => each((s) => {
    const handlers = s.handlers()
    handlers.onRemoved?.(event)
    handlers.onRoom?.(event)
  }))
  connection.on('RoomRead', () => each((s) => s.handlers().onRead?.()))
  connection.on('NotificationCreated', () => each((s) => s.handlers().onNotification?.()))

  const connected = () => {
    setAllLive(true)
    if (viewedRoom && !document.hidden) callRoom('JoinRoom', viewedRoom)
    each((s) => s.handlers().onResync?.())
  }
  const start = async () => {
    if (stopped || connection.state !== HubConnectionState.Disconnected) return
    try {
      await connection.start()
      if (stopped) await connection.stop()
      else connected()
    } catch {
      if (!stopped) retry = window.setTimeout(() => void start(), RETRY_MS)
    }
  }
  connection.onreconnecting(() => { if (!stopped) setAllLive(false) })
  connection.onreconnected(connected)
  connection.onclose(() => {
    if (stopped) return
    setAllLive(false)
    retry = window.setTimeout(() => void start(), RETRY_MS)
  })
  void start()

  return () => {
    stopped = true
    setAllLive(false)
    window.clearTimeout(retry)
    void connection.stop()
  }
}

/** Reports `roomId` as being read while it is on screen in a visible tab. */
export function useViewedRoom(roomId: string | null) {
  useEffect(() => {
    if (!roomId) return
    viewedRoom = roomId
    const sync = () => callRoom(document.hidden ? 'LeaveRoom' : 'JoinRoom', roomId)
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => {
      document.removeEventListener('visibilitychange', sync)
      if (viewedRoom === roomId) viewedRoom = null
      callRoom('LeaveRoom', roomId)
    }
  }, [roomId])
}

/** Resolves to whether live updates are arriving. While they aren't, the caller polls. */
export function useChatHub(handlers: ChatHubHandlers): boolean {
  const live = useSyncExternalStore(watchLive, () => isLive)
  const latest = useRef(handlers)
  useEffect(() => { latest.current = handlers })

  useEffect(() => {
    if (!CHAT_AVAILABLE) return
    const subscriber: Subscriber = { handlers: () => latest.current }
    subscribers.add(subscriber)
    disconnect ??= connect()

    return () => {
      subscribers.delete(subscriber)
      if (subscribers.size) return
      disconnect?.()
      disconnect = null
    }
  }, [])

  return live
}
