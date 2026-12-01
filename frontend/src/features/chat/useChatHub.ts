/** The SignalR connection to `/hubs/chat`. The hub only pushes; sending and deleting go through REST. */
import { useEffect, useRef, useState } from 'react'
import { HubConnectionBuilder, HubConnectionState, LogLevel } from '@microsoft/signalr'
import { API_BASE, sessionStore } from '../../api/client'
import { userApi } from '../../api/users'
import { CHAT_AVAILABLE, toChatMessage } from '../../api/services'
import type { ChatMessage, ChatMessageDto, MessageDeletedEvent, RoomCreatedEvent } from '../../api/types'

const HUB_URL = `${API_BASE.replace(/\/api\/?$/, '')}/hubs/chat`
const RETRY_MS = 15_000

export interface ChatHubHandlers {
  onMessage: (message: ChatMessage) => void
  onDeleted: (event: MessageDeletedEvent) => void
  onRoom: (event: RoomCreatedEvent) => void
  /** Events may have been missed: reload what is on screen. */
  onResync: () => void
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

/** Resolves to whether live updates are arriving. While they aren't, the caller polls. */
export function useChatHub(handlers: ChatHubHandlers): boolean {
  const [live, setLive] = useState(false)
  const latest = useRef(handlers)
  useEffect(() => { latest.current = handlers })

  useEffect(() => {
    if (!CHAT_AVAILABLE) return
    const connection = new HubConnectionBuilder()
      .withUrl(HUB_URL, { accessTokenFactory: accessToken })
      .withAutomaticReconnect()
      .configureLogging(LogLevel.None)
      .build()
    let stopped = false
    let retry: number | undefined

    connection.on('ReceiveMessage', (dto: ChatMessageDto) => latest.current.onMessage(toChatMessage(dto)))
    connection.on('MessageDeleted', (event: MessageDeletedEvent) => latest.current.onDeleted(event))
    connection.on('RoomCreated', (event: RoomCreatedEvent) => latest.current.onRoom(event))

    const connected = () => {
      setLive(true)
      latest.current.onResync()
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
    connection.onreconnecting(() => setLive(false))
    connection.onreconnected(connected)
    connection.onclose(() => {
      if (stopped) return
      setLive(false)
      retry = window.setTimeout(() => void start(), RETRY_MS)
    })
    void start()

    return () => {
      stopped = true
      window.clearTimeout(retry)
      void connection.stop()
    }
  }, [])

  return live
}
