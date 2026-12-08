/** UserController (api/users): the signed-in user's own profile, devices and account. */
import { request } from './client'
import type * as D from './authTypes'

export const userApi = {
  me: () => request<D.UserResponseDto>({ method: 'GET', path: '/users/me' }),
  publicProfile: (id: string) => request<D.UserPublicDto>({ method: 'GET', path: `/users/${id}` }),
  updateMe: (dto: D.UserModifyRequestDto) =>
    request<D.UserModifyResponseDto>({ method: 'PUT', path: '/users/me', body: dto }),
  changePassword: (dto: D.ChangePasswordRequestDto) =>
    request<void>({ method: 'POST', path: '/users/me/change-password', body: dto }),

  /** PNG, JPEG, WebP or GIF up to 2 MB, stored outside the workspace quota. Returns the new picture address. */
  uploadAvatar: (file: File) => {
    const body = new FormData()
    body.append('file', file)
    return request<{ avatarUrl: string }>({ method: 'POST', path: '/users/me/avatar', body })
  },
  /** Removes an uploaded picture; a linked https picture is left alone. */
  deleteAvatar: () => request<void>({ method: 'DELETE', path: '/users/me/avatar' }),

  /** Signed-in devices; `isCurrent` marks this one. */
  sessions: () => request<D.MySessionDto[]>({ method: 'GET', path: '/users/me/sessions' }),
  revokeSession: (sessionId: string) => request<void>({ method: 'DELETE', path: `/users/me/sessions/${sessionId}` }),
  /** Signs out every other device and keeps this one. */
  revokeOtherSessions: () => request<{ revoked: number }>({ method: 'DELETE', path: '/users/me/sessions' }),

  /** Emails a confirmation code (email 2FA only), e.g. before deleting the account. */
  sendSecondFactorCode: () => request<void>({ method: 'POST', path: '/users/me/2fa-code' }),
  /** Soft-deletes the account. Blocked (409) while the user still owns a workspace. */
  deleteMe: (dto: D.DeleteAccountRequestDto) =>
    request<{ userId: string; deletedAt: string }>({ method: 'DELETE', path: '/users/me', body: dto }),
}

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024
export const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
/** True for a picture uploaded to Okligon (or, in demo mode, held by this tab), as opposed to a linked one. */
export const isUploadedAvatar = (url: string | null | undefined) => !!url && (url.startsWith('/api/users/') || url.startsWith('blob:'))

export const profileQueryKey = ['me'] as const
export const publicProfileKey = (id: string) => ['public-profile', id] as const
export const sessionsQueryKey = ['me', 'sessions'] as const
