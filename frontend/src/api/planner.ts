/**
 * Module 6: calendar, notifications, incoming invitations and the dashboard overview. The screens
 * see one shape; the `api*` services talk to the .NET backend (CalendarController,
 * NotificationsController, InvitationController) and the `mock*` ones to the demo mock.
 */
import { request, USE_MOCK } from './client'
import { ApiError } from './errors'
import { getWorkspaceToken, workspaceRequest } from './workspaceToken'
import { projectApi, workspaceApi } from './services'
import { storageService } from './storage'
import { utc } from '../lib/utils'
import type { CalendarEvent, DashboardData, ID, Invitation, Notification } from './types'
import { tr } from '../i18n'

/* ---------- DTOs, mirroring DTOs/Calendar, DTOs/Notification and DTOs/Invitation (camelCase) ---------- */

interface DateDto {
  id: ID
  projectId: ID | null
  title: string
  description: string | null
  location: string | null
  startTime: string
  endTime: string
  isAllDay: boolean
  createdBy: ID | null
}

interface DateWriteDto {
  projectId: ID | null
  title: string
  description: string | null
  location: string | null
  startTime: string
  endTime: string
  isAllDay: boolean
}

interface NotificationResultDto { id: ID; content: string; isRead: boolean; createdAt: string | null }
interface PagedNotificationsDto { items: NotificationResultDto[]; totalCount: number }

interface InvitationResponseDto {
  id: ID
  type: number
  targetId: ID
  invitedEmail: string
  roleId: ID | null
  invitedBy: ID
  status: number
  token: string
  createdAt: string
}

interface InvitationDetailDto { targetName: string; invitedByName: string }

const INVITATION_PENDING = 1
const INVITATION_WORKSPACE = 1

/* ---------- Calendar ---------- */

export interface EventInput {
  title: string
  description: string
  location: string
  projectId: ID | null
  start: string
  end: string
}

export interface CalendarAccess {
  /** Whether the signed-in user may add, edit or delete events of this project. */
  canManage: (projectId: ID) => boolean
}

export interface CalendarService {
  /** Personal events plus those of the workspace's projects, in the given range. */
  list: (workspaceId: ID, from: string, to: string, projectId?: ID) => Promise<CalendarEvent[]>
  access: (workspaceId: ID) => Promise<CalendarAccess>
  create: (workspaceId: ID, input: EventInput) => Promise<void>
  update: (workspaceId: ID, id: ID, input: EventInput) => Promise<void>
  remove: (workspaceId: ID, id: ID) => Promise<void>
}

const TITLE_MIN = 3
const TITLE_MAX = 100
const LOCATION_MAX = 200

const toEvent = (workspaceId: ID, dto: DateDto): CalendarEvent => ({
  id: dto.id, workspaceId, projectId: dto.projectId, title: dto.title, description: dto.description ?? '',
  location: dto.location ?? '', start: utc(dto.startTime), end: utc(dto.endTime), allDay: dto.isAllDay, createdBy: dto.createdBy,
})

function validate(input: EventInput) {
  const title = input.title.trim()
  if (title.length < TITLE_MIN || title.length > TITLE_MAX)
    throw new ApiError(400, tr('The title must be {{TITLE_MIN}}–{{TITLE_MAX}} characters long.', { TITLE_MIN, TITLE_MAX }))
  if (input.location.length > LOCATION_MAX) throw new ApiError(400, tr('The location can be at most {{LOCATION_MAX}} characters.', { LOCATION_MAX }))
  if (!input.start || !input.end) throw new ApiError(400, tr('Choose when the event starts and ends.'))
  if (Date.parse(input.end) < Date.parse(input.start)) throw new ApiError(400, tr('The event can’t end before it starts.'))
  return title
}

