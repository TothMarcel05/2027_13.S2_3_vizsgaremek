/** One profile card for the whole app: any avatar or name can open it, and any member can be messaged in one click. */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { MessageSquare } from 'lucide-react'
import type { ID } from '../api/types'
import { useMe } from '../lib/data'
import { cn } from '../lib/utils'
import { UserProfileModal } from './UserProfileModal'
import { tr, useLanguage } from '../i18n'

/** What the caller already knows, for someone who is no longer in the member list. */
export interface ProfileHint { name?: string | null; avatarUrl?: string | null; bio?: string | null; fromAdmin?: boolean }
export interface ProfileTarget { userId: ID; hint?: ProfileHint }

interface Ctx {
  openProfile: (userId: ID, hint?: ProfileHint) => void
  closeProfile: () => void
}

const UserProfileContext = createContext<Ctx | null>(null)

export function UserProfileProvider({ children }: { children: ReactNode }) {
  useLanguage()
  const [target, setTarget] = useState<ProfileTarget | null>(null)
  const openProfile = useCallback((userId: ID, hint?: ProfileHint) => setTarget({ userId, hint }), [])
  const closeProfile = useCallback(() => setTarget(null), [])
  const value = useMemo(() => ({ openProfile, closeProfile }), [openProfile, closeProfile])
  return (
    <UserProfileContext.Provider value={value}>
      {children}
      <UserProfileModal target={target} onClose={closeProfile} />
    </UserProfileContext.Provider>
  )
}

export function useUserProfile(): Ctx {
  useLanguage()
  const ctx = useContext(UserProfileContext)
  if (!ctx) throw new Error('useUserProfile needs a UserProfileProvider')
  return ctx
}

/**
 * `openDirectMessageWithUser`: opens Chat with the one-to-one room for this person. Chat finds the existing
 * room or creates it (`POST /chat/rooms/direct`), then focuses it.
 */
export function useOpenDirectMessage() {
  useLanguage()
  const navigate = useNavigate()
  return useCallback((userId: ID) => navigate(`/chat?dm=${encodeURIComponent(userId)}`), [navigate])
}

/** Wraps a name or avatar so a click opens that person's profile. Renders plain children without a user id. */
export function UserLink({ userId, hint, className, children, label }: {
  userId: ID | null | undefined; hint?: ProfileHint; className?: string; children: ReactNode; label?: string
}) {
  useLanguage()
  const { openProfile } = useUserProfile()
  if (!userId) return <>{children}</>
  return (
    <button type="button" aria-label={label}
      className={cn('user-link min-w-0 max-w-full cursor-pointer rounded-md text-start transition hover:underline hover:ring-2 hover:ring-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent', className)}
      onClick={(e) => { e.stopPropagation(); openProfile(userId, hint) }}>
      {children}
    </button>
  )
}

/** The compact chat icon beside a person. Hidden for yourself. */
export function DirectMessageButton({ userId, name, className }: { userId: ID | null | undefined; name?: string; className?: string }) {
  useLanguage()
  const me = useMe()
  const open = useOpenDirectMessage()
  if (!userId || userId === me?.id) return null
  return (
    <button type="button" className={cn('icon-btn !size-8 shrink-0', className)} title={tr('Send direct message')}
      aria-label={name ? tr('Send direct message to {{name}}', { name }) : tr('Send direct message')}
      onClick={(e) => { e.stopPropagation(); open(userId) }}>
      <MessageSquare size={15} />
    </button>
  )
}
