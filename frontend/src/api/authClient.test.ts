import { describe, expect, it } from 'vitest'
import { AxiosError, AxiosHeaders, type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import { createAuthClient, type Lock } from './authClient'
import { createSessionStore, SESSION_KEY } from './session'
import type { AuthResponseDto } from './authTypes'
import { ApiError } from './errors'

const user = { id: 'u1', username: 'tester', email: 't@example.test', createdAt: '2026-01-01T00:00:00Z' }
const tokens = (n: number): AuthResponseDto => ({ accessToken: `access-${n}`, refreshToken: `refresh-${n}`, user })

function memoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v) },
    removeItem: (k: string) => { map.delete(k) },
  }
}

const respond = (config: InternalAxiosRequestConfig, status: number, data: unknown): Promise<AxiosResponse> => {
  const response: AxiosResponse = { data, status, statusText: String(status), headers: {}, config }
  if (status < 400) return Promise.resolve(response)
  return Promise.reject(new AxiosError(`status ${status}`, AxiosError.ERR_BAD_RESPONSE, config, null, response))
}

type Route = (config: InternalAxiosRequestConfig, auth: string | undefined) => Promise<AxiosResponse>

/** Builds a client whose "server" is `route`, and records every call it receives. */
function setup(route: Route) {
  const storage = memoryStorage()
  const store = createSessionStore(storage)
  store.set(tokens(1))
  const calls: { url: string; auth: string | undefined }[] = []
  const adapter: AxiosAdapter = (config) => {
    const auth = AxiosHeaders.from(config.headers).get('Authorization')?.toString()
    calls.push({ url: config.url ?? '', auth })
    return route(config, auth)
  }
  const lock: Lock = (task) => task()
  const { client, logout } = createAuthClient({ baseURL: 'http://api.test', store, lock, adapter })
  return { store, storage, client, logout, calls }
}

/** A server whose only valid access token is `access-2`, minted by refreshing `refresh-1`. */
const rotatingServer = (refreshStatus = 200): Route => (config, auth) => {
  if (config.url === '/auth/refresh') return refreshStatus === 200 ? respond(config, 200, tokens(2)) : respond(config, refreshStatus, {})
  return auth === 'Bearer access-2' ? respond(config, 200, { ok: true }) : respond(config, 401, {})
}

describe('authClient refresh', () => {
  it('refreshes once on 401 and retries with the new token', async () => {
    const { client, store, calls } = setup(rotatingServer())
    const res = await client.get('/projects')
    expect(res.data).toEqual({ ok: true })
    expect(store.get()?.accessToken).toBe('access-2')
    expect(calls.map((c) => c.url)).toEqual(['/projects', '/auth/refresh', '/projects'])
    expect(calls[2]?.auth).toBe('Bearer access-2')
  })

  it('shares a single refresh between concurrent 401s', async () => {
    const { client, calls } = setup(rotatingServer())
    await Promise.all([client.get('/a'), client.get('/b'), client.get('/c')])
    expect(calls.filter((c) => c.url === '/auth/refresh')).toHaveLength(1)
  })

  it('ends the session when the refresh token is rejected', async () => {
    const { client, store } = setup(rotatingServer(401))
    const error = await client.get('/projects').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).status).toBe(401)
    expect(store.get()).toBeNull()
    expect(store.endReason()).toBe('expired')
  })

  it('keeps the session when refreshing fails for a server error', async () => {
    const { client, store } = setup(rotatingServer(503))
    const error = await client.get('/projects').catch((e: unknown) => e)
    expect((error as ApiError).status).toBe(503)
    expect(store.get()?.accessToken).toBe('access-1')
  })

  it('never stores or sends the refresh token, and sends credentials', async () => {
    const withCreds: (boolean | undefined)[] = []
    const bodies: unknown[] = []
    const { client, storage } = setup((config, auth) => {
      withCreds.push(config.withCredentials)
      if (config.url === '/auth/refresh') { bodies.push(config.data); return respond(config, 200, tokens(2)) }
      return auth === 'Bearer access-2' ? respond(config, 200, {}) : respond(config, 401, {})
    })
    await client.get('/projects')
    expect(withCreds.every((c) => c === true)).toBe(true)
    expect(bodies).toEqual(['{}'])
    expect(storage.getItem(SESSION_KEY)).not.toContain('refresh')
  })

  it('drops a refresh token left in storage by an older version', () => {
    const storage = memoryStorage()
    storage.setItem(SESSION_KEY, JSON.stringify({ accessToken: 'a', refreshToken: 'r', user }))
    const store = createSessionStore(storage)
    expect(store.get()?.accessToken).toBe('a')
    expect(storage.getItem(SESSION_KEY)).not.toContain('refreshToken')
  })

  it('passes a second 401 to the caller and keeps the session (wrong password)', async () => {
    const { client, store, calls } = setup((config) =>
      config.url === '/auth/refresh' ? respond(config, 200, tokens(2))
        : respond(config, 401, { error: { message: 'Wrong password.', code: 'NINCS_HITELESITVE' } }))
    const error = await client.post('/users/me/change-password', {}).catch((e: unknown) => e)
    expect((error as ApiError).message).toBe('Wrong password.')
    expect(store.get()?.accessToken).toBe('access-2')
    // One retry only: no refresh loop.
    expect(calls).toHaveLength(3)
  })

  it('sends no token on anonymous requests and never refreshes them', async () => {
    const { client, calls } = setup((config) => respond(config, 401, {}))
    await client.post('/auth/login', {}, { anonymous: true }).catch(() => undefined)
    expect(calls).toEqual([{ url: '/auth/login', auth: undefined }])
  })

  it('signs out locally even when the server is unreachable', async () => {
    const { logout, store } = setup((config) => respond(config, 503, {}))
    await logout().catch(() => undefined)
    expect(store.get()).toBeNull()
    expect(store.endReason()).toBe('signed-out')
  })
})
