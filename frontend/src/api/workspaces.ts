/**
 * Module 2: workspaces, members, roles and outgoing invitations. The screens see one shape;
 * `workspacesApi.ts` talks to the .NET backend and `workspacesMock.ts` to the demo mock.
 */
import { USE_MOCK } from './client'
import { apiWorkspaceService } from './workspacesApi'
import { mockWorkspaceService } from './workspacesMock'
import type { ID, Workspace } from './types'

/** What the signed-in user may do in one workspace. */
export interface WorkspaceAccess {
  rename: boolean
  remove: boolean
  manageMembers: boolean
  /** Reading the role list, which the server restricts too. */
  viewRoles: boolean
  /** Creating custom roles and editing their permissions. */
  manageRoles: boolean
  manageInvitations: boolean
}

export interface RoleOption {
  id: ID
  name: string
  /** False for Owner: ownership is not handed out as a role. */
  assignable: boolean
  /** True for a role created inside this workspace. */
  custom?: boolean
}

/** One column of the workspace permission matrix. */
export interface WorkspaceRoleRow {
  id: ID
  name: string
  permissions: string[]
  /** A global default role: shown, but only global administrators can edit it. */
  isDefault: boolean
}

export interface WorkspaceRoleMatrix {
  roles: WorkspaceRoleRow[]
  permissions: { key: string; label: string; group: string }[]
}

export interface MemberRow {
  userId: ID
  name: string
  /** The backend's member list has no email address. */
  email: string | null
  roleId: ID
  joinedAt: string | null
  hue: number
  avatarUrl?: string | null
  bio?: string | null
}

export interface SentInvitation {
  id: ID
  email: string
  roleId: ID | null
  invitedById: ID | null
  /** Set only where the source already knows the name. */
  invitedByName: string | null
  sentAt: string
}

export interface WorkspaceInput {
  name: string
  description: string
}

export interface WorkspaceService {
  list: () => Promise<Workspace[]>
  create: (name: string) => Promise<{ id: ID }>
  update: (id: ID, input: WorkspaceInput) => Promise<void>
  /** Soft delete. */
  remove: (id: ID) => Promise<void>
  access: (id: ID) => Promise<WorkspaceAccess>
  members: (id: ID) => Promise<MemberRow[]>
  /** Every role, for naming and choosing. Needs `viewRoles`. */
  roles: (id: ID) => Promise<RoleOption[]>
  /** Default roles plus this workspace's custom roles, with their permissions. */
  rolePermissions: (id: ID) => Promise<WorkspaceRoleMatrix>
  createRole: (id: ID, name: string) => Promise<void>
  /** Custom roles only; default roles are rejected with 403. */
  saveRolePermissions: (id: ID, roles: WorkspaceRoleRow[]) => Promise<void>
  deleteRole: (id: ID, roleId: ID) => Promise<void>
  setRole: (id: ID, userId: ID, roleId: ID) => Promise<void>
  removeMember: (id: ID, userId: ID) => Promise<void>
  /** Leaves the workspace and its projects and chat rooms. The owner can't leave (409). */
  leave: (id: ID) => Promise<void>
  /** Owner only. The new owner must already be a member; the old owner becomes an admin. */
  transferOwnership: (id: ID, userId: ID) => Promise<void>
  invitations: (id: ID) => Promise<SentInvitation[]>
  invite: (id: ID, email: string, roleId: ID) => Promise<void>
  cancelInvitation: (id: ID, invitationId: ID) => Promise<void>
}

export const workspaceService: WorkspaceService = USE_MOCK ? mockWorkspaceService : apiWorkspaceService

export const workspaceKeys = {
  list: ['workspaces'] as const,
  scope: (id: ID) => ['workspace', id] as const,
  access: (id: ID) => ['workspace', id, 'access'] as const,
  members: (id: ID) => ['workspace', id, 'members'] as const,
  roles: (id: ID) => ['workspace', id, 'roles'] as const,
  rolePermissions: (id: ID) => ['workspace', id, 'role-permissions'] as const,
  invitations: (id: ID) => ['workspace', id, 'invitations'] as const,
}
