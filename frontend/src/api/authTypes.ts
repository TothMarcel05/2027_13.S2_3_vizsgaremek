/**
 * Mirrors backend/Okligon-backend/DTOs/Auth/AuthDtos.cs and DTOs/Users/UserDtos.cs
 * as serialised by ASP.NET Core (camelCase).
 */

/** AppUser.TwoFactorType: 0 = none, 1 = authenticator app, 2 = email. */
export const TWO_FACTOR = { none: 0, authenticator: 1, email: 2 } as const
export type TwoFactorType = (typeof TWO_FACTOR)[keyof typeof TWO_FACTOR]

/** AppUser.GlobalRole: 1 = user, 2 = system admin. */
export const GLOBAL_ROLE = { user: 1, systemAdmin: 2 } as const

export interface UserDto {
  id: string
  username: string
  email: string
  createdAt: string
}

export interface RegisterDto {
  username: string
  password: string
  email: string
  /** Registration is rejected unless the ÁSZF is accepted. */
  acceptTerms: boolean
  /** The version of the ÁSZF that was shown; must be the current one. */
  termsVersion: string
}

export interface LoginDto {
  email: string
  password: string
  /** This browser's stable id: signing in again replaces only this device's session. */
  deviceId?: string
}

export interface AuthResponseDto {
  accessToken: string
  /** Also set as an HttpOnly cookie by the backend; the frontend never stores or sends it. */
  refreshToken?: string
  user: UserDto
}

export interface LoginResultDto {
  requiresTwoFactor: boolean
  twoFactorType: number | null
  twoFactorToken: string | null
  auth: AuthResponseDto | null
}

export interface TwoFactorLoginDto {
  twoFactorToken: string
  /** A 6-digit code or a recovery code; the same endpoint accepts both. */
  code: string
  deviceId?: string
}

export interface TwoFactorSetupDto {
  secret: string
  otpAuthUri: string
}

export interface RecoveryCodesDto {
  recoveryCodes: string[]
}

export interface DisabledTwoFactorResultDto {
  at: string
  active: boolean
}

export interface MessageDto {
  message: string
}

export interface UserResponseDto {
  userId: string
  name: string
  email: string
  avatarUrl: string | null
  createdAt: string
  updatedAt: string | null
  globalRole: number
  is2faEnabled: boolean
  twoFactorType: number
  bio: string | null
}

export interface UserModifyRequestDto {
  name: string
  avatarURL: string | null
  /** Omitted or null leaves the stored bio as it is; an empty string clears it. */
  bio?: string | null
}

export interface UserModifyResponseDto {
  userId: string
  name: string
  email: string
  avatarUrl: string | null
  updatedAt: string
  bio: string | null
}

/** `GET /api/users/{id}` */
export interface UserPublicDto {
  userId: string
  name: string
  /** Only shown to people who share a workspace with this user (and to system admins). */
  email: string | null
  avatarUrl: string | null
  bio: string | null
}

export interface ChangePasswordRequestDto {
  currentPassword: string
  newPassword: string
}

/** GET /api/users/me/sessions: one signed-in device. */
export interface MySessionDto {
  sessionId: string
  deviceInfo: string | null
  ipAddress: string | null
  createdAt: string | null
  lastActiveAt: string | null
  expiresAt: string
  isCurrent: boolean
}

/** DELETE /api/users/me: the password, plus a second-factor code when 2FA is on. */
export interface DeleteAccountRequestDto {
  password: string
  code?: string
}
