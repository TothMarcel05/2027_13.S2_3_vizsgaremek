/** In-browser stand-in for the REST API. The route table doubles as the backend contract. */
import { ApiError } from '../client'
import type * as T from '../types'
import { ME, PROJECT_ROOT, TASK_ROLES, WORKSPACE_PERMISSIONS, projectFolder, seed, type Db, type MockProject, type MockTask } from './db'
import { registerAuthRoutes } from './auth'

// Persisted per tab so edits survive reloads.
const KEY = 'ws.mockdb.v3'
let db: Db = load()
function load(): Db {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (raw) {
      const saved: Db = JSON.parse(raw)
      // Absent in data saved before workspace roles existed.
      saved.workspaceRoles ??= seed().workspaceRoles
      // Absent in data saved before project members, comments and the activity log existed.
      saved.projectRoles ??= {}
      saved.comments ??= []
      saved.activity ??= []
      return saved
    }
  } catch { /* storage unavailable: fall back to a fresh seed */ }
  return seed()
}
function save() {
  try { sessionStorage.setItem(KEY, JSON.stringify(db)) } catch { /* ignore quota errors */ }
}

const blobs = new Map<string, Blob>()
const uid = (p: string) => `${p}${Math.random().toString(36).slice(2, 9)}`
const now = () => new Date().toISOString()

function find<X extends { id: string }>(list: X[], id: string): X {
  const item = list.find((x) => x.id === id)
  if (!item) throw new ApiError(404, 'Not found')
  return item
}
const without = <X extends { id: string }>(list: X[], id: string) => list.filter((x) => x.id !== id)
const me = () => find(db.users, ME)
const fail = (message: string, status = 400): never => { throw new ApiError(status, message) }

const withCounts = (p: Db['projects'][number]): MockProject => {
  const mine = db.tasks.filter((t) => t.projectId === p.id)
  return { ...p, taskCount: mine.length, doneCount: mine.filter((t) => t.status === 'done').length }
}
const toTrash = (workspaceId: string, type: T.TrashItem['type'], name: string, payload: unknown) =>
  db.trash.unshift({ id: uid('x'), workspaceId, type, name, deletedAt: now(), deletedBy: ME, payload })

/* ---------- routes ---------- */
// The mock reads request bodies loosely, as the backend's model binding does; typing each route's body would add nothing.
// oxlint-disable-next-line typescript/no-explicit-any
type Ctx = { p: string[]; q: URLSearchParams; body: any }
type Handler = (ctx: Ctx) => unknown
const routes: [string, RegExp, Handler][] = []
const on = (method: string, pattern: string, handler: Handler) =>
  routes.push([method, new RegExp(`^${pattern.replace(/:\w+/g, '([^/]+)')}$`), handler])

/* auth + own profile */
registerAuthRoutes(
  (method, pattern, handler) => on(method, pattern, ({ p, q, body }) => handler({ params: p, query: q, body })),
  me,
  (email) => db.users.some((u) => u.email === email && u.id !== ME),
  () => db.workspaces.filter((w) => w.ownerId === ME).map((w) => w.name),
)

on('GET', '/users/:id', ({ p }) => {
  const u = find(db.users, p[0]!)
  return { userId: u.id, name: u.name, email: u.email, avatarUrl: u.avatarUrl ?? null, bio: u.bio || null }
})

