/**
 * Module 3 (projects and tasks) follows ProjectController and WorkspaceController; with
 * VITE_USE_MOCK=true `projectsMock.ts` stands in. Module 5 (chat) follows ChatController and has no
 * mock. Module 6 (calendar, notifications, dashboard) lives in `planner.ts`. Every other service here isn't connected yet:
 * `http` answers it from the mock in both modes, and its paths and shapes are assumptions to replace
 * when it is connected. Module 2 lives in `workspaces.ts` and Module 4 in `storage.ts`.
 */
import { http, request, USE_MOCK, type Query, type RequestOptions } from './client'
import { getWorkspaceToken, workspaceRequest } from './workspaceToken'
import { mockProjectService, mockTaskService } from './projectsMock'
import { hueFrom, utc } from '../lib/utils'
import type * as T from './types'
import { tr } from '../i18n'

/** Sample data only. `members` feeds the names and avatars on the sample screens. */
export const workspaceApi = {
  dashboard: (id: T.ID) => http.get<T.DashboardData>(`/workspaces/${id}/dashboard`),
  members: (id: T.ID) => http.get<T.Member[]>(`/workspaces/${id}/members`),
  myInvitations: () => http.get<T.Invitation[]>('/invitations/pending'),
  respondInvitation: (invId: T.ID, accept: boolean) =>
    http.post<void>(`/invitations/${invId}/${accept ? 'accept' : 'decline'}`),
}

/* ---------- Module 3: projects & tasks ---------- */

export const PROJECT_STATUS_CODE: Record<T.ProjectStatus, number> = {
  planned: 1, active: 2, on_hold: 3, completed: 4, archived: 5,
}
export const TASK_STATUS_CODE: Record<T.TaskStatus, number> = { planning: 1, in_progress: 2, ready: 3 }
export const PRIORITY_CODE: Record<T.Priority, number> = { low: 1, medium: 2, high: 3, urgent: 4 }

function fromCode<K extends string>(codes: Record<K, number>, code: number, fallback: K): K {
  return (Object.keys(codes) as K[]).find((key) => codes[key] === code) ?? fallback
}

const toProject = (dto: T.WorkspaceProjectResponseDto): T.Project => ({
  id: dto.projectId, workspaceId: dto.workspaceId, name: dto.projectName, description: dto.description ?? '',
  status: fromCode(PROJECT_STATUS_CODE, dto.status, 'planned'), deadline: dto.deadline, hue: hueFrom(dto.projectId),
  code: dto.code, color: dto.color,
})

const toProjectDetails = (id: T.ID, dto: T.ProjectDataDto): T.ProjectDetails => ({
  id, name: dto.projectName, description: dto.description ?? '',
  status: fromCode(PROJECT_STATUS_CODE, dto.status, 'planned'), deadline: dto.deadline, ownerId: dto.ownerId,
  hue: hueFrom(id), code: dto.code, color: dto.color,
})

const toTask = (dto: T.ProjectTaskDto): T.Task => ({
  id: dto.id, projectId: dto.projectId, title: dto.title, description: dto.description ?? '',
  status: fromCode(TASK_STATUS_CODE, dto.status, 'planning'),
  priority: fromCode(PRIORITY_CODE, dto.priority, 'medium'),
  dueDate: dto.dueDate, assigneeId: dto.assigneeUserId, assigneeRoleId: dto.assigneeRoleId, createdAt: dto.createdAt,
})

/** The largest page `GET /workspaces/{id}/projects` accepts. */
const PAGE_SIZE = 100

/** Permission-protected endpoints need the workspace token, not the login token. */
const scoped = <R>(workspaceId: T.ID, options: RequestOptions) => workspaceRequest<R>(workspaceId, options)

export interface ProjectService {
  list: (workspaceId: T.ID) => Promise<T.Project[]>
  get: (id: T.ID) => Promise<T.ProjectDetails>
  access: (workspaceId: T.ID) => Promise<T.ProjectAccess>
  /** New projects always start as planned. */
  create: (workspaceId: T.ID, input: T.ProjectInput, ownerId: T.ID | null) => Promise<{ id: T.ID }>
  update: (workspaceId: T.ID, id: T.ID, patch: T.ProjectPatch) => Promise<void>
  /** Soft delete. */
  remove: (workspaceId: T.ID, id: T.ID) => Promise<void>
}

