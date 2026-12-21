/**
 * Auth and the user's own profile use the same `request` calls in demo and real mode, so the mock must
 * answer every endpoint they call, in the backend's DTO shapes. A new endpoint without a mock route fails here.
 */
import { describe, expect, it } from 'vitest'
import authSource from './auth.ts?raw'
import usersSource from './users.ts?raw'
import { hasMockRoute } from './mock/server'
import { authApi } from './auth'
import { userApi } from './users'
import { createSessionStore } from './session'
import type { AuthResponseDto, LoginResultDto, UserResponseDto } from './authTypes'

/** `{ method: 'GET', path: '/users/${id}' }` → ['GET', '/users/x'] */
function endpointsOf(source: string): [string, string][] {
  const found = [...source.matchAll(/method: '(\w+)', path: [`'"]([^`'"]+)[`'"]/g)]
  return found.map((m) => [m[1] ?? '', (m[2] ?? '').replace(/\$\{[^}]+\}/g, 'x')])
}

const memoryStorage = () => {
  const map = new Map<string, string>()
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v) }, removeItem: (k: string) => { map.delete(k) } }
}

const USER_RESPONSE_KEYS: (keyof UserResponseDto)[] =
  ['userId', 'name', 'email', 'avatarUrl', 'createdAt', 'updatedAt', 'globalRole', 'is2faEnabled', 'twoFactorType', 'bio']

describe('mock API parity', () => {
  const endpoints = [...endpointsOf(authSource), ...endpointsOf(usersSource)]

  it('finds the endpoints in the service sources', () => {
    expect(endpoints.length).toBeGreaterThanOrEqual(15)
  })

  it.each(endpoints)('the mock answers %s %s', (method, path) => {
    expect(hasMockRoute(method, path)).toBe(true)
  })

  it('answers sign-in in the LoginResultDto shape, and its tokens form a valid session', async () => {
    const login: LoginResultDto = await authApi.login({ email: 'demo@example.test', password: 'demo-pass' })
    expect(Object.keys(login).sort()).toEqual(['auth', 'requiresTwoFactor', 'twoFactorToken', 'twoFactorType'])
    const auth: AuthResponseDto | null = login.requiresTwoFactor
      ? await authApi.verifyTwoFactor({ twoFactorToken: login.twoFactorToken ?? '', code: '123456' })
      : login.auth
    const store = createSessionStore(memoryStorage())
    store.set(auth!)
    expect(store.get()?.user.id).toBeTruthy()
  })

  it('answers the profile in the UserResponseDto shape', async () => {
    const me = await userApi.me()
    expect(Object.keys(me).sort()).toEqual([...USER_RESPONSE_KEYS].sort())
  })
})