/* workspaces */
on('GET', '/workspaces', () => db.workspaces.filter((w) => db.members.some((m) => m.workspaceId === w.id && m.userId === ME)))
on('POST', '/workspaces', ({ body }) => {
  if (!body.name?.trim()) fail('Give the workspace a name.')
  const w: T.Workspace = { id: uid('w'), name: body.name.trim(), plan: 'Free', hue: Math.floor(Math.random() * 360), ownerId: ME, storageUsed: 0, storageLimit: 5e9 }
  db.workspaces.push(w)
  db.members.push({ workspaceId: w.id, userId: ME, role: 'owner', joinedAt: now() })
  return w
})
on('PATCH', '/workspaces/:ws', ({ p, body }) => Object.assign(find(db.workspaces, p[0]), body))
on('DELETE', '/workspaces/:ws', ({ p }) => {
  if (find(db.workspaces, p[0]).ownerId !== ME) fail('Only the owner can delete this workspace.', 403)
  // Its contents stay, as with the backend's soft delete.
  db.workspaces = without(db.workspaces, p[0])
  db.members = db.members.filter((m) => m.workspaceId !== p[0])
})
on('GET', '/workspaces/:ws/dashboard', ({ p }) => {
  const w = find(db.workspaces, p[0])
  const split = [['Design files', 0.46], ['Documents', 0.21], ['Media', 0.24], ['Other', 0.09]] as const
  return {
    events: db.events.filter((e) => e.workspaceId === w.id && e.end >= now()).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 5),
    storage: { used: w.storageUsed, limit: w.storageLimit, breakdown: split.map(([label, f]) => ({ label, bytes: w.storageUsed * f })) },
  } satisfies T.DashboardData
})
on('GET', '/workspaces/:ws/members', ({ p }) =>
  db.members.filter((m) => m.workspaceId === p[0]).map((m) => ({ ...m, user: find(db.users, m.userId) })))
on('PATCH', '/workspaces/:ws/members/:user', ({ p, body }) => {
  const m = db.members.find((x) => x.workspaceId === p[0] && x.userId === p[1])
  if (!m) fail('Member not found', 404)
  else if (m.role === 'owner') fail('Transfer ownership to change the owner’s role.')
  else if (!usableRole(p[0], body.role)) fail('That role doesn’t exist.')
  else m.role = body.role
})

/* workspace roles: global defaults (workspaceId null, read-only here) + custom roles of one workspace */
const usableRole = (workspaceId: string, roleId: string) =>
  db.workspaceRoles.some((r) => r.id === roleId && (r.workspaceId === null || r.workspaceId === workspaceId))
const toWorkspaceRole = (r: Db['workspaceRoles'][number]) =>
  ({ roleId: r.id, roleName: r.name, permissions: r.permissions, isDefault: r.workspaceId === null, isReadOnly: r.workspaceId === null, workspaceId: r.workspaceId })
function customRole(workspaceId: string, roleId: string) {
  const role = db.workspaceRoles.find((r) => r.id === roleId && (r.workspaceId === null || r.workspaceId === workspaceId))
  if (!role) return fail('The role was not found.', 404)
  if (role.workspaceId === null) return fail('Default roles can only be edited by global administrators.', 403)
  return role
}
on('GET', '/workspaces/:ws/roles', ({ p }) =>
  db.workspaceRoles.filter((r) => r.workspaceId === null || r.workspaceId === p[0]).map(toWorkspaceRole))