export interface TaskService {
  list: (projectId: T.ID) => Promise<T.Task[]>
  /** The roles a task can be restricted to. Needs `task.create` or `task.edit`. */
  roles: (workspaceId: T.ID, projectId: T.ID) => Promise<T.TaskRole[]>
  /** New tasks always start in planning. */
  create: (workspaceId: T.ID, projectId: T.ID, input: T.TaskInput) => Promise<{ id: T.ID }>
  update: (workspaceId: T.ID, id: T.ID, patch: T.TaskPatch) => Promise<void>
  setStatus: (workspaceId: T.ID, id: T.ID, status: T.TaskStatus) => Promise<void>
  /** Permanent. */
  remove: (workspaceId: T.ID, id: T.ID) => Promise<void>
  reserve: (workspaceId: T.ID, projectId: T.ID, id: T.ID, userId: T.ID) => Promise<void>
  unreserve: (workspaceId: T.ID, projectId: T.ID, id: T.ID, userId: T.ID) => Promise<void>
}

const getProject = async (id: T.ID) =>
  toProjectDetails(id, await request<T.ProjectDataDto>({ method: 'GET', path: `/projects/${id}` }))

const getTask = async (id: T.ID) =>
  toTask(await request<T.ProjectTaskDto>({ method: 'GET', path: `/projects/tasks/${id}` }))

const apiProjectService: ProjectService = {
  async list(workspaceId) {
    const rows: T.WorkspaceProjectResponseDto[] = []
    for (let page = 1; ; page++) {
      const query: Query = { page, limit: PAGE_SIZE }
      const batch = await request<T.WorkspaceProjectResponseDto[]>(
        { method: 'GET', path: `/workspaces/${workspaceId}/projects`, query })
      rows.push(...batch)
      if (batch.length < PAGE_SIZE) return rows.map(toProject)
    }
  },

  get: getProject,

  async access(workspaceId) {
    const { isSystemAdmin, permissions, projectPermissions } = await getWorkspaceToken(workspaceId, true)
    return { isSystemAdmin, permissions, projectPermissions }
  },

  async create(workspaceId, input, ownerId) {
    const body: T.CreateProjectDto = {
      name: input.name, description: input.description || null, deadline: input.deadline, ownerId,
      code: input.code, color: input.color,
    }
    const created = await scoped<T.WorkspaceProjectResponseDto>(
      workspaceId, { method: 'POST', path: `/workspaces/${workspaceId}/project`, body })
    return { id: created.projectId }
  },

  // PUT replaces every field, so unchanged ones are read fresh rather than taken from the cache.
  async update(workspaceId, id, patch) {
    const next = { ...await getProject(id), ...patch }
    const body: T.UpdateProjectDto = {
      name: next.name, description: next.description || null, status: PROJECT_STATUS_CODE[next.status],
      deadline: next.deadline, code: next.code, color: next.color,
    }
    await scoped(workspaceId, { method: 'PUT', path: `/projects/${id}`, body })
  },

  remove: (workspaceId, id) => scoped<void>(workspaceId, { method: 'DELETE', path: `/projects/${id}` }),
}

