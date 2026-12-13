/** Demo-mode stand-in for AuthController and UserController, using the same paths and payloads. */
import { ApiError } from '../errors'
import type * as D from '../authTypes'
import { GLOBAL_ROLE, TWO_FACTOR } from '../authTypes'
import type { User } from '../types'
import { TERMS_VERSION } from '../../features/legal/terms'

export interface MockContext {
  params: string[]
  query: URLSearchParams
  body: unknown
}
type On = (method: string, pattern: string, handler: (ctx: MockContext) => unknown) => void

const field = (body: unknown, key: string): string => {
  const value = typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[key] : undefined
  return typeof value === 'string' ? value : ''
}

const fail = (message: string, status = 400): never => { throw new ApiError(status, message) }

const recoveryCodes = (): D.RecoveryCodesDto => {
  const part = () => Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, 'A')
  return { recoveryCodes: Array.from({ length: 10 }, () => `${part()}-${part()}`) }
}

function checkCode(code: string, status: number) {
  if (/^\d{6}$/.test(code) && code !== '000000') return
  fail('That code is incorrect or has expired.', status)
}

const requirePassword = (password: string) => { if (password.length < 5) fail('Wrong password.', 401) }
const requirePasswordOrFail = (password: string) => { if (password.length < 5) fail('Hibás jelszó vagy megerősítő kód.', 400) }