const apiCalendarService: CalendarService = {
  async list(workspaceId, from, to, projectId) {
    const query = { start: from, end: to, projectId }
    const [rows, projects] = await Promise.all([
      request<DateDto[]>({ method: 'GET', path: '/calendar', query }),
      projectId ? Promise.resolve(null) : projectApi.list(workspaceId),
    ])
    // The endpoint spans every workspace; keep personal events and this workspace's project events.
    const inWorkspace = projects && new Set(projects.map((p) => p.id))
    return rows
      .filter((e) => !inWorkspace || e.projectId === null || inWorkspace.has(e.projectId))
      .map((e) => toEvent(workspaceId, e))
      .sort((a, b) => a.start.localeCompare(b.start))
  },

  async access(workspaceId) {
    const { permissions, projectPermissions, isSystemAdmin } = await getWorkspaceToken(workspaceId, true)
    const workspaceWide = isSystemAdmin || permissions.includes('calendar.manage')
    return { canManage: (projectId) => workspaceWide || !!projectPermissions[projectId.toLowerCase()]?.includes('calendar.manage') }
  },

  async create(workspaceId, input) {
    const title = validate(input)
    const body: DateWriteDto = {
      projectId: input.projectId, title, description: input.description || null, location: input.location || null,
      startTime: input.start, endTime: input.end, isAllDay: false,
    }
    await workspaceRequest(workspaceId, { method: 'POST', path: '/calendar', body })
  },

  // PUT replaces every field, so the all-day flag is read fresh rather than reset.
  async update(workspaceId, id, input) {
    const title = validate(input)
    const current = await request<DateDto>({ method: 'GET', path: `/calendar/${id}` })
    const body: DateWriteDto = {
      projectId: input.projectId, title, description: input.description || null, location: input.location || null,
      startTime: input.start, endTime: input.end, isAllDay: current.isAllDay,
    }
    await workspaceRequest(workspaceId, { method: 'PUT', path: `/calendar/${id}`, body })
  },

  // Permanent: the backend has no calendar trash.
  remove: (workspaceId, id) => workspaceRequest<void>(workspaceId, { method: 'DELETE', path: `/calendar/${id}` }),
}

const mockCalendarService: CalendarService = {
  list: (workspaceId, from, to, projectId) =>
    request<CalendarEvent[]>({ method: 'GET', path: `/workspaces/${workspaceId}/events`, query: { from, to, projectId } }),
  access: async () => ({ canManage: () => true }),
  async create(workspaceId, input) {
    await request({ method: 'POST', path: `/workspaces/${workspaceId}/events`, body: input })
  },
  async update(_workspaceId, id, input) {
    await request({ method: 'PATCH', path: `/events/${id}`, body: input })
  },
  remove: (_workspaceId, id) => request<void>({ method: 'DELETE', path: `/events/${id}` }),
}

export const calendarService: CalendarService = USE_MOCK ? mockCalendarService : apiCalendarService
/** What deleting an event does: the demo mock has a trash, the backend does not. */
export const eventDeleteNote = () => USE_MOCK ? tr('can be restored from the trash for 30 days.') : tr('will be deleted permanently.')
export const eventDeleteToast = () => USE_MOCK ? tr('Event moved to trash') : tr('Event deleted')

/* ---------- Notifications ---------- */

export interface NotificationFeed {
  items: Notification[]
  /** Server-side count, which also covers notifications beyond the page that was loaded. */
  unread: number
}

export interface NotificationService {
  list: () => Promise<NotificationFeed>
  markRead: (id: ID) => Promise<void>
  markAllRead: () => Promise<void>
  remove: (id: ID) => Promise<void>
}

/** The largest page `GET /notifications` accepts. */
const NOTIFICATION_LIMIT = 100

const apiNotificationService: NotificationService = {
  async list() {
    const [page, count] = await Promise.all([
      request<PagedNotificationsDto>({ method: 'GET', path: '/notifications', query: { page: 1, limit: NOTIFICATION_LIMIT } }),
      request<{ count: number }>({ method: 'GET', path: '/notifications/unread-count' }),
    ])
    const items = page.items.map((n): Notification => ({
      id: n.id, title: n.content, body: '', type: 'system',
      createdAt: n.createdAt ? utc(n.createdAt) : new Date().toISOString(), read: n.isRead, link: '/',
    }))
    return { items, unread: count.count }
  },
  async markRead(id) { await request({ method: 'PUT', path: `/notifications/${id}/read` }) },
  async markAllRead() { await request({ method: 'PUT', path: '/notifications/read-all' }) },
  remove: (id) => request<void>({ method: 'DELETE', path: `/notifications/${id}` }),
}

