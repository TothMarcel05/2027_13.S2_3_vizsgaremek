/** Demo-mode stand-in for Module 3, built on the in-browser mock's routes. Never used with the real API. */
import { http } from './client'
import type { MockProject, MockTask, MockTaskStatus } from './mock/db'
import type { ProjectService, TaskService } from './services'
import type { Member, Project, ProjectPatch, ProjectStatus, Task, TaskInput, TaskPatch, TaskRole, TaskStatus } from './types'

const toDay = (iso: string | null) => (iso ? iso.slice(0, 10) : null)
const fromDay = (day: string | null) => (day ? new Date(`${day}T17:00`).toISOString() : null)

const fromStatus = (s: MockProject['status']): ProjectStatus => (s === 'planning' ? 'planned' : s)
const toStatus = (s: ProjectStatus): MockProject['status'] => (s === 'planned' ? 'planning' : s)

const TASK_FROM: Record<MockTaskStatus, TaskStatus> = {
  todo: 'planning', in_progress: 'in_progress', review: 'in_progress', done: 'ready',
}
const TASK_TO: Record<TaskStatus, MockTaskStatus> = { planning: 'todo', in_progress: 'in_progress', ready: 'done' }

const toProject = (p: MockProject): Project => ({
  id: p.id, workspaceId: p.workspaceId, name: p.name, description: p.description, status: fromStatus(p.status),
  deadline: toDay(p.dueDate), hue: p.hue, code: p.code, color: p.color,
})

const toTask = (t: MockTask): Task => ({
  id: t.id, projectId: t.projectId, title: t.title, description: t.description, status: TASK_FROM[t.status],
  priority: t.priority, dueDate: toDay(t.dueDate), assigneeId: t.reservedById ?? t.assigneeId,
  assigneeRoleId: t.assigneeRoleId ?? null, createdAt: null,
  version: t.version ?? 1,
})

function taskBody({ status, dueDate, assigneeId, ...rest }: TaskPatch | TaskInput & { status?: TaskStatus }) {
  return {
    ...rest,
    ...(status !== undefined && { status: TASK_TO[status] }),
    ...(dueDate !== undefined && { dueDate: fromDay(dueDate) }),
    ...(assigneeId !== undefined && { assigneeId, reservedById: null }),
  }
}

function projectBody({ status, deadline, ...rest }: ProjectPatch) {
  return {
    ...rest,
    ...(status !== undefined && { status: toStatus(status) }),
    ...(deadline !== undefined && { dueDate: fromDay(deadline) ?? '' }),
  }
}

export const mockProjectService: ProjectService = {
  list: async (workspaceId) => (await http.get<MockProject[]>(`/workspaces/${workspaceId}/projects`)).map(toProject),

  async get(id) {
    return { ...toProject(await http.get<MockProject>(`/projects/${id}`)), ownerId: null }
  },

  async access(workspaceId) {
    const [members, me, projects] = await Promise.all([
      http.get<Member[]>(`/workspaces/${workspaceId}/members`),
      http.get<{ userId: string }>('/users/me'),
      http.get<MockProject[]>(`/workspaces/${workspaceId}/projects`),
    ])
    const role = members.find((m) => m.userId === me.userId)?.role
    const work = ['task.create', 'task.edit', 'task.reserve']
    const permissions = role === 'owner' || role === 'admin'
      ? [...work, 'task.delete', 'project.create', 'project.edit', 'project.delete', 'project.notifications.send']
      : role === 'member' ? [...work, 'project.create'] : []
    return {
      isSystemAdmin: false,
      permissions,
      projectPermissions: Object.fromEntries(projects.filter((p) => p.memberIds.includes(me.userId)).map((p) => [p.id, []])),
    }
  },

  async create(workspaceId, input) {
    const created = await http.post<MockProject>(`/workspaces/${workspaceId}/projects`, projectBody(input))
    return { id: created.id }
  },

  async update(_workspaceId, id, patch) { await http.patch(`/projects/${id}`, projectBody(patch)) },
  remove: (_workspaceId, id) => http.delete<void>(`/projects/${id}`),
}

export const mockTaskService: TaskService = {
  list: async (projectId) => (await http.get<MockTask[]>(`/projects/${projectId}/tasks`)).map(toTask),

  roles: (_workspaceId, projectId) => http.get<TaskRole[]>(`/projects/${projectId}/roles`),

  async create(_workspaceId, projectId, input) {
    const created = await http.post<MockTask>(`/projects/${projectId}/tasks`, taskBody(input))
    return { id: created.id }
  },

  async update(_workspaceId, id, patch) { await http.patch(`/tasks/${id}`, taskBody(patch)) },
  async setStatus(_workspaceId, id, status) { await http.patch(`/tasks/${id}`, { status: TASK_TO[status] }) },
  remove: (_workspaceId, id) => http.delete<void>(`/tasks/${id}`),
  async reserve(_workspaceId, _projectId, id) { await http.post(`/tasks/${id}/reserve`) },
  async unreserve(_workspaceId, _projectId, id) { await http.post(`/tasks/${id}/unreserve`) },
}
