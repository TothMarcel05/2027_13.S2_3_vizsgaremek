/** ÁSZF acceptance, the notification flows and the file move, against the in-browser mock. */
import { describe, expect, it } from 'vitest'
import { authApi } from './auth'
import { broadcastApi } from './broadcast'
import { notificationTarget } from './planner'
import { storageService } from './storage'
import { TERMS_SECTIONS, TERMS_VERSION } from '../features/legal/terms'

const account = (over: { acceptTerms?: boolean; termsVersion?: string } = {}) => ({
  username: 'newcomer', email: `new${Math.random().toString(36).slice(2)}@example.test`, password: 'secret-pass',
  acceptTerms: true, termsVersion: TERMS_VERSION, ...over,
})

describe('ÁSZF acceptance', () => {
  it('rejects registration without it, or for an outdated version', async () => {
    await expect(authApi.register(account({ acceptTerms: false }))).rejects.toThrow()
    await expect(authApi.register(account({ termsVersion: '0.9' }))).rejects.toThrow()
  })

  it('registers once accepted', async () => {
    await expect(authApi.register(account())).resolves.toBeDefined()
  })

  it('has a numbered text with unique headings', () => {
    const titles = TERMS_SECTIONS.map((s) => s.title)
    expect(new Set(titles).size).toBe(titles.length)
    titles.forEach((title, i) => expect(title.startsWith(`${i + 1}. `)).toBe(true))
  })
})

describe('notification types', () => {
  it.each([
    ['broadcast', 'broadcast', '/projects/x'],
    ['chat_message', 'chat', '/chat?room=x'],
    ['deadline', 'deadline', '/calendar'],
    ['file_shared', 'file', '/files'],
    ['role_assigned', 'role', '/'],
    ['task_assigned', 'task', '/projects'],
    ['something-new', 'system', '/'],
  ])('shows %s as %s and opens %s', (serverType, type, link) => {
    expect(notificationTarget(serverType, 'x')).toEqual({ type, link })
  })
})

describe('project broadcast', () => {
  it('counts the recipients of everyone, a role and chosen people', async () => {
    const { users, roles } = await broadcastApi.targets('w1', 'p1')
    expect(users.length).toBeGreaterThan(1)
    const all = await broadcastApi.send('w1', 'p1', { target: 'all', message: 'Hello' })
    expect(all.recipientCount).toBe(users.length)
    const one = await broadcastApi.send('w1', 'p1', { target: 'users', message: 'Hello', userIds: [users[0]!.id] })
    expect(one.recipientCount).toBe(1)
    if (roles[0]) {
      const byRole = await broadcastApi.send('w1', 'p1', { target: 'roles', message: 'Hello', roleIds: [roles[0].id] })
      expect(byRole.recipientCount).toBe(roles[0].memberCount)
    }
  })

  it('refuses an empty message', async () => {
    await expect(broadcastApi.send('w1', 'p1', { target: 'all', message: '  ' })).rejects.toThrow()
  })
})

describe('moving files', () => {
  it('puts an item into another folder', async () => {
    await storageService.createFolder('w1', 'Move target', null, [])
    await storageService.createFolder('w1', 'Move me', null, [])
    const before = await storageService.list('w1')
    const target = before.find((f) => f.name === 'Move target')!
    const item = before.find((f) => f.name === 'Move me')!

    await storageService.move('w1', item.id, target.id)

    expect((await storageService.list('w1')).find((f) => f.id === item.id)?.parentId).toBe(target.id)
  })
})
