/**
 * The signed-in session: the short-lived access token and the user. localStorage is the single
 * source of truth, so every tab sees the same session.
 *
 * The refresh token is never stored here. The backend keeps it in an HttpOnly cookie
 * (`/api/auth`), which scripts cannot read; the browser attaches it to refresh and logout calls.
 */
import type { AuthResponseDto, UserDto } from './authTypes'

export interface Session {
  accessToken: string
  user: UserDto
}

/** Why the last session ended, so the sign-in screen can explain it. */
export type SessionEnd = 'signed-out' | 'expired'

export interface SessionStore {
  get: () => Session | null
  set: (auth: AuthResponseDto) => void
  clear: (reason: SessionEnd) => void
  endReason: () => SessionEnd | null
  subscribe: (listener: () => void) => () => void
}

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export const SESSION_KEY = 'ws.session'

function isSession(value: unknown): value is Session {
  if (typeof value !== 'object' || value === null) return false
  const s = value as Partial<Record<keyof Session, unknown>>
  return typeof s.accessToken === 'string'
    && typeof s.user === 'object' && s.user !== null && typeof (s.user as Partial<UserDto>).id === 'string'
}

export function createSessionStore(storage: KeyValueStorage): SessionStore & { notify: () => void } {
  const listeners = new Set<() => void>()
  let raw: string | null = null
  let cached: Session | null = null
  let reason: SessionEnd | null = null
  const notify = () => listeners.forEach((listener) => listener())

  // Sessions saved by older versions still hold a refresh token: drop it. That session can no
  // longer refresh (the cookie was never set), so its owner signs in again once.
  const legacy = storage.getItem(SESSION_KEY)
  if (legacy) {
    try {
      const parsed: unknown = JSON.parse(legacy)
      if (isSession(parsed) && 'refreshToken' in parsed) {
        storage.setItem(SESSION_KEY, JSON.stringify({ accessToken: parsed.accessToken, user: parsed.user }))
      }
    } catch { /* corrupt entry: get() treats it as signed out */ }
  }

  return {
    // Returns a stable reference while storage is unchanged (required by useSyncExternalStore).
    get() {
      const next = storage.getItem(SESSION_KEY)
      if (next !== raw) {
        raw = next
        cached = null
        if (next) {
          try {
            const parsed: unknown = JSON.parse(next)
            if (isSession(parsed)) cached = parsed
          } catch { /* corrupt entry: treat as signed out */ }
        }
      }
      return cached
    },
    set({ accessToken, user }) {
      reason = null
      storage.setItem(SESSION_KEY, JSON.stringify({ accessToken, user }))
      notify()
    },
    clear(why) {
      reason = why
      storage.removeItem(SESSION_KEY)
      notify()
    },
    endReason: () => reason,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    notify,
  }
}
