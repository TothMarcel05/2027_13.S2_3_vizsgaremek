/** Demo-mode stand-in for Module 2, built on the in-browser mock's routes. Roles are fixed here. */
import { http } from './client'
import type { ID, Invitation, Member, Workspace, WorkspaceRole } from './types'
import { WORKSPACE_PERMISSIONS } from './mock/db'
import type { WorkspaceService } from './workspaces'

interface RoleDto { roleId: string; roleName: string; permissions: string[]; isDefault: boolean }
const asRole = (id: string) => id as WorkspaceRole
const sampleMembers = (id: ID) => http.get<Member[]>(`/workspaces/${id}/members`)

export const mockWorkspaceService: WorkspaceService = {
  list: () => http.get<Workspace[]>('/workspaces'),
  create: (name) => http.post<Workspace>('/workspaces', { name }),
  async update(id, { name }) { await http.patch(`/workspaces/${id}`, { name }) },
  remove: (id) => http.delete<void>(`/workspaces/${id}`),

  async access(id) {
    const [members, me] = await Promise.all([sampleMembers(id), http.get<{ userId: string }>('/users/me')])
    const role = members.find((m) => m.userId === me.userId)?.role
    const owner = role === 'owner'
    const manager = owner || role === 'admin'
    return { rename: manager, remove: owner, manageMembers: manager, viewRoles: true, manageRoles: manager, manageInvitations: manager }
  },

  async members(id) {
    const rows = await sampleMembers(id)
    return rows.map((m) => ({
      userId: m.userId, name: m.user.name, email: m.user.email, roleId: m.role, joinedAt: m.joinedAt, hue: m.user.hue, avatarUrl: m.user.avatarUrl ?? null, bio: m.user.bio || null,
    }))
  },

  async roles(id) {
    const rows = await http.get<RoleDto[]>(`/workspaces/${id}/roles`)
    return rows.map((r) => ({ id: r.roleId, name: r.roleName, assignable: r.roleId !== 'owner', custom: !r.isDefault }))
  },
  async rolePermissions(id) {
    const rows = await http.get<RoleDto[]>(`/workspaces/${id}/roles`)
    return { roles: rows.map((r) => ({ id: r.roleId, name: r.roleName, permissions: r.permissions, isDefault: r.isDefault })), permissions: WORKSPACE_PERMISSIONS }
  },
  async createRole(id, name) { await http.post(`/workspaces/${id}/roles`, { name, permissions: [] }) },
  async saveRolePermissions(id, roles) {
    for (const r of roles.filter((x) => !x.isDefault)) await http.put<void>(`/workspaces/${id}/roles/${r.id}/permissions`, { permissions: r.permissions })
  },
  deleteRole: (id, roleId) => http.delete<void>(`/workspaces/${id}/roles/${roleId}`),
  setRole: (id, userId, roleId) => http.patch<void>(`/workspaces/${id}/members/${userId}`, { role: asRole(roleId) }),
  removeMember: (id, userId) => http.delete<void>(`/workspaces/${id}/members/${userId}`),
  leave: (id) => http.post<void>(`/workspaces/${id}/leave`),
  transferOwnership: (id, userId) => http.post<void>(`/workspaces/${id}/transfer-ownership`, { userId }),

  async invitations(id) {
    const rows = await http.get<Invitation[]>(`/workspaces/${id}/invitations`)
    return rows.map((i) => ({
      id: i.id, email: i.email, roleId: i.role, invitedById: null, invitedByName: i.invitedBy, sentAt: i.sentAt,
    }))
  },

  async invite(id, email, roleId) { await http.post(`/workspaces/${id}/invitations`, { email, role: asRole(roleId) }) },
  cancelInvitation: (_id, invitationId) => http.delete<void>(`/invitations/${invitationId}`),
}