export function registerAuthRoutes(on: On, me: () => User, emailTaken: (email: string) => boolean, ownedWorkspaces: () => string[] = () => []) {
  let avatarUrl: string | null = null
  const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
  let sessions: D.MySessionDto[] = [
    { sessionId: 'sess-here', deviceInfo: navigator.userAgent, ipAddress: '127.0.0.1', createdAt: minutesAgo(90), lastActiveAt: minutesAgo(1), expiresAt: minutesAgo(-7 * 24 * 60), isCurrent: true },
    { sessionId: 'sess-phone', deviceInfo: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Safari/604.1', ipAddress: '10.0.0.24', createdAt: minutesAgo(3 * 24 * 60), lastActiveAt: minutesAgo(5 * 60), expiresAt: minutesAgo(-4 * 24 * 60), isCurrent: false },
    { sessionId: 'sess-office', deviceInfo: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/128.0', ipAddress: '192.168.1.40', createdAt: minutesAgo(6 * 24 * 60), lastActiveAt: minutesAgo(26 * 60), expiresAt: minutesAgo(-24 * 60), isCurrent: false },
  ]

  const userDto = (): D.UserDto => ({ id: me().id, username: me().name, email: me().email, createdAt: me().createdAt })
  const authResponse = (): D.AuthResponseDto => ({ accessToken: 'mock-access', refreshToken: 'mock-refresh', user: userDto() })
  const twoFactorType = () =>
    me().twoFactor === 'totp' ? TWO_FACTOR.authenticator : me().twoFactor === 'email' ? TWO_FACTOR.email : TWO_FACTOR.none
  const profile = (): D.UserResponseDto => ({
    userId: me().id, name: me().name, email: me().email, avatarUrl, bio: me().bio || null, createdAt: me().createdAt, updatedAt: null,
    globalRole: me().systemRole === 'super_admin' ? GLOBAL_ROLE.systemAdmin : GLOBAL_ROLE.user,
    is2faEnabled: me().twoFactor !== null, twoFactorType: twoFactorType(),
  })

  on('POST', '/auth/register', ({ body }): D.UserDto => {
    const { acceptTerms, termsVersion } = body as Partial<D.RegisterDto>
    if (acceptTerms !== true) fail('You must accept the Terms of Service to register.')
    if (termsVersion !== TERMS_VERSION) fail('The Terms of Service have changed. Reload the page and try again.')
    if (emailTaken(field(body, 'email'))) fail('An account with this email already exists.', 409)
    Object.assign(me(), { name: field(body, 'username'), email: field(body, 'email'), twoFactor: null })
    return userDto()
  })
  on('POST', '/auth/login', ({ body }): D.LoginResultDto => {
    if (field(body, 'password').length < 5) fail('Email or password is incorrect.', 401)
    return me().twoFactor
      ? { requiresTwoFactor: true, twoFactorType: twoFactorType(), twoFactorToken: 'mock-2fa', auth: null }
      : { requiresTwoFactor: false, twoFactorType: null, twoFactorToken: null, auth: authResponse() }
  })
  on('POST', '/auth/2fa/verify', ({ body }) => {
    const code = field(body, 'code')
    if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(code)) checkCode(code, 401)
    return authResponse()
  })
  on('POST', '/auth/2fa/resend-email', () => ({ message: 'A new code is on its way.' }))
  on('POST', '/auth/password-reset', () => ({ message: 'If the account exists, a reset link is on its way.' }))
  on('PUT', '/auth/password-reset', ({ query }) => {
    if (query.get('token') === 'expired') fail('The reset link is invalid or has expired.')
    return { message: 'Password changed.' }
  })
  on('POST', '/auth/2fa/setup', ({ body }): D.TwoFactorSetupDto => {
    requirePassword(field(body, 'password'))
    const secret = 'JBSWY3DPEHPK3PXP'
    return { secret, otpAuthUri: `otpauth://totp/Okligon:${encodeURIComponent(me().email)}?secret=${secret}&issuer=Okligon` }
  })
  on('POST', '/auth/2fa/enable', ({ body }) => {
    checkCode(field(body, 'code'), 400)
    me().twoFactor = 'totp'
    return recoveryCodes()
  })
  on('POST', '/auth/me/2fa/enable-email', ({ body }) => {
    requirePassword(field(body, 'password'))
    me().twoFactor = 'email'
    return recoveryCodes()
  })
  on('DELETE', '/auth/2fa/disable', ({ body }): D.DisabledTwoFactorResultDto => {
    requirePassword(typeof body === 'string' ? body : '')
    me().twoFactor = null
    return { at: new Date().toISOString(), active: false }
  })
  on('POST', '/auth/me/2fa/recovery-codes', ({ body }) => {
    requirePassword(field(body, 'password'))
    return recoveryCodes()
  })

  on('GET', '/users/me', profile)
  on('PUT', '/users/me', ({ body }): D.UserModifyResponseDto => {
    me().name = field(body, 'name')
    avatarUrl = field(body, 'avatarURL') || null
    const bio = (body as D.UserModifyRequestDto).bio
    if (typeof bio === 'string') me().bio = bio.trim()
    const { userId, name, email } = profile()
    return { userId, name, email, avatarUrl, bio: me().bio || null, updatedAt: new Date().toISOString() }
  })
  // Uploaded pictures live in this tab only: a blob URL stands in for /api/users/{id}/avatar.
  on('POST', '/users/me/avatar', ({ body }) => {
    const file = body instanceof FormData ? body.get('file') : null
    if (!(file instanceof Blob) || !file.size) fail('A kép nem lehet üres.')
    const image = file as Blob
    if (image.size > 2 * 1024 * 1024) fail('A profilkép legfeljebb 2 MB lehet.')
    if (!/^image\/(png|jpeg|webp|gif)$/.test(image.type)) fail('Csak PNG, JPEG, WebP vagy GIF kép tölthető fel.')
    if (avatarUrl?.startsWith('blob:')) URL.revokeObjectURL(avatarUrl)
    avatarUrl = URL.createObjectURL(image)
    return { avatarUrl }
  })
  on('DELETE', '/users/me/avatar', () => {
    if (avatarUrl?.startsWith('blob:')) { URL.revokeObjectURL(avatarUrl); avatarUrl = null }
  })
  on('POST', '/users/me/change-password', ({ body }) => {
    if (field(body, 'currentPassword').length < 5) fail('The current password is wrong.')
    sessions = sessions.filter((s) => s.isCurrent) // every other device is signed out
  })

  on('GET', '/users/me/sessions', () => sessions)
  on('DELETE', '/users/me/sessions/:id', ({ params }) => {
    if (!sessions.some((s) => s.sessionId === params[0])) fail('A munkamenet nem található.', 404)
    sessions = sessions.filter((s) => s.sessionId !== params[0])
  })
  on('DELETE', '/users/me/sessions', () => {
    const revoked = sessions.filter((s) => !s.isCurrent).length
    sessions = sessions.filter((s) => s.isCurrent)
    return { revoked }
  })
  on('POST', '/users/me/2fa-code', () => {
    if (me().twoFactor !== 'email') fail('Megerősítő kód csak e-mailes kétfaktoros hitelesítésnél küldhető.')
  })
  on('DELETE', '/users/me', ({ body }) => {
    requirePasswordOrFail(field(body, 'password'))
    if (me().twoFactor) checkCode(field(body, 'code'), 400)
    const owned = ownedWorkspaces()
    if (owned.length) fail(`A fiók nem törölhető, amíg munkaterület tulajdonosa vagy (${owned.join(', ')}). Add át a tulajdonjogot vagy töröld a munkaterületet!`, 409)
    return { userId: me().id, deletedAt: new Date().toISOString() }
  })
}