on('POST', '/workspaces/:ws/roles', ({ p, body }) => {
  const name = String(body.name ?? '').trim()
  if (!name) fail('Name the role.')
  if (db.workspaceRoles.some((r) => r.name.toLowerCase() === name.toLowerCase() && (r.workspaceId === null || r.workspaceId === p[0]))) fail('That role name is already taken.', 409)
  const allowed = new Set(WORKSPACE_PERMISSIONS.map((x) => x.key))
  const permissions = [...new Set<string>(body.permissions ?? [])]
  if (permissions.some((k) => !allowed.has(k))) fail('Unknown permission.')
  const role = { id: uid('wr'), workspaceId: p[0], name, permissions }
  db.workspaceRoles.push(role)
  return toWorkspaceRole(role)
})
on('PUT', '/workspaces/:ws/roles/:id/permissions', ({ p, body }) => {
  const role = customRole(p[0], p[1])
  const allowed = new Set(WORKSPACE_PERMISSIONS.map((x) => x.key))
  const permissions = [...new Set<string>(body.permissions ?? [])]
  if (permissions.some((k) => !allowed.has(k))) fail('Unknown permission.')
  role.permissions = permissions
})
on('DELETE', '/workspaces/:ws/roles/:id', ({ p }) => {
  const role = customRole(p[0], p[1])
  if (db.members.some((m) => m.workspaceId === p[0] && m.role === role.id)) fail('The role can’t be deleted while someone still has it.', 409)
  db.workspaceRoles = db.workspaceRoles.filter((r) => r.id !== role.id)
})
on('DELETE', '/workspaces/:ws/members/:user', ({ p }) => {
  db.members = db.members.filter((m) => !(m.workspaceId === p[0] && m.userId === p[1] && m.role !== 'owner'))
})
on('POST', '/workspaces/:ws/leave', ({ p }) => {
  const m = db.members.find((x) => x.workspaceId === p[0] && x.userId === ME)
  if (!m) fail('You’re not a member of this workspace.', 404)
  else if (m.role === 'owner') fail('The owner can’t leave the workspace. Transfer ownership first.', 409)
  db.members = db.members.filter((x) => x !== m)
  db.projects.filter((x) => x.workspaceId === p[0]).forEach((x) => { x.memberIds = x.memberIds.filter((id) => id !== ME) })
})
on('POST', '/workspaces/:ws/transfer-ownership', ({ p, body }) => {
  if (!db.members.some((m) => m.workspaceId === p[0] && m.userId === body.userId)) fail('The new owner must be a member of the workspace.')
  db.members.filter((m) => m.workspaceId === p[0]).forEach((m) => {
    if (m.role === 'owner') m.role = 'admin'
    if (m.userId === body.userId) m.role = 'owner'
  })
  find(db.workspaces, p[0]).ownerId = body.userId
})
on('GET', '/workspaces/:ws/invitations', ({ p }) => db.invitations.filter((i) => i.workspaceId === p[0] && i.direction === 'outgoing'))
on('POST', '/workspaces/:ws/invitations', ({ p, body }) => {
  if (!/^\S+@\S+\.\S+$/.test(body.email)) fail('Enter a valid email address.')
  if (db.invitations.some((i) => i.workspaceId === p[0] && i.email === body.email && i.direction === 'outgoing')) fail('That person already has a pending invitation.', 409)
  const inv: T.Invitation = { id: uid('i'), kind: 'workspace', targetName: find(db.workspaces, p[0]).name, workspaceId: p[0], email: body.email, role: body.role, invitedBy: me().name, sentAt: now(), direction: 'outgoing' }
  db.invitations.unshift(inv)
  return inv
})
on('GET', '/invitations/pending', () => db.invitations.filter((i) => i.direction === 'incoming'))
on('DELETE', '/invitations/:id', ({ p }) => { db.invitations = without(db.invitations, p[0]) })
on('POST', '/invitations/:id/accept', ({ p }) => {
  const inv = find(db.invitations, p[0])
  if (inv.kind === 'workspace') {
    if (!db.workspaces.some((w) => w.id === inv.workspaceId))
      db.workspaces.push({ id: inv.workspaceId, name: inv.targetName, plan: 'Team', hue: 190, ownerId: 'u11', storageUsed: 12e9, storageLimit: 50e9 })
    db.members.push({ workspaceId: inv.workspaceId, userId: ME, role: inv.role, joinedAt: now() })
  } else {
    db.projects.push({ id: uid('p'), workspaceId: inv.workspaceId, name: inv.targetName, description: 'Shared with you.', status: 'active', hue: 40, code: 'SHRD1', color: '#7A6A58', dueDate: new Date(Date.now() + 45 * 86_400_000).toISOString(), memberIds: [ME] })
  }
  db.invitations = without(db.invitations, p[0])
})
on('POST', '/invitations/:id/decline', ({ p }) => { db.invitations = without(db.invitations, p[0]) })

