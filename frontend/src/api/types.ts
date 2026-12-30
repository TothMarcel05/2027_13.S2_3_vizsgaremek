export type ID = string

/** The four default roles, or the id of a custom role created in the workspace (mock mode). */
export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer' | (string & {})
export type SystemRole = 'super_admin' | 'support' | 'user'
export type TwoFactorMethod = 'totp' | 'email' | null

export interface User {
  id: ID
  name: string
  email: string
  title: string
  bio: string
  hue: number
  /** Profile picture address; initials are shown when it is empty or fails to load. */
  avatarUrl?: string | null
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
  /** Five uppercase letters or digits, shown beside the colour dot. */
  code: string
  /** `#RRGGBB`, the colour of the dot. */
  color: string
  /** Derived from the id; tints the project tile and progress bar. */
  hue: number
}

/** `GET /api/projects/{id}`, which names neither the project nor its workspace. */
export interface ProjectDetails extends Omit<Project, 'workspaceId'> {
  ownerId: ID | null
}

export interface ProjectInput {
  name: string
  code: string
  color: string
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
  /** Grows with every change; the server rejects a save built on an older one. */
  version: number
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
  code: string
  color: string
}

export interface ProjectDataDto {
  projectName: string
  description: string | null
  status: number
  deadline: string | null
  ownerId: string | null
  createdAt: string | null
  updatedAt: string | null
  code: string
  color: string
}

export interface CreateProjectDto {
  name: string
  description: string | null
  deadline: string | null
  ownerId: string | null
  code: string
  color: string
}