const mockNotificationService: NotificationService = {
  async list() {
    const items = await request<Notification[]>({ method: 'GET', path: '/notifications' })
    return { items, unread: items.filter((n) => !n.read).length }
  },
  markRead: (id) => request<void>({ method: 'POST', path: `/notifications/${id}/read` }),
  markAllRead: () => request<void>({ method: 'POST', path: '/notifications/read-all' }),
  remove: (id) => request<void>({ method: 'DELETE', path: `/notifications/${id}` }),
}

export const notificationService: NotificationService = USE_MOCK ? mockNotificationService : apiNotificationService

/* ---------- Incoming invitations ---------- */

export interface IncomingInvitation {
  id: ID
  /** The backend answers by token, not by id. */
  token: string
  kind: 'workspace' | 'project'
  targetName: string
  invitedBy: string
  /** Only the demo mock names the role. */
  role: string | null
  sentAt: string
}

export interface InvitationInboxService {
  list: () => Promise<IncomingInvitation[]>
  respond: (invitation: IncomingInvitation, accept: boolean) => Promise<void>
}

const apiInvitationInbox: InvitationInboxService = {
  async list() {
    const rows = (await request<InvitationResponseDto[]>({ method: 'GET', path: '/invitations/my' }))
      .filter((i) => i.status === INVITATION_PENDING)
    // The list names no workspace or sender; the public preview by token does.
    return Promise.all(rows.map(async (i): Promise<IncomingInvitation> => {
      const detail = await request<InvitationDetailDto>({ method: 'GET', path: `/invitations/token/${i.token}`, anonymous: true })
      return {
        id: i.id, token: i.token, kind: i.type === INVITATION_WORKSPACE ? 'workspace' : 'project',
        targetName: detail.targetName, invitedBy: detail.invitedByName, role: null, sentAt: utc(i.createdAt),
      }
    }))
  },
  async respond(invitation, accept) {
    await request({ method: 'POST', path: `/invitations/${accept ? 'accept' : 'refuse'}/${invitation.token}` })
  },
}

const mockInvitationInbox: InvitationInboxService = {
  async list() {
    const rows = await workspaceApi.myInvitations()
    return rows.map((i: Invitation) => ({
      id: i.id, token: i.id, kind: i.kind, targetName: i.targetName, invitedBy: i.invitedBy, role: i.role, sentAt: i.sentAt,
    }))
  },
  respond: (invitation, accept) => workspaceApi.respondInvitation(invitation.id, accept),
}

export const invitationInbox: InvitationInboxService = USE_MOCK ? mockInvitationInbox : apiInvitationInbox

/* ---------- Dashboard ---------- */

export interface DashboardService {
  /** Upcoming events and storage use of one workspace. */
  get: (workspaceId: ID) => Promise<DashboardData>
}

const UPCOMING_DAYS = 60
const UPCOMING_COUNT = 5

const kindOf = (mime: string) =>
  mime.startsWith('image/') ? 'Images'
    : mime.startsWith('video/') || mime.startsWith('audio/') ? 'Media'
      : mime.startsWith('text/') || mime.includes('pdf') || mime.includes('document') || mime.includes('sheet') ? 'Documents'
        : 'Other'

const apiDashboardService: DashboardService = {
  async get(workspaceId) {
    const now = new Date()
    const until = new Date(now.getTime() + UPCOMING_DAYS * 86_400_000)
    const [events, quota, files] = await Promise.all([
      apiCalendarService.list(workspaceId, now.toISOString(), until.toISOString()),
      storageService.quota(workspaceId),
      // The type breakdown is a nicety; the drive may be unreadable for this role.
      storageService.list(workspaceId).catch(() => []),
    ])
    const bytes = new Map<string, number>()
    files.filter((f) => f.kind === 'file').forEach((f) => bytes.set(kindOf(f.mime), (bytes.get(kindOf(f.mime)) ?? 0) + f.size))
    return {
      events: events.filter((e) => Date.parse(e.end) >= now.getTime()).slice(0, UPCOMING_COUNT),
      storage: {
        used: quota.used, limit: quota.limit,
        breakdown: [...bytes].map(([label, size]) => ({ label, bytes: size })).sort((a, b) => b.bytes - a.bytes),
      },
    }
  },
}

export const dashboardService: DashboardService = USE_MOCK ? { get: workspaceApi.dashboard } : apiDashboardService