/* projects & tasks */
/** Mirrors the backend: a protected "Projektek" root per workspace, and one folder per project inside it. */
function ensureProjectRoot(workspaceId: string) {
  let root = db.files.find((f) => f.workspaceId === workspaceId && !f.parentId && f.name === PROJECT_ROOT)
  if (!root) {
    root = { id: 'fr-' + workspaceId, workspaceId, parentId: null, kind: 'folder', name: PROJECT_ROOT, size: 0, mime: '', roleIds: [], projectId: null, isProtected: true, ownerId: ME, updatedAt: now() }
    db.files.push(root)
  }
  return root
}
function ensureProjectFolder(project: { id: string; workspaceId: string; name: string }) {
  const root = ensureProjectRoot(project.workspaceId)
  let folder = db.files.find((f) => f.projectId === project.id)
  if (!folder) {
    folder = { ...projectFolder(project), parentId: root.id, updatedAt: now() }
    db.files.push(folder)
  }
  return folder
}
on('GET', '/projects/:id/folder', ({ p }) => ensureProjectFolder(find(db.projects, p[0])))
on('GET', '/workspaces/:ws/projects', ({ p }) => db.projects.filter((x) => x.workspaceId === p[0]).map(withCounts))
on('POST', '/workspaces/:ws/projects', ({ p, body }) => {
  if (!body.name?.trim()) fail('Give the project a name.')
  const row = { id: uid('p'), workspaceId: p[0], name: body.name.trim(), description: body.description ?? '', status: body.status ?? 'planning', hue: body.hue ?? 22, code: body.code, color: body.color, dueDate: body.dueDate || new Date(Date.now() + 30 * 86_400_000).toISOString(), memberIds: [ME] }
  db.projects.push(row)
  ensureProjectFolder(row)
  return withCounts(row)
})
on('GET', '/projects/:id', ({ p }) => withCounts(find(db.projects, p[0])))
on('PATCH', '/projects/:id', ({ p, body }) => {
  const project = Object.assign(find(db.projects, p[0]), body)
  const folder = db.files.find((f) => f.projectId === project.id)
  if (folder) folder.name = project.name
  return withCounts(project)
})
on('DELETE', '/projects/:id', ({ p }) => {
  const project = find(db.projects, p[0])
  toTrash(project.workspaceId, 'project', project.name, { project, tasks: db.tasks.filter((t) => t.projectId === p[0]) })
  db.projects = without(db.projects, p[0])
  db.tasks = db.tasks.filter((t) => t.projectId !== p[0])
  // As in the backend, the folder is hidden with its project and returns with it.
})
const holdsRole = (projectId: string, roleId: string, userId: string) =>
  find(db.projects, projectId).memberIds.includes(userId) && !!TASK_ROLES.find((r) => r.id === roleId)?.holderIds.includes(userId)
/** As the backend does: the role must exist, and whoever is assigned must hold it on the project. */
function checkTaskRole(projectId: string, roleId: string | null | undefined, assigneeId: string | null | undefined) {
  if (!roleId) return
  if (!TASK_ROLES.some((r) => r.id === roleId)) fail('That role doesn’t exist.')
  if (assigneeId && !holdsRole(projectId, roleId, assigneeId)) fail('The assignee needs the task’s role on this project.')
}
// The demo user owns or administers every seeded workspace, so no task is hidden from them.
on('GET', '/projects/:id/roles', ({ p }) => {
  const { memberIds } = find(db.projects, p[0])
  return TASK_ROLES.map(({ id, name, holderIds }) => ({ id, name, memberCount: holderIds.filter((u) => memberIds.includes(u)).length }))
})
/** As the backend's ProjectActivityLog: newest first, with the details as JSON text. */
function logActivity(projectId: string, task: { id: string; title: string } | null, action: string, details: Record<string, unknown> = {}) {
  db.activity.unshift({ id: uid('a'), projectId, taskId: task?.id ?? null, taskTitle: task?.title ?? null, userId: ME, action, details: JSON.stringify(details), createdAt: now() })
}
const memberRoleIds = (project: Db['projects'][number], userId: string) =>
  db.projectRoles[`${project.id}|${userId}`]
    ?? [db.members.find((m) => m.workspaceId === project.workspaceId && m.userId === userId)?.role ?? 'member']
