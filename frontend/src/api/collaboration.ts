/**
 * Project collaboration: project members, task comments and the project activity log
 * (ProjectCollaborationController). With VITE_USE_MOCK=true the in-browser mock answers the same calls.
 */
import { http, request, USE_MOCK } from './client'
import { workspaceRequest } from './workspaceToken'
import { hueFrom, utc } from '../lib/utils'
import type { ID } from './types'

/* ---------- DTOs, mirroring DTOs/Project/CollaborationDtos.cs (camelCase) ---------- */

interface ProjectMemberDto {
  userId: string; name: string; email: string | null; avatarUrl: string | null
  roles: { roleId: string; roleName: string }[]; assignedAt: string | null
}
interface TaskCommentDto {
  id: string; taskId: string; userId: string; authorName: string; authorAvatarUrl: string | null
  content: string; createdAt: string | null
}
interface ActivityEntryDto {
  id: string; projectId: string | null; taskId: string | null; taskTitle: string | null
  userId: string | null; userName: string | null; action: string; details: string | null; createdAt: string | null
}
interface PagedDto<T> { items: T[]; totalCount: number; page: number; pageSize: number; hasNextPage: boolean }

/* ---------- Screen shapes ---------- */

export interface ProjectMember {
  userId: ID
  name: string
  email: string | null
  avatarUrl: string | null
  hue: number
  roles: { id: ID; name: string }[]
  assignedAt: string | null
}

export interface TaskComment {
  id: ID
  taskId: ID
  userId: ID
  authorName: string
  authorAvatarUrl: string | null
  authorHue: number
  content: string
  createdAt: string
}

export type ActivityAction =
  | 'task_created' | 'task_updated' | 'status_changed' | 'task_deleted' | 'task_reserved' | 'task_unreserved'
  | 'comment_added' | 'member_added' | 'member_roles_changed' | 'member_removed' | 'member_left'

export interface ActivityEntry {
  id: ID
  taskId: ID | null
  taskTitle: string | null
  userId: ID | null
  userName: string | null
  action: ActivityAction | string
  details: Record<string, unknown>
  createdAt: string
}

export interface ActivityPage { items: ActivityEntry[]; hasMore: boolean }

export const ACTIVITY_PAGE_SIZE = 30

export interface CollaborationService {
  members: (projectId: ID) => Promise<ProjectMember[]>
  /** Adds a workspace member to the project, or replaces their project roles. Needs `project.edit`. */
  setMemberRoles: (workspaceId: ID, projectId: ID, userId: ID, roleIds: ID[]) => Promise<void>
  /** Removes someone (needs `project.edit`), or leaves the project when `userId` is the caller. */
  removeMember: (workspaceId: ID, projectId: ID, userId: ID) => Promise<void>
  comments: (taskId: ID) => Promise<TaskComment[]>
  addComment: (taskId: ID, content: string) => Promise<void>
  /** The author, or anyone with `task.edit`. */
  deleteComment: (workspaceId: ID, commentId: ID) => Promise<void>
  /** Newest first. */
  activity: (projectId: ID, page: number) => Promise<ActivityPage>
}

const parseDetails = (raw: string | null): Record<string, unknown> => {
  if (!raw) return {}
  try {
    const value = JSON.parse(raw)
    return value && typeof value === 'object' ? value : {}
  } catch { return {} }
}

const toMember = (m: ProjectMemberDto): ProjectMember => ({
  userId: m.userId, name: m.name, email: m.email, avatarUrl: m.avatarUrl, hue: hueFrom(m.userId),
  roles: m.roles.map((r) => ({ id: r.roleId, name: r.roleName })), assignedAt: m.assignedAt && utc(m.assignedAt),
})
const toComment = (c: TaskCommentDto): TaskComment => ({
  id: c.id, taskId: c.taskId, userId: c.userId, authorName: c.authorName, authorAvatarUrl: c.authorAvatarUrl,
  authorHue: hueFrom(c.userId), content: c.content, createdAt: c.createdAt ? utc(c.createdAt) : new Date().toISOString(),
})
const toEntry = (a: ActivityEntryDto): ActivityEntry => ({
  id: a.id, taskId: a.taskId, taskTitle: a.taskTitle, userId: a.userId, userName: a.userName, action: a.action,
  details: parseDetails(a.details), createdAt: a.createdAt ? utc(a.createdAt) : new Date().toISOString(),
})

const apiCollaboration: CollaborationService = {
  async members(projectId) {
    return (await request<ProjectMemberDto[]>({ method: 'GET', path: `/projects/${projectId}/members` })).map(toMember)
  },
  async setMemberRoles(workspaceId, projectId, userId, roleIds) {
    await workspaceRequest(workspaceId, { method: 'PUT', path: `/projects/${projectId}/members/${userId}`, body: { roleIds } })
  },
  removeMember: (workspaceId, projectId, userId) =>
    workspaceRequest<void>(workspaceId, { method: 'DELETE', path: `/projects/${projectId}/members/${userId}` }),
  async comments(taskId) {
    return (await request<TaskCommentDto[]>({ method: 'GET', path: `/projects/tasks/${taskId}/comments` })).map(toComment)
  },
  async addComment(taskId, content) {
    await request({ method: 'POST', path: `/projects/tasks/${taskId}/comments`, body: { content } })
  },
  deleteComment: (workspaceId, commentId) =>
    workspaceRequest<void>(workspaceId, { method: 'DELETE', path: `/projects/tasks/comments/${commentId}` }),
  async activity(projectId, page) {
    const res = await request<PagedDto<ActivityEntryDto>>(
      { method: 'GET', path: `/projects/${projectId}/activity`, query: { page, limit: ACTIVITY_PAGE_SIZE } })
    return { items: res.items.map(toEntry), hasMore: res.hasNextPage }
  },
}

/* The mock routes in mock/server.ts return the backend's DTO shapes. */
const mockCollaboration: CollaborationService = {
  members: async (projectId) => (await http.get<ProjectMemberDto[]>(`/projects/${projectId}/members`)).map(toMember),
  setMemberRoles: (_ws, projectId, userId, roleIds) => http.put<void>(`/projects/${projectId}/members/${userId}`, { roleIds }),
  removeMember: (_ws, projectId, userId) => http.delete<void>(`/projects/${projectId}/members/${userId}`),
  comments: async (taskId) => (await http.get<TaskCommentDto[]>(`/projects/tasks/${taskId}/comments`)).map(toComment),
  addComment: (taskId, content) => http.post<void>(`/projects/tasks/${taskId}/comments`, { content }),
  deleteComment: (_ws, commentId) => http.delete<void>(`/projects/tasks/comments/${commentId}`),
  async activity(projectId, page) {
    const res = await http.get<PagedDto<ActivityEntryDto>>(`/projects/${projectId}/activity`, { page, limit: ACTIVITY_PAGE_SIZE })
    return { items: res.items.map(toEntry), hasMore: res.hasNextPage }
  },
}

export const collaborationApi: CollaborationService = USE_MOCK ? mockCollaboration : apiCollaboration

export const collaborationKeys = {
  members: (projectId: ID) => ['project-members', projectId] as const,
  comments: (taskId: ID) => ['task-comments', taskId] as const,
  activity: (projectId: ID) => ['project-activity', projectId] as const,
}
