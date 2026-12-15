import { tr } from '../../i18n'
/**
 * Client-side checks that mirror the backend's rules, so most mistakes are caught before a request.
 * Each returns a message, or null when the value passes.
 */

const EMAIL = /^[^\s@]+@[^\s@]+$/

/** Throws the first failed check so a mutation can surface it like a server error. */
export function assertValid(...checks: (string | null)[]) {
  const message = checks.find((check) => check !== null)
  if (message) throw new Error(message)
}

export const length = (value: string, label: string, min: number, max: number) =>
  value.length < min || value.length > max ? tr('{{label}} must be {{min}}–{{max}} characters.', { label, min, max }) : null

export const required = (value: string, message: string) => (value.trim() ? null : message)

export const filled = (value: string) => required(value, tr('This field is required.'))

export const email = (value: string) => (EMAIL.test(value) ? null : tr('Enter a valid email address.'))

// RegisterDto
// Mirrors UsernameRules.Pattern on the backend: letters (any language), digits, '.', '_' and '-'.
const USERNAME = /^[\p{L}0-9](?:[\p{L}0-9._-]{3,28}[\p{L}0-9])$/u
const USERNAME_CHARS = /^[\p{L}0-9._-]*$/u

/** Flags a disallowed character (a space, `*`, `@` ...) as soon as it is typed, before any length rule. */
export const usernameChars = (value: string) =>
  USERNAME_CHARS.test(value) ? null : tr('Use only letters, numbers, dots, hyphens or underscores.')

export const username = (value: string) =>
  usernameChars(value) ??
  length(value, tr('Username'), 5, 30) ??
  (USERNAME.test(value) ? null : tr('The username must start and end with a letter or number.'))
export const registerPassword = (value: string) =>
  required(value, tr('Enter a password.')) ?? length(value, tr('Password'), 5, 30)
export const registerEmail = (value: string) => email(value) ?? length(value, tr('Email'), 5, 100)

// ChangePasswordRequestDto. ResetPwdDto has no length rule; the same one is applied to it here.
export const newPassword = (value: string) =>
  required(value, tr('Enter a new password.')) ?? length(value, tr('The new password'), 8, 100)

export const matches = (a: string, b: string) => (a === b ? null : tr('The passwords don’t match.'))

// UserModifyRequestDto
export const displayName = (value: string) => length(value, tr('Name'), 2, 100)
export function avatarUrl(value: string) {
  if (!value) return null
  // The user's own uploaded picture is served by the API under a relative path.
  if (/^\/api\/users\/[0-9a-f-]+\/avatar(\?.*)?$/i.test(value)) return null
  try {
    if (new URL(value).protocol === 'https:') return null
  } catch { /* not a URL */ }
  return tr('The picture address must be a full https URL.')
}

const RECOVERY = /^[A-Z0-9]{4}-?[A-Z0-9]{4}$/

/** Recovery codes look like ABCD-2345. Returns the canonical form, or null if it can't be one. */
export function normalizeRecoveryCode(value: string) {
  const compact = value.trim().toUpperCase()
  if (!RECOVERY.test(compact)) return null
  const plain = compact.replace('-', '')
  return `${plain.slice(0, 4)}-${plain.slice(4)}`
}