const toProjectMember = (project: Db['projects'][number], userId: string) => {
  const u = db.users.find((x) => x.id === userId)
  return {
    userId, name: u?.name ?? 'Unknown', email: u?.email ?? null, avatarUrl: u?.avatarUrl ?? null, assignedAt: null,
    roles: memberRoleIds(project, userId).map((id) => ({ roleId: id, roleName: db.workspaceRoles.find((r) => r.id === id)?.name ?? id })),
  }
}
on('GET', '/projects/:id/members', ({ p }) => {
  const project = find(db.projects, p[0])
  return project.memberIds.map((id) => toProjectMember(project, id)).sort((a, b) => a.name.localeCompare(b.name))
})
on('PUT', '/projects/:id/members/:user', ({ p, body }) => {
  const project = find(db.projects, p[0])
  const roleIds = [...new Set<string>(body.roleIds ?? [])]
  if (!roleIds.length) fail('Choose at least one role. To take someone off the project, remove them.')
  if (!db.members.some((m) => m.workspaceId === project.workspaceId && m.userId === p[1])) fail('Only members of the workspace can join its projects.')
  if (roleIds.some((id) => id === 'owner' || !usableRole(project.workspaceId, id))) fail('That role doesn’t exist.')
  const added = !project.memberIds.includes(p[1])
  if (added) project.memberIds.push(p[1])
  db.projectRoles[`${project.id}|${p[1]}`] = roleIds
  logActivity(project.id, null, added ? 'member_added' : 'member_roles_changed', { user_id: p[1], new_roles: roleIds })
  return toProjectMember(project, p[1])
})
on('DELETE', '/projects/:id/members/:user', ({ p }) => {
  const project = find(db.projects, p[0])
  if (!project.memberIds.includes(p[1])) fail('That person isn’t on this project.', 404)
  project.memberIds = project.memberIds.filter((id) => id !== p[1])
  delete db.projectRoles[`${project.id}|${p[1]}`]
  logActivity(project.id, null, p[1] === ME ? 'member_left' : 'member_removed', { user_id: p[1] })
})
on('GET', '/projects/:id/activity', ({ p, q }) => {
  const page = Number(q.get('page') ?? 1), limit = Number(q.get('limit') ?? 30)
  const rows = db.activity.filter((a) => a.projectId === p[0])
  const items = rows.slice((page - 1) * limit, page * limit).map((a) => ({ ...a, userName: db.users.find((u) => u.id === a.userId)?.name ?? null }))
  return { items, totalCount: rows.length, page, pageSize: limit, hasNextPage: page * limit < rows.length }
})
const toCommentDto = (c: Db['comments'][number]) => {
  const u = db.users.find((x) => x.id === c.userId)
  return { ...c, authorName: u?.name ?? 'Unknown', authorAvatarUrl: u?.avatarUrl ?? null }
}
on('GET', '/projects/tasks/:id/comments', ({ p }) => db.comments.filter((c) => c.taskId === p[0]).map(toCommentDto))
on('POST', '/projects/tasks/:id/comments', ({ p, body }) => {
  const task = find(db.tasks, p[0])
  const content = String(body.content ?? '').trim()
  if (!content) fail('Write a comment first.')
  if (content.length > 4000) fail('A comment can be at most 4000 characters.')
  const comment = { id: uid('c'), taskId: task.id, userId: ME, content, createdAt: now() }
  db.comments.push(comment)
  logActivity(task.projectId, task, 'comment_added', { comment_id: comment.id })
  return toCommentDto(comment)
})
on('DELETE', '/projects/tasks/comments/:id', ({ p }) => { find(db.comments, p[0]); db.comments = without(db.comments, p[0]) })
on('GET', '/projects/:id/tasks', ({ p }) => db.tasks.filter((t) => t.projectId === p[0]))
on('POST', '/projects/:id/tasks', ({ p, body }) => {
  if (!body.title?.trim()) fail('Give the task a title.')
  checkTaskRole(p[0], body.assigneeRoleId, body.assigneeId)
  const t: MockTask = { assigneeRoleId: body.assigneeRoleId || null, id: uid('t'), projectId: p[0], workspaceId: find(db.projects, p[0]).workspaceId, title: body.title.trim(), description: body.description ?? '', status: body.status ?? 'todo', priority: body.priority ?? 'medium', dueDate: body.dueDate || null, assigneeId: body.assigneeId || null, reservedById: null, tags: body.tags ?? [] }
  db.tasks.push(t)
  logActivity(t.projectId, t, 'task_created', { title: t.title })
  return t
})
on('PATCH', '/tasks/:id', ({ p, body }) => {
  const t = find(db.tasks, p[0])
  const roleId = body.assigneeRoleId !== undefined ? body.assigneeRoleId : t.assigneeRoleId
  const assigneeId = body.assigneeId !== undefined ? body.assigneeId : t.reservedById ?? t.assigneeId
  const changed = roleId !== t.assigneeRoleId || assigneeId !== (t.reservedById ?? t.assigneeId)
  if (changed) checkTaskRole(t.projectId, roleId, assigneeId)
  const statusOnly = Object.keys(body).length === 1 && body.status !== undefined
  if (statusOnly) logActivity(t.projectId, t, 'status_changed', { from: t.status, to: body.status })
  else logActivity(t.projectId, t, 'task_updated', {})
  return Object.assign(t, body, { version: (t.version ?? 1) + 1 })
})
on('POST', '/tasks/:id/reserve', ({ p }) => {
  const t = find(db.tasks, p[0])
  if (t.reservedById && t.reservedById !== ME) fail('Someone else already reserved this task.', 409)
  if (t.assigneeId && t.assigneeId !== ME) fail('This task is assigned to a teammate.', 409)
  if (t.assigneeRoleId && !holdsRole(t.projectId, t.assigneeRoleId, ME)) fail('You don’t have the role this task is for.', 403)
  if (t.status === 'done') fail('A finished task can’t be reserved.', 409)
  logActivity(t.projectId, t, 'task_reserved', {})
  return Object.assign(t, { reservedById: ME, assigneeId: ME, version: (t.version ?? 1) + 1 })
})
on('POST', '/tasks/:id/unreserve', ({ p }) => {
  const t = find(db.tasks, p[0])
  logActivity(t.projectId, t, 'task_unreserved', {})
  return Object.assign(t, { reservedById: null, assigneeId: null, version: (t.version ?? 1) + 1 })
})
on('DELETE', '/tasks/:id', ({ p }) => {
  const t = find(db.tasks, p[0])
  toTrash(t.workspaceId, 'task', t.title, { tasks: [t] })
  db.tasks = without(db.tasks, p[0])
  // As in the backend, the history stays but no longer points at the task.
  db.activity.forEach((a) => { if (a.taskId === t.id) a.taskId = null })
  db.comments = db.comments.filter((c) => c.taskId !== t.id)
  logActivity(t.projectId, null, 'task_deleted', { task_id: t.id, title: t.title })
})