const apiTaskService: TaskService = {
  async list(projectId) {
    const rows = await request<T.ProjectTaskDto[]>({ method: 'GET', path: `/projects/${projectId}/tasks` })
    // The endpoint has no ordering of its own.
    return rows.map(toTask).sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.id.localeCompare(b.id))
  },

  roles: (workspaceId, projectId) =>
    scoped<T.ProjectRoleDto[]>(workspaceId, { method: 'GET', path: `/projects/${projectId}/roles` }),

  async create(workspaceId, projectId, input) {
    const body: T.CreateTaskRequestDto = {
      title: input.title, description: input.description || null, priority: PRIORITY_CODE[input.priority],
      dueDate: input.dueDate, assigneeId: input.assigneeId, assigneeRoleId: input.assigneeRoleId,
    }
    const created = await scoped<{ id: string }>(
      workspaceId, { method: 'POST', path: `/projects/${projectId}/task`, body })
    return { id: created.id }
  },

  // Reading first keeps a teammate's recent change, such as a reservation, from being overwritten.
  async update(workspaceId, id, patch) {
    const next = { ...await getTask(id), ...patch }
    const body: T.UpdateTaskDto = {
      title: next.title, description: next.description || null, priority: PRIORITY_CODE[next.priority],
      status: TASK_STATUS_CODE[next.status], dueDate: next.dueDate, assigneeUserId: next.assigneeId,
      assigneeRoleId: next.assigneeRoleId,
    }
    await scoped(workspaceId, { method: 'PUT', path: `/projects/tasks/${id}`, body })
  },

  async setStatus(workspaceId, id, status) {
    const body: T.UpdateTaskStatusDto = { newStatus: TASK_STATUS_CODE[status] }
    await scoped(workspaceId, { method: 'PUT', path: `/projects/task/${id}/status`, body })
  },

  remove: (workspaceId, id) => scoped<void>(workspaceId, { method: 'DELETE', path: `/projects/tasks/${id}` }),

  async reserve(workspaceId, projectId, id, userId) {
    const body: T.ReserveTaskDto = { id, projectId, assigneeId: userId }
    await scoped(workspaceId, { method: 'POST', path: '/workspaces/tasks/reserve', body })
  },

  async unreserve(workspaceId, projectId, id, userId) {
    const body: T.ReserveTaskDto = { id, projectId, assigneeId: userId }
    await scoped(workspaceId, { method: 'POST', path: '/workspaces/tasks/unreserve', body })
  },
}

export const projectApi: ProjectService = USE_MOCK ? mockProjectService : apiProjectService
export const taskApi: TaskService = USE_MOCK ? mockTaskService : apiTaskService

/* ---------- Module 5: chat ---------- */

export const CHAT_ROOM_TYPE: Record<T.ChatRoomKind, number> = { direct: 1, group: 2, project_channel: 3 }
export const MESSAGE_PAGE_SIZE = 50
/** Chat has no demo data: it always needs the real backend. */
export const CHAT_AVAILABLE = !USE_MOCK

export const toChatMessage = (dto: T.ChatMessageDto): T.ChatMessage => ({
  id: dto.id, roomId: dto.roomId, senderId: dto.senderId, senderName: dto.senderName, senderAvatarUrl: dto.senderAvatarUrl, text: dto.messageText,
  parentId: dto.parentId, attachments: dto.attachments, isSystemAdmin: dto.isSystemAdmin,
  // History arrives without a zone, sends and live events with one.
  createdAt: dto.createdAt ? utc(dto.createdAt) : new Date().toISOString(),
})

const toChatRoom = (dto: T.ChatRoomDto): T.ChatRoom => ({
  id: dto.id, workspaceId: dto.workspaceId, projectId: dto.projectId, name: dto.name ?? tr('Untitled room'),
  kind: fromCode(CHAT_ROOM_TYPE, dto.type, 'group'), isPrivate: dto.isPrivate,
  createdAt: dto.createdAt && utc(dto.createdAt),
  lastMessage: dto.lastMessage && toChatMessage(dto.lastMessage), members: dto.members,
  projectCode: dto.projectCode, projectColor: dto.projectColor,
})