export interface UpdateProjectDto {
  name: string
  description: string | null
  status: number
  deadline: string | null
  code: string
  color: string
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
  version: number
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
  /** The version the rest of the body was built from; a newer one on the server gives 409. */
  expectedVersion: number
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

/* ---------- Module 5: chat ---------- */

/** chat_room.type: 1 = direct, 2 = group, 3 = project_channel */
export type ChatRoomKind = 'direct' | 'group' | 'project_channel'

export interface ChatRoomMember {
  userId: ID
  name: string
  avatarUrl: string | null
  bio?: string | null
}

export interface ChatAttachment {
  id: ID
  /** An http(s) link, or the API path of a storage file. */
  fileUrl: string
  fileName: string
  /** Set for files from Storage; the backend clears it if the file is removed for good. */
  storageNodeId: ID | null
}

export interface ChatMessage {
  id: ID
  roomId: ID
  /** Null once the sender's account is removed. */
  senderId: ID | null
  senderName: string | null
  senderAvatarUrl?: string | null
  text: string
  /** The message this one replies to. It may have been deleted since. */
  parentId: ID | null
  createdAt: string
  attachments: ChatAttachment[]
  /** The sender is a system administrator. */
  isSystemAdmin: boolean
}

export interface ChatRoom {
  id: ID
  workspaceId: ID
  /** A `project_channel` without a project is a workspace-wide channel. */
  projectId: ID | null
  /** The linked project's visual identifier; both are null without a project. */
  projectCode: string | null
  projectColor: string | null
  /** For direct rooms the stored name is the invited person's, so screens use `members`. */
  name: string
  kind: ChatRoomKind
  isPrivate: boolean
  createdAt: string | null
  lastMessage: ChatMessage | null
  members: ChatRoomMember[]
  /** The signed-in user turned this room's notifications off. */
  isMuted: boolean
}

/** `GET /chat/unread`: everything unread in the rooms the user belongs to, across workspaces. */
export interface ChatUnreadSummary {
  totalCount: number
  rooms: { roomId: ID; unreadCount: number }[]
  /** The newest unread messages, latest first; the server caps the list. */
  messages: ChatUnreadMessage[]
}

export interface ChatUnreadMessage {
  messageId: ID
  roomId: ID
  workspaceId: ID
  roomType: number
  /** Null for a direct room, which the sender's name identifies. */
  roomName: string | null
  senderName: string | null
  senderAvatarUrl: string | null
  preview: string
  createdAt: string
}

export interface NewChatRoom {
  name: string
  kind: Exclude<ChatRoomKind, 'direct'>
  isPrivate: boolean
  projectId: ID | null
  memberIds: ID[]
}

export interface NewChatMessage {
  text: string
  parentId: ID | null
  attachments: { storageNodeId: ID; fileName: string }[]
}

/* DTOs, mirroring DTOs/Chat/ChatDtos.cs (camelCase). */

export interface ChatMessageAttachmentDto {
  id: string
  fileUrl: string
  fileName: string
  storageNodeId: string | null
}

export interface ChatMessageDto {
  id: string
  roomId: string
  senderId: string | null
  senderName: string | null
  senderAvatarUrl: string | null
  messageText: string
  parentId: string | null
  createdAt: string | null
  attachments: ChatMessageAttachmentDto[]
  isSystemAdmin: boolean
}

export interface ChatRoomMemberDto {
  userId: string
  name: string
  avatarUrl: string | null
  bio?: string | null
}

export interface ChatRoomDto {
  id: string
  workspaceId: string
  projectId: string | null
  name: string | null
  type: number
  isPrivate: boolean
  createdBy: string | null
  createdAt: string | null
  lastMessage: ChatMessageDto | null
  members: ChatRoomMemberDto[]
  projectCode: string | null
  projectColor: string | null
  isMuted?: boolean
}

export interface CreateChatRoomDto {
  workspaceId: string
  name: string | null
  type: number
  isPrivate: boolean
  projectId: string | null
  /** The creator is added by the server. */
  memberUserIds: string[]
}

export interface SendMessageDto {
  roomId: string
  messageText: string
  parentId: string | null
  /** The server ignores `id`, and replaces the name and URL of storage files with its own. */
  attachments: { fileUrl: string; fileName: string; storageNodeId: string }[]
}

/** The `MessageDeleted` event on `/hubs/chat`. */
export interface MessageDeletedEvent {
  roomId: string
  messageId: string
}

/** The `RoomCreated` event on `/hubs/chat`. */
export interface RoomCreatedEvent {
  roomId: string
  workspaceId: string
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
  /** Set by the backend only. */
  allDay?: boolean
  /** Set by the backend only. */
  createdBy?: ID | null
}

export interface FileNode {
  id: ID
  workspaceId: ID
  parentId: ID | null
  kind: 'folder' | 'file'
  name: string
  size: number
  mime: string
  /** Roles allowed to see this item. Empty: every member with storage access. */
  roleIds: ID[]
  /** Set on a project's own folder inside `Projektek`. */
  projectId: ID | null
  /** The `Projektek` root and project folders can't be renamed or deleted. */
  isProtected: boolean
  /** The backend's node list doesn't name an owner. */
  ownerId: ID | null
  /** The backend only sends the creation time. */
  updatedAt: string | null
  /** The task this file is attached to, if any. */
  taskId?: ID | null
}

export interface Notification {
  id: ID
  title: string
  body: string
  type: 'task' | 'mention' | 'invite' | 'file' | 'system' | 'broadcast' | 'deadline' | 'chat' | 'role'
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

/* ---------- Module 7: admin (AdminController) ---------- */

export interface TaskStatusCountDto { status: number; count: number }
export interface ProjectStatusCountDto { status: number; count: number }

/** `GET /admin/stats` */
export interface SystemOverviewStatsDto {
  totalUsers: number
  activeUsers: number
  totalWorkspaces: number
  totalProjects: number
  totalTasks: number
  suspendedUsers: number
  systemAdmins: number
  newUsersLast7Days: number
  newUsersLast30Days: number
  activeSessions: number
  totalChatMessages: number
  totalFiles: number
  totalStorageBytes: number
  tasksByStatus: TaskStatusCountDto[]
  projectsByStatus: ProjectStatusCountDto[]
}

/** `GET /admin/sessions` item. */
export interface AdminSession {
  sessionId: ID
  userId: ID
  userName: string
  userEmail: string
  deviceInfo: string | null
  ipAddress: string | null
  isRevoked: boolean
  isExpired: boolean
  isCurrent: boolean
  expiresAt: string
  createdAt: string | null
  updatedAt: string | null
}

export interface AdminSessionPage {
  items: AdminSession[]
  totalCount: number
  page: number
  pageSize: number
}

export type LogLevel = 'VRB' | 'DBG' | 'INF' | 'WRN' | 'ERR' | 'FTL'

export interface LogEntry {
  timestamp: string | null
  level: LogLevel | (string & {})
  category: string
  message: string
}

export interface LogFile { name: string; sizeBytes: number; lastWriteUtc: string }

/** `GET /admin/logs` */
export interface LogView {
  file: string
  files: LogFile[]
  totalEntries: number
  matchedEntries: number
  truncated: boolean
  entries: LogEntry[]
}

/** One global role with its permission codes (`GET /api/roles`). */
export interface GlobalRoleRow { id: ID; name: string; permissions: string[] }