/* calendar */
on('GET', '/workspaces/:ws/events', ({ p, q }) => {
  const from = q.get('from') ?? '', to = q.get('to') ?? '9999', project = q.get('projectId')
  return db.events.filter((e) => e.workspaceId === p[0] && e.end >= from && e.start <= to && (!project || e.projectId === project))
    .sort((a, b) => a.start.localeCompare(b.start))
})
const checkEvent = (e: Partial<T.CalendarEvent>) => {
  if (!e.title?.trim()) fail('Give the event a title.')
  if (!e.start || !e.end || e.end <= e.start) fail('The event needs to end after it starts.')
}
on('POST', '/workspaces/:ws/events', ({ p, body }) => {
  checkEvent(body)
  const e = { id: uid('e'), workspaceId: p[0], projectId: null, description: '', location: '', ...body } as T.CalendarEvent
  db.events.push(e)
  return e
})
on('PATCH', '/events/:id', ({ p, body }) => { const e = find(db.events, p[0]); checkEvent({ ...e, ...body }); return Object.assign(e, body) })
on('DELETE', '/events/:id', ({ p }) => {
  const e = find(db.events, p[0])
  toTrash(e.workspaceId, 'event', e.title, { event: e })
  db.events = without(db.events, p[0])
})

/* files */
on('GET', '/workspaces/:ws/files', ({ p }) => {
  ensureProjectRoot(p[0])
  db.projects.filter((x) => x.workspaceId === p[0]).forEach(ensureProjectFolder)
  // A deleted project's folder stays out of the list.
  return db.files.filter((f) => f.workspaceId === p[0] && (!f.projectId || db.projects.some((x) => x.id === f.projectId)))
})
on('GET', '/workspaces/:ws/file-roles', ({ p }) => [
  ...db.fileRoles,
  ...db.workspaceRoles.filter((r) => r.workspaceId === p[0]).map((r) => ({ id: r.id, name: r.name })),
])
const protectedFile = (f: T.FileNode) => { if (f.isProtected) fail('Project folders can’t be renamed or deleted.', 409) }
const cleanRoles = (value: unknown) => (Array.isArray(value) ? [...new Set(value.filter((x): x is string => typeof x === 'string'))] : [])
on('POST', '/workspaces/:ws/folders', ({ p, body }) => {
  const name = body.name?.trim() || fail('Name the folder.')
  if (db.files.some((f) => f.workspaceId === p[0] && f.parentId === body.parentId && f.name === name)) fail('A folder with that name already exists here.', 409)
  const f: T.FileNode = { id: uid('f'), workspaceId: p[0], parentId: body.parentId ?? null, kind: 'folder', name, size: 0, mime: '', roleIds: cleanRoles(body.roleIds), projectId: null, isProtected: false, ownerId: ME, updatedAt: now() }
  db.files.push(f)
  return f
})
on('GET', '/tasks/:id/files', ({ p }) => db.files.filter((f) => f.taskId === p[0] && f.kind === 'file'))
on('POST', '/workspaces/:ws/files', ({ p, body }) => {
  const file = body.file as File
  const w = find(db.workspaces, p[0])
  if (w.storageUsed + file.size > w.storageLimit) fail('This upload would exceed the storage limit.', 413)
  // A file attached to a task belongs to its project and goes to the project's folder unless another one is chosen.
  let parentId: string | null = body.parentId ?? null
  let projectId: string | null = null
  if (body.taskId) {
    const task = find(db.tasks, body.taskId)
    const project = find(db.projects, task.projectId)
    projectId = project.id
    if (!parentId) parentId = ensureProjectFolder(project).id
  }
  const f: T.FileNode = { id: uid('f'), workspaceId: p[0], parentId, kind: 'file', name: file.name, size: file.size, mime: file.type, roleIds: cleanRoles(body.roleIds), projectId, isProtected: false, ownerId: ME, updatedAt: now(), taskId: body.taskId ?? null }
  blobs.set(f.id, file)
  db.files.push(f)
  w.storageUsed += file.size
  return f
})
on('PATCH', '/files/:id', ({ p, body }) => {
  const f = find(db.files, p[0])
  protectedFile(f)
  const parentId = body.parentId !== undefined ? body.parentId : f.parentId
  if (body.taskId) {
    find(db.tasks, body.taskId)
    if (f.kind !== 'file') fail('Only files can be attached to a task.')
  }
  const taskId = body.taskId !== undefined ? body.taskId : f.taskId ?? null
  return Object.assign(f, { name: body.name ?? f.name, parentId, taskId, updatedAt: now() })
})
on('PUT', '/files/:id/roles', ({ p, body }) => {
  const f = find(db.files, p[0])
  if (f.isProtected && !f.projectId) fail('The visibility of the Projektek folder can’t be changed.', 409)
  f.roleIds = cleanRoles(body.roleIds)
  return { nodeId: f.id, roleIds: f.roleIds }
})
on('DELETE', '/files/:id', ({ p }) => {
  const root = find(db.files, p[0])
  protectedFile(root)
  const ids = new Set([root.id])
  for (let grew = true; grew; ) {
    grew = false
    db.files.forEach((f) => { if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) { ids.add(f.id); grew = true } })
  }
  toTrash(root.workspaceId, root.kind, root.name, { files: db.files.filter((f) => ids.has(f.id)) })
  db.files = db.files.filter((f) => !ids.has(f.id))
})
on('GET', '/files/:id/download', ({ p }) => {
  const f = find(db.files, p[0])
  return blobs.get(f.id) ?? new Blob([`Demo placeholder for "${f.name}".\nThe real file will come from the backend.\n`], { type: 'text/plain' })
})

