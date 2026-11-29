/**
 * Module 3 (projects and tasks) follows ProjectController and WorkspaceController; with
 * VITE_USE_MOCK=true `projectsMock.ts` stands in. Every other service here isn't connected yet:
 * `http` answers it from the mock in both modes, and its paths and shapes are assumptions to replace
 * when it is connected. Module 2 lives in `workspaces.ts`.
 */
import { http, request, USE_MOCK, type Query, type RequestOptions } from './client'
import { getWorkspaceToken, workspaceRequest } from './workspaceToken'
import { mockProjectService, mockTaskService } from './projectsMock'
import { hueFrom } from '../lib/utils'
import type * as T from './types'

/** Sample data only. `members` feeds the names and avatars on the sample screens. */
export const workspaceApi = {
  dashboard: (id: T.ID) => http.get<T.DashboardData>(`/workspaces/${id}/dashboard`),
  members: (id: T.ID) => http.get<T.Member[]>(`/workspaces/${id}/members`),
  /** Demo mode only. */
  transfer: (id: T.ID, userId: T.ID) => http.post<void>(`/workspaces/${id}/transfer-ownership`, { userId }),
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
})

const toProjectDetails = (id: T.ID, dto: T.ProjectDataDto): T.ProjectDetails => ({
  id, name: dto.projectName, description: dto.description ?? '',
  status: fromCode(PROJECT_STATUS_CODE, dto.status, 'planned'), deadline: dto.deadline, ownerId: dto.ownerId,
  hue: hueFrom(id),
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
      deadline: next.deadline,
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

export const chatApi = {
  channels: (ws: T.ID) => http.get<T.Channel[]>(`/workspaces/${ws}/channels`),
  messages: (channelId: T.ID) => http.get<T.Message[]>(`/channels/${channelId}/messages`),
  send: (channelId: T.ID, body: string, attachments: T.Attachment[]) =>
    http.post<T.Message>(`/channels/${channelId}/messages`, { body, attachments }),
  markRead: (channelId: T.ID) => http.post<void>(`/channels/${channelId}/read`),
  /** Live updates from the mock's in-memory event bus. The backend will use SignalR. */
  subscribe(channelId: T.ID, onEvent: (e: { type: 'typing' | 'message'; userId: T.ID }) => void): () => void {
    let stop: (() => void) | undefined
    let cancelled = false
    import('./mock/server').then((m) => {
      if (!cancelled) stop = m.subscribeMock(channelId, onEvent)
    })
    return () => {
      cancelled = true
      stop?.()
    }
  },
}

export const calendarApi = {
  list: (ws: T.ID, from: string, to: string, projectId?: T.ID) =>
    http.get<T.CalendarEvent[]>(`/workspaces/${ws}/events`, { from, to, projectId }),
  create: (ws: T.ID, data: Partial<T.CalendarEvent>) => http.post<T.CalendarEvent>(`/workspaces/${ws}/events`, data),
  update: (id: T.ID, data: Partial<T.CalendarEvent>) => http.patch<T.CalendarEvent>(`/events/${id}`, data),
  remove: (id: T.ID) => http.delete<void>(`/events/${id}`),
}

export const fileApi = {
  list: (ws: T.ID) => http.get<T.FileNode[]>(`/workspaces/${ws}/files`),
  createFolder: (ws: T.ID, name: string, parentId: T.ID | null) =>
    http.post<T.FileNode>(`/workspaces/${ws}/folders`, { name, parentId }),
  upload: (ws: T.ID, file: File, parentId: T.ID | null) =>
    http.post<T.FileNode>(`/workspaces/${ws}/files`, { file, parentId }),
  update: (id: T.ID, data: Partial<T.FileNode>) => http.patch<T.FileNode>(`/files/${id}`, data),
  share: (id: T.ID, shares: T.Share[]) => http.put<T.FileNode>(`/files/${id}/shares`, { shares }),
  remove: (id: T.ID) => http.delete<void>(`/files/${id}`),
  download: (id: T.ID) => http.blob(`/files/${id}/download`),
}

export const notificationApi = {
  list: () => http.get<T.Notification[]>('/notifications'),
  markRead: (id: T.ID) => http.post<void>(`/notifications/${id}/read`),
  markAllRead: () => http.post<void>('/notifications/read-all'),
}

export const trashApi = {
  list: (ws: T.ID) => http.get<T.TrashItem[]>(`/workspaces/${ws}/trash`),
  restore: (id: T.ID) => http.post<void>(`/trash/${id}/restore`),
  purge: (id: T.ID) => http.delete<void>(`/trash/${id}`),
}

export const adminApi = {
  users: (q: { search?: string; page: number; pageSize: number; role?: string }) =>
    http.get<T.Paged<T.User>>('/admin/users', q),
  updateUser: (id: T.ID, data: Partial<T.User>) => http.patch<T.User>(`/admin/users/${id}`, data),
  roles: () => http.get<{ roles: T.Role[]; permissions: T.Permission[] }>('/admin/roles'),
  saveRoles: (roles: T.Role[]) => http.put<void>('/admin/roles', { roles }),
  createRole: (name: string, description: string) => http.post<T.Role>('/admin/roles', { name, description }),
}