export const chatApi = {
  /** The user's rooms; a system admin also gets every non-direct room of the workspace. */
  async rooms(workspaceId: T.ID): Promise<T.ChatRoom[]> {
    const rows = await request<T.ChatRoomDto[]>({ method: 'GET', path: '/chat/rooms', query: { workspaceId } })
    return rows.map(toChatRoom)
  },

  async canCreateRoom(workspaceId: T.ID): Promise<boolean> {
    const { permissions, isSystemAdmin } = await getWorkspaceToken(workspaceId, true)
    return isSystemAdmin || permissions.includes('chat.room.create')
  },

  /** Needs `chat.room.create`. Members of group and project rooms can be changed later; direct rooms stay as they are. */
  async createRoom(workspaceId: T.ID, input: T.NewChatRoom): Promise<T.ChatRoom> {
    const body: T.CreateChatRoomDto = {
      workspaceId, name: input.name, type: CHAT_ROOM_TYPE[input.kind], isPrivate: input.isPrivate,
      projectId: input.projectId, memberUserIds: input.memberIds,
    }
    return toChatRoom(await scoped<T.ChatRoomDto>(workspaceId, { method: 'POST', path: '/chat/rooms', body }))
  },

  /** Returns the existing 1:1 room, or creates it. */
  async directRoom(workspaceId: T.ID, targetUserId: T.ID): Promise<T.ChatRoom> {
    return toChatRoom(await request<T.ChatRoomDto>(
      { method: 'POST', path: '/chat/rooms/direct', query: { workspaceId, targetUserId } }))
  },

  /** Page 1 holds the newest messages; each page is oldest first. */
  async messages(roomId: T.ID, page: number): Promise<T.ChatMessage[]> {
    const rows = await request<T.ChatMessageDto[]>(
      { method: 'GET', path: `/chat/rooms/${roomId}/messages`, query: { page, limit: MESSAGE_PAGE_SIZE } })
    return rows.map(toChatMessage)
  },

  async send(roomId: T.ID, input: T.NewChatMessage): Promise<T.ChatMessage> {
    const body: T.SendMessageDto = {
      roomId, messageText: input.text, parentId: input.parentId,
      attachments: input.attachments.map((a) => ({ ...a, fileUrl: `/api/storage/nodes/${a.storageNodeId}/download` })),
    }
    return toChatMessage(await request<T.ChatMessageDto>(
      { method: 'POST', path: `/chat/rooms/${roomId}/messages`, body }))
  },

  async unread(): Promise<T.ChatUnreadSummary> {
    const summary = await request<T.ChatUnreadSummary>({ method: 'GET', path: '/chat/unread' })
    return { ...summary, messages: summary.messages.map((m) => ({ ...m, createdAt: utc(m.createdAt) })) }
  },

  markRead: (roomId: T.ID) => request<void>({ method: 'POST', path: `/chat/rooms/${roomId}/read` }),

  /** Adds workspace members to a group or project room. Needs `chat.room.create` and room membership. */
  async addMembers(workspaceId: T.ID, roomId: T.ID, userIds: T.ID[]): Promise<T.ChatRoom> {
    return toChatRoom(await scoped<T.ChatRoomDto>(workspaceId, { method: 'POST', path: `/chat/rooms/${roomId}/members`, body: { userIds } }))
  },

  /** Takes someone out of a group or project room; they stop receiving its messages at once. */
  removeMember: (workspaceId: T.ID, roomId: T.ID, userId: T.ID) =>
    scoped<void>(workspaceId, { method: 'DELETE', path: `/chat/rooms/${roomId}/members/${userId}` }),

  /** Leaves a group or project room. Direct conversations can't be left. */
  leave: (roomId: T.ID) => request<void>({ method: 'POST', path: `/chat/rooms/${roomId}/leave` }),

  /** Only the sender may delete a message. */
  remove: (messageId: T.ID) => request<void>({ method: 'DELETE', path: `/chat/messages/${messageId}` }),
}

/**
 * Module 7: AdminController (`admin/users`, `admin/users/{id}/role|status|sessions`, `admin/stats`,
 * `admin/sessions`, `admin/logs`). It has no demo data: with VITE_USE_MOCK=true the page says so.
 */
interface UserAdminViewDto {
  id: string; name: string; email: string; globalRole: number; is2FaEnabled: boolean
  createdAt: string; deletedAt: string | null; avatarUrl: string | null
  isActive: boolean; twoFactorType: number; updatedAt: string | null; bio: string | null
}

export const ADMIN_AVAILABLE = !USE_MOCK

const SYSTEM_ROLES: T.Role[] = [
  { id: 'user', get name() { return tr('User') }, get description() { return tr('Regular account') }, locked: false, permissions: [] },
  { id: 'super_admin', get name() { return tr('System admin') }, get description() { return tr('Full control of the platform') }, locked: false, permissions: [] },
]
const GLOBAL_ROLE_CODE = { user: 1, super_admin: 2 } as const
const ADMIN_PAGE_SIZE = 20 // fixed by the backend

const toAdminUser = (d: UserAdminViewDto): T.User => ({
  id: d.id, name: d.name, email: d.email, title: '', bio: d.bio ?? '', hue: hueFrom(d.id), avatarUrl: d.avatarUrl,
  systemRole: d.globalRole === GLOBAL_ROLE_CODE.super_admin ? 'super_admin' : 'user',
  active: d.isActive && !d.deletedAt,
  twoFactor: !d.is2FaEnabled ? null : d.twoFactorType === 2 ? 'email' : 'totp',
  createdAt: utc(d.createdAt), lastSeen: utc(d.updatedAt ?? d.createdAt),
})

