/** Module 3 data hooks, shared by the overview, the project screens and the task drawer. */
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { projectApi, taskApi } from '../../api/services'
import { workspaceKeys, workspaceService } from '../../api/workspaces'
import type { ID, Task } from '../../api/types'
import { useWorkspace } from '../../lib/data'
import { useToast } from '../../components/ui/overlay'
import { tr, useLanguage } from '../../i18n'

export const projectKeys = {
  list: (workspaceId: ID) => ['projects', workspaceId] as const,
  detail: (id: ID) => ['project', id] as const,
  tasks: (projectId: ID) => ['tasks', projectId] as const,
  access: (workspaceId: ID) => ['project-access', workspaceId] as const,
  roles: (workspaceId: ID, projectId: ID) => ['task-roles', workspaceId, projectId] as const,
}

export const tasksQuery = (projectId: ID) => ({
  queryKey: projectKeys.tasks(projectId),
  queryFn: () => taskApi.list(projectId),
})

/** True while the project is archived; archived projects are read-only everywhere, including the task drawer. */
export function useProjectArchived(projectId: ID): boolean {
  const project = useQuery({ queryKey: projectKeys.detail(projectId), queryFn: () => projectApi.get(projectId), enabled: !!projectId })
  return project.data?.status === 'archived'
}

export function useProjects() {
  useLanguage()
  const { workspace } = useWorkspace()
  return useQuery({ queryKey: projectKeys.list(workspace.id), queryFn: () => projectApi.list(workspace.id) })
}

/** The tasks of several projects. The backend has no cross-project endpoint, so each is its own request. */
export function useTasksByProject(projectIds: ID[]) {
  useLanguage()
  return useQueries({
    queries: projectIds.map(tasksQuery),
    combine: (results) => {
      const byProject = new Map<ID, Task[]>()
      results.forEach((result, i) => {
        const id = projectIds[i]
        if (id && result.data) byProject.set(id, result.data)
      })
      return {
        byProject,
        isPending: results.some((r) => r.isPending),
        error: results.find((r) => r.isError)?.error ?? null,
        refetch: () => results.forEach((r) => void r.refetch()),
      }
    },
  })
}

export function progressOf(tasks: Task[]) {
  const done = tasks.filter((t) => t.status === 'ready').length
  return { done, total: tasks.length, value: tasks.length ? (done / tasks.length) * 100 : 0 }
}

/**
 * What the signed-in user may do, mirroring the server's PermissionHandler: a grant on the project or on
 * its workspace counts. It only decides which controls to offer; the server enforces the rules.
 * A project outside the current workspace grants nothing, because the workspace token doesn't cover it.
 */
export function useProjectAccess() {
  useLanguage()
  const { workspace } = useWorkspace()
  const projects = useProjects()
  const query = useQuery({ queryKey: projectKeys.access(workspace.id), queryFn: () => projectApi.access(workspace.id) })
  const access = query.data
  const inWorkspace = (projectId: ID) => !!projects.data?.some((p) => p.id === projectId)
  return {
    isPending: query.isPending,
    error: query.error,
    retry: () => void query.refetch(),
    /** Without a project id this asks about the workspace itself, e.g. `project.create`. */
    can(permission: string, projectId?: ID) {
      if (!access || (projectId && !inWorkspace(projectId))) return false
      return access.isSystemAdmin || access.permissions.includes(permission)
        || (!!projectId && !!access.projectPermissions[projectId]?.includes(permission))
    },
    /** Reserving also requires project membership, even for administrators. */
    isMember: (projectId: ID) => !!access && inWorkspace(projectId) && projectId in access.projectPermissions,
  }
}

/**
 * The roles tasks in a project can be restricted to. Only people who may add or edit tasks can read the
 * list, so for everyone else a restricted task is shown without its role's name.
 */
export function useTaskRoles(projectId: ID) {
  useLanguage()
  const { workspace } = useWorkspace()
  const access = useProjectAccess()
  const allowed = access.can('task.create', projectId) || access.can('task.edit', projectId)
  const query = useQuery({
    queryKey: projectKeys.roles(workspace.id, projectId),
    queryFn: () => taskApi.roles(workspace.id, projectId),
    enabled: allowed,
  })
  const list = query.data ?? []
  const loading = access.isPending || (allowed && query.isPending)
  return {
    list,
    isEmpty: query.isSuccess && !list.length,
    error: query.error,
    retry: () => void query.refetch(),
    find: (id: ID) => list.find((r) => r.id === id),
    nameOf: (id: ID) => list.find((r) => r.id === id)?.name ?? (loading ? tr('Loading…') : tr('Specific role')),
  }
}

/** The current workspace's members, for assignee names, avatars and the assignee picker. */
export function useWorkspacePeople() {
  useLanguage()
  const { workspace } = useWorkspace()
  const query = useQuery({
    queryKey: workspaceKeys.members(workspace.id),
    queryFn: () => workspaceService.members(workspace.id),
  })
  const list = query.data ?? []
  const byId = new Map(list.map((m) => [m.userId, m]))
  return {
    list,
    byId,
    isPending: query.isPending,
    error: query.error,
    /** What `Avatar` needs for an assignee; undefined when nobody is assigned. */
    avatarOf: (id: ID | null | undefined) => {
      if (!id) return undefined
      const m = byId.get(id)
      return { name: m?.name ?? (query.isPending ? tr('Loading…') : tr('Unknown member')), hue: m?.hue ?? 30, avatarUrl: m?.avatarUrl }
    },
    /** A task can stay with someone who has left, or who only belongs to the project. */
    nameOf: (id: ID) => byId.get(id)?.name ?? (query.isPending ? tr('Loading…') : tr('Unknown member')),
  }
}

export function useDeleteProject(onDeleted?: () => void) {
  useLanguage()
  const { workspace } = useWorkspace()
  const client = useQueryClient()
  const toast = useToast()
  return useMutation({
    mutationFn: (id: ID) => projectApi.remove(workspace.id, id),
    onSuccess: (_, id) => {
      // The page being left stays mounted while it animates out, so the deleted project's queries are only
      // marked stale. Reloading them now would flash "not found"; a later visit does reload them.
      const gone = [projectKeys.detail(id), projectKeys.tasks(id)]
      gone.forEach((queryKey) => void client.invalidateQueries({ queryKey, refetchType: 'none' }))
      onDeleted?.()
      toast(tr('Project deleted'))
      return client.invalidateQueries({
        predicate: ({ queryKey }) => !gone.some(([kind, goneId]) => queryKey[0] === kind && queryKey[1] === goneId),
      })
    },
    onError: (error: Error) => toast(error.message, 'error'),
  })
}