/* notifications */
on('GET', '/notifications', () => db.notifications)
on('POST', '/notifications/read-all', () => { db.notifications.forEach((n) => { n.read = true }) })
on('DELETE', '/notifications/:id', ({ p }) => { db.notifications = without(db.notifications, p[0]) })
on('POST', '/notifications/:id/read', ({ p }) => { find(db.notifications, p[0]).read = true })

/* trash */
on('GET', '/workspaces/:ws/trash', ({ p }) => {
  db.trash = db.trash.filter((t) => Date.now() - Date.parse(t.deletedAt) < 30 * 86_400_000)
  return db.trash.filter((t) => t.workspaceId === p[0]).map(({ payload: _payload, ...item }) => item)
})
on('POST', '/trash/:id/restore', ({ p }) => {
  const item = find(db.trash, p[0])
  const data = item.payload as { project?: Db['projects'][number]; tasks?: MockTask[]; files?: T.FileNode[]; event?: T.CalendarEvent }
  if (item.type === 'task' && data.tasks && !db.projects.some((x) => x.id === data.tasks![0].projectId)) fail('Restore the parent project first.', 409)
  if (data.project) db.projects.push(data.project)
  if (data.tasks) db.tasks.push(...data.tasks)
  if (data.event) db.events.push(data.event)
  if (data.files) {
    const restoring = new Set(data.files.map((f) => f.id))
    db.files.push(...data.files.map((f) =>
      f.parentId && !restoring.has(f.parentId) && !db.files.some((x) => x.id === f.parentId) ? { ...f, parentId: null } : f))
  }
  db.trash = without(db.trash, p[0])
})
on('DELETE', '/trash/:id', ({ p }) => { db.trash = without(db.trash, p[0]) })

/** Whether the mock answers this method and path at all. Used by the mock-parity tests. */
export const hasMockRoute = (method: string, path: string) =>
  routes.some(([m, pattern]) => m === method && pattern.test(path.split('?')[0] ?? ''))

export async function handleMock(method: string, url: string, body?: unknown): Promise<unknown> {
  const [path, query] = url.split('?')
  await new Promise((r) => setTimeout(r, method === 'GET' ? 280 + Math.random() * 320 : 220))
  for (const [m, pattern, handler] of routes) {
    const match = m === method && path.match(pattern)
    if (!match) continue
    const result = handler({ p: match.slice(1), q: new URLSearchParams(query), body })
    if (method !== 'GET') save()
    // Clone so callers can never mutate the "server" state by reference.
    return result instanceof Blob || result === undefined ? result : structuredClone(result)
  }
  throw new ApiError(404, `No mock route for ${method} ${path}`)
}