export const adminApi = {
  users: async (q: { search?: string; page: number; pageSize: number; role?: string }): Promise<T.Paged<T.User>> => {
    // The backend pages by 20 and reports no total, so read every page and page locally.
    const all: T.User[] = []
    for (let page = 1; ; page++) {
      const batch = await request<UserAdminViewDto[]>({ method: 'GET', path: '/admin/users', query: { page, search: q.search || undefined } })
      all.push(...batch.map(toAdminUser))
      if (batch.length < ADMIN_PAGE_SIZE) break
    }
    const rows = q.role ? all.filter((u) => u.systemRole === q.role) : all
    return { items: rows.slice((q.page - 1) * q.pageSize, q.page * q.pageSize), total: rows.length, page: q.page, pageSize: q.pageSize }
  },
  updateUser: async (id: T.ID, data: Partial<T.User>): Promise<void> => {
    if (data.systemRole) {
      const body = { newGlobalRole: data.systemRole === 'super_admin' ? GLOBAL_ROLE_CODE.super_admin : GLOBAL_ROLE_CODE.user }
      await request<void>({ method: 'PUT', path: `/admin/users/${id}/role`, body })
    }
    // The backend only toggles, so the caller's `active` is the state it wants after the toggle.
    if (data.active !== undefined) await request<void>({ method: 'PATCH', path: `/admin/users/${id}/status` })
  },
  /** The global roles and their permissions (AdminController `roles`). */
  roles: async (): Promise<{ roles: T.GlobalRoleRow[]; permissions: { key: string; label: string; group: string }[] }> => {
    const rows = await request<{ roleId: string; roleName: string; permissions: string[] }[]>({ method: 'GET', path: '/roles' })
    const roles = rows.map((r) => ({ id: r.roleId, name: r.roleName, permissions: r.permissions }))
      .sort((a, b) => a.name.localeCompare(b.name))
    const keys = [...new Set(roles.flatMap((r) => r.permissions))].sort()
    return { roles, permissions: keys.map((key) => ({ key, label: key, group: key.split('.')[0] ?? key })) }
  },
  createRole: async (name: string): Promise<void> => {
    await request<unknown>({ method: 'POST', path: '/roles', body: { name: name.trim(), permissions: [] } })
  },
  saveRoles: async (draft: T.GlobalRoleRow[]): Promise<void> => {
    const saved = (await adminApi.roles()).roles
    const same = (a: string[], b: string[]) => [...a].sort().join('|') === [...b].sort().join('|')
    for (const r of draft) {
      const before = saved.find((s) => s.id === r.id)
      if (!before || same(before.permissions, r.permissions)) continue
      await request<unknown>({ method: 'PUT', path: `/roles/${r.id}/permissions`, body: { permissions: r.permissions } })
    }
  },
  /** The roles a user's system role can be set to. */
  systemRoles: (): T.Role[] => SYSTEM_ROLES,

  stats: async (): Promise<T.SystemOverviewStatsDto> => {
    const s = await request<T.SystemOverviewStatsDto>({ method: 'GET', path: '/admin/stats' })
    return { ...s, tasksByStatus: s.tasksByStatus ?? [], projectsByStatus: s.projectsByStatus ?? [] }
  },

  sessions: (q: { page: number; limit: number; activeOnly: boolean }) =>
    request<T.AdminSessionPage>({ method: 'GET', path: '/admin/sessions', query: { page: q.page, limit: q.limit, activeOnly: String(q.activeOnly) } }),
  revokeSession: (id: T.ID) => request<void>({ method: 'DELETE', path: `/auth/sessions/${id}` }),
  revokeUserSessions: (userId: T.ID) =>
    request<{ revoked: number }>({ method: 'DELETE', path: `/admin/users/${userId}/sessions` }),

  logs: (q: { file?: string; level?: string; search?: string; limit: number }) =>
    request<T.LogView>({ method: 'GET', path: '/admin/logs', query: { file: q.file || undefined, level: q.level || undefined, search: q.search || undefined, limit: q.limit } }),
}
