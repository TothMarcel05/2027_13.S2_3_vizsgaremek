export type ID = string

export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer'
export type SystemRole = 'super_admin' | 'support' | 'user'
export type TwoFactorMethod = 'totp' | 'email' | null

export interface User {
  id: ID
  name: string
  email: string
  title: string
  bio: string
  hue: number
  systemRole: SystemRole
  active: boolean
  twoFactor: TwoFactorMethod
  createdAt: string
  lastSeen: string
}

export interface Session {
  id: ID
  device: string
  location: string
  lastActive: string
  current: boolean
}

export interface Workspace {
  id: ID
  name: string
  plan: string
  hue: number
  ownerId: ID
  storageUsed: number
  storageLimit: number
}

export interface Member {
  userId: ID
  role: WorkspaceRole
  joinedAt: string
  user: User
}

export interface Invitation {
  id: ID
  kind: 'workspace' | 'project'
  targetName: string
  workspaceId: ID
  email: string
  role: WorkspaceRole
  invitedBy: string
  sentAt: string
  direction: 'incoming' | 'outgoing'
}

/* ---------- Module 3: projects & tasks ---------- */

/** project.status: 1 = planned, 2 = active, 3 = on_hold, 4 = completed, 5 = archived */
export type ProjectStatus = 'planned' | 'active' | 'on_hold' | 'completed' | 'archived'

export interface Project {
  id: ID
  workspaceId: ID
  name: string
  description: string
  status: ProjectStatus
  /** `yyyy-mm-dd` (`DateOnly`). */
  deadline: string | null
  /** The backend stores no colour, so it is derived from the id. */
  hue: number
}

/** `GET /api/projects/{id}`, which names neither the project nor its workspace. */
export interface ProjectDetails extends Omit<Project, 'workspaceId'> {
  ownerId: ID | null
}

export interface ProjectInput {
  name: string
  description: string
  deadline: string | null
}

export type ProjectPatch = Partial<ProjectInput & { status: ProjectStatus }>

/** project_task.status: 1 = planning, 2 = on_going, 3 = ready */
export type TaskStatus = 'planning' | 'in_progress' | 'ready'
/** project_task.priority: 1 = low, 2 = medium, 3 = high, 4 = urgent */
export type Priority = 'low' | 'medium' | 'high' | 'urgent'

export interface Task {
  id: ID
  projectId: ID
  title: string
  description: string
  status: TaskStatus
  priority: Priority
  /** `yyyy-mm-dd` (`DateOnly`). */
  dueDate: string | null
  /** The backend has one field for both: reserving a task assigns it to you. */
  assigneeId: ID | null
  /** The role the task is restricted to; null means everyone on the project. */
  assigneeRoleId: ID | null
  createdAt: string | null
}

/** A role a task can be restricted to. */
export interface TaskRole {
  id: ID
  name: string
  /** How many members hold it in the project. */
  memberCount: number
}

export interface TaskInput {
  title: string
  description: string
  priority: Priority
  dueDate: string | null
  assigneeId: ID | null
  assigneeRoleId: ID | null
}

export type TaskPatch = Partial<TaskInput & { status: TaskStatus }>

/** What the token from `POST /workspaces/{id}/switch` grants. */
export interface ProjectAccess {
  isSystemAdmin: boolean
  /** Workspace-wide permission codes. */
  permissions: string[]
  /** One entry per project the user is a member of, even when its role grants nothing. */
  projectPermissions: Record<ID, string[]>
}

/* DTOs, mirroring DTOs/Project/ProjectDtos.cs and DTOs/Workspace/WorkspaceDtos.cs (camelCase). */

export interface WorkspaceProjectResponseDto {
  workspaceId: string
  projectId: string
  projectName: string
  status: number
  description: string | null
  deadline: string | null
}

export interface ProjectDataDto {
  projectName: string
  description: string | null
  status: number
  deadline: string | null
  ownerId: string | null
  createdAt: string | null
  updatedAt: string | null
}

export interface CreateProjectDto {
  name: string
  description: string | null
  deadline: string | null
  ownerId: string | null
}

export interface UpdateProjectDto {
  name: string
  description: string | null
  status: number
  deadline: string | null
}

/** `ProjectTaskListDto` and `ProjectTaskResponseDto` have the same fields. */
export interface ProjectTaskDto {
  id: string
  projectId: string
  title: string
  description: string | null
  priority: number
  status: number
  dueDate: string | null
  assigneeUserId: string | null
  createdAt: string | null
  assigneeRoleId: string | null
}

/** `GET /api/projects/{projectId}/roles` */
export interface ProjectRoleDto {
  id: string
  name: string
  memberCount: number
}

export interface CreateTaskRequestDto {
  title: string
  description: string | null
  priority: number
  dueDate: string | null
  assigneeId: string | null
  assigneeRoleId: string | null
}

/** Replaces every field, so it is always built from the task's current state. */
export interface UpdateTaskDto {
  title: string
  description: string | null
  priority: number
  status: number
  dueDate: string | null
  assigneeUserId: string | null
  /** Leaving it out removes the restriction. */
  assigneeRoleId: string | null
}

/** The body of `PUT /api/projects/task/{id}/status` (named `ProjectDtos` in C#). */
export interface UpdateTaskStatusDto {
  newStatus: number
}

export interface ReserveTaskDto {
  id: string
  projectId: string
  /** Required by the record; the server takes the assignee from the token. */
  assigneeId: string
}

export type ChannelKind = 'project_channel' | 'group' | 'direct'

export interface Channel {
  id: ID
  workspaceId: ID
  kind: ChannelKind
  name: string
  topic: string
  memberIds: ID[]
  unread: number
  lastMessage: string
  lastAt: string
}

export interface Attachment {
  name: string
  size: number
  type: string
  url?: string
}

export interface Message {
  id: ID
  channelId: ID
  authorId: ID
  body: string
  createdAt: string
  attachments: Attachment[]
}

export interface CalendarEvent {
  id: ID
  workspaceId: ID
  projectId: ID | null
  title: string
  description: string
  start: string
  end: string
  location: string
}

export type ShareRole = 'viewer' | 'commenter' | 'editor'

export interface Share {
  userId: ID
  role: ShareRole
}

export interface FileNode {
  id: ID
  workspaceId: ID
  parentId: ID | null
  kind: 'folder' | 'file'
  name: string
  size: number
  mime: string
  tags: string[]
  /** The backend's node list doesn't name an owner. */
  ownerId: ID | null
  /** The backend only sends the creation time. */
  updatedAt: string | null
  shares: Share[]
}

export interface Notification {
  id: ID
  title: string
  body: string
  type: 'task' | 'mention' | 'invite' | 'file' | 'system'
  createdAt: string
  read: boolean
  link: string
}

export interface TrashItem {
  id: ID
  workspaceId: ID
  type: 'project' | 'task' | 'file' | 'folder' | 'event' | 'workspace'
  name: string
  deletedAt: string
  /** The backend doesn't say who deleted an item. */
  deletedBy: ID | null
  /** When the backend stops allowing a restore. The mock leaves it out: 30 days after deletion. */
  expiresAt?: string
  canRestore?: boolean
}

export interface Permission {
  key: string
  label: string
  group: string
}

export interface Role {
  id: ID
  name: string
  description: string
  locked: boolean
  permissions: string[]
}

export interface Paged<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

/** The parts of the overview that still show sample data. */
export interface DashboardData {
  events: CalendarEvent[]
  storage: { used: number; limit: number; breakdown: { label: string; bytes: number }[] }
}
