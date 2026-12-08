/**
 * A stable, random id for this browser. The backend keeps one session per device id, so signing in
 * again here replaces this browser's old session without touching other devices that share a browser type.
 */
const KEY = 'okligon.deviceId'

const random = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

export function getDeviceId(): string {
  try {
    const existing = localStorage.getItem(KEY)
    if (existing) return existing
    const id = random()
    localStorage.setItem(KEY, id)
    return id
  } catch {
    return random() // private mode: one id per visit
  }
}
