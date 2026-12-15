/**
 * Project broadcasts (ProjectNotificationsController): a custom notification to everyone in a project,
 * to chosen roles or to chosen people. Needs `project.notifications.send`.
 */
import { USE_MOCK } from './client'
import { collaborationApi } from './collaboration'
import { userApi } from './users'
import { workspaceRequest } from './workspaceToken'
import type { ID } from './types'

/** Matches `ProjectBroadcastService.MaxMessageLength`. */
export const BROADCAST_MAX_LENGTH = 400
export const BROADCAST_PERMISSION = 'project.notifications.send'

export type BroadcastTarget = 'all' | 'roles' | 'users'

export interface BroadcastTargets {
  canSend: boolean
  roles: { id: ID; name: string; memberCount: number }[]
  users: { id: ID; name: string }[]
}

export interface SendBroadcastDto {
  target: BroadcastTarget
  message: string
  roleIds?: ID[]
  userIds?: ID[]
}

export interface BroadcastService {
  targets: (workspaceId: ID, projectId: ID) => Promise<BroadcastTargets>
  send: (workspaceId: ID, projectId: ID, dto: SendBroadcastDto) => Promise<{ recipientCount: number }>
}

const apiBroadcast: BroadcastService = {
  targets: (workspaceId, projectId) => workspaceRequest(workspaceId, { method: 'GET', path: `/projects/${projectId}/notifications/targets` }),
  send: (workspaceId, projectId, dto) => workspaceRequest(workspaceId, { method: 'POST', path: `/projects/${projectId}/notifications`, body: dto }),
}

/** The demo stores nothing; it resolves recipients from the project's members the way the backend does. */
const mockBroadcast: BroadcastService = {
  async targets(_workspaceId, projectId) {
    const [members, me] = await Promise.all([collaborationApi.members(projectId), userApi.me()])
    const others = members.filter((m) => m.userId !== me.userId)
    const roles = new Map<ID, { id: ID; name: string; memberCount: number }>()
    for (const role of others.flatMap((m) => m.roles)) {
      const known = roles.get(role.id)
      roles.set(role.id, { ...role, memberCount: (known?.memberCount ?? 0) + 1 })
    }
    return { canSend: true, roles: [...roles.values()], users: others.map((m) => ({ id: m.userId, name: m.name })) }
  },
  async send(workspaceId, projectId, dto) {
    const [{ users }, members] = await Promise.all([mockBroadcast.targets(workspaceId, projectId), collaborationApi.members(projectId)])
    const chosen = users.filter((u) => {
      if (dto.target === 'all') return true
      if (dto.target === 'users') return dto.userIds?.includes(u.id) ?? false
      return members.find((m) => m.userId === u.id)?.roles.some((r) => dto.roleIds?.includes(r.id)) ?? false
    })
    if (!dto.message.trim() || !chosen.length) throw new Error('The notification has no message or no recipient.')
    return { recipientCount: chosen.length }
  },
}

export const broadcastApi: BroadcastService = USE_MOCK ? mockBroadcast : apiBroadcast
