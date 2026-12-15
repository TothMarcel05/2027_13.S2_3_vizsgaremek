/** StorageController, plus the two quota reads on WorkspaceController. */
import { request, type RequestOptions } from './client'
import { ApiError } from './errors'
import { assertUploadSize } from './uploadLimit'
import { getWorkspaceToken, workspaceRequest } from './workspaceToken'
import { utc } from '../lib/utils'
import * as D from './storageTypes'
import type { WorkspaceDataResponseDto } from './workspaceTypes'
import type { FileNode, TrashItem } from './types'
import type { StorageFeatures, StorageService, TrashService } from './storage'
import { tr } from '../i18n'

/** Kestrel rejects request bodies over 30,000,000 bytes; the rest is left for the form fields. */
const MAX_UPLOAD_BYTES = 29_900_000
/** Longer than the client's default, for large uploads and downloads on slow connections. */
const TRANSFER_TIMEOUT = 5 * 60_000

const scoped = <T>(workspaceId: string, options: RequestOptions) => workspaceRequest<T>(workspaceId, options)

const toNode = (dto: D.StorageNodeResponseDto): FileNode => ({
  id: dto.id, workspaceId: dto.workspaceId, parentId: dto.parentId,
  kind: dto.type === D.NODE_TYPE.folder ? 'folder' : 'file',
  name: dto.name, size: dto.sizeBytes ?? 0, mime: dto.mimeType ?? '',
  roleIds: dto.roleIds ?? [], projectId: dto.projectId ?? null, isProtected: dto.isProtected ?? false,
  // The list only has the creation time.
  ownerId: dto.ownerId ?? null, updatedAt: dto.createdAt && utc(dto.createdAt), taskId: dto.taskId ?? null,
})

const unavailable = () => Promise.reject(new ApiError(0, tr('The server doesn’t support this yet.')))

/** No endpoint deletes one trash item for good. */
export const apiStorageFeatures: StorageFeatures = { purge: false }

export const apiStorageService: StorageService = {
  async list(workspaceId) {
    const rows = await scoped<D.StorageNodeResponseDto[]>(
      workspaceId, { method: 'GET', path: '/storage/nodes', query: { workspaceId } })
    return rows.map(toNode)
  },

  async quota(workspaceId) {
    const [workspace, usage] = await Promise.all([
      request<WorkspaceDataResponseDto>({ method: 'GET', path: `/workspaces/${workspaceId}` }),
      request<D.WorkspaceStorageUsageResponseDto>({ method: 'GET', path: `/workspaces/${workspaceId}/storage` }),
    ])
    return { used: usage.storageUsed, limit: workspace.storage }
  },

  async access(workspaceId) {
    const { permissions, isSystemAdmin } = await getWorkspaceToken(workspaceId, true)
    const can = (permission: string) => isSystemAdmin || permissions.includes(permission)
    return {
      read: can('storage.read'),
      write: can('storage.write'),
      remove: can('storage.delete'),
      share: can('storage.share'),
      trash: can('trash.manage'),
    }
  },

  async roles(workspaceId) {
    const rows = await scoped<D.StorageRoleDto[]>(workspaceId, { method: 'GET', path: '/storage/roles' })
    return rows.map((r) => ({ id: r.id, name: r.name }))
  },

  async createFolder(workspaceId, name, parentId, roleIds) {
    const body: D.CreateFolderDto = { workspaceId, projectId: null, parentId, folderName: name, roleIds }
    await scoped(workspaceId, { method: 'POST', path: '/storage/folders', body })
  },

  async upload(workspaceId, file, parentId, roleIds) {
    if (!file.size) throw new ApiError(0, tr('“{{name}}” is empty, so it can’t be uploaded.', { name: file.name }))
    assertUploadSize(file)
    if (file.size > MAX_UPLOAD_BYTES) throw new ApiError(0, tr('“{{name}}” is too large. The limit is about 29 MB.', { name: file.name }))
    const body = new FormData()
    body.append('WorkspaceId', workspaceId)
    if (parentId) body.append('ParentId', parentId)
    roleIds.forEach((roleId) => body.append('RoleIds', roleId))
    body.append('File', file, file.name)
    await scoped(workspaceId, { method: 'POST', path: '/storage/upload', body, timeout: TRANSFER_TIMEOUT })
  },

  async uploadToTask(workspaceId, file, taskId, parentId) {
    if (!file.size) throw new ApiError(0, tr('“{{name}}” is empty, so it can’t be uploaded.', { name: file.name }))
    assertUploadSize(file)
    if (file.size > MAX_UPLOAD_BYTES) throw new ApiError(0, tr('“{{name}}” is too large. The limit is about 29 MB.', { name: file.name }))
    const body = new FormData()
    body.append('WorkspaceId', workspaceId)
    body.append('TaskId', taskId)
    if (parentId) body.append('ParentId', parentId)
    body.append('File', file, file.name)
    await scoped(workspaceId, { method: 'POST', path: '/storage/upload', body, timeout: TRANSFER_TIMEOUT })
  },

  async taskFiles(workspaceId, taskId) {
    const rows = await scoped<D.StorageNodeResponseDto[]>(workspaceId, { method: 'GET', path: `/storage/tasks/${taskId}/files` })
    return rows.map(toNode)
  },

  async setTask(workspaceId, id, taskId) {
    const body: D.SetNodeTaskDto = { taskId }
    await scoped(workspaceId, { method: 'PUT', path: `/storage/nodes/${id}/task`, body })
  },

  async rename(workspaceId, id, name) {
    const body: D.ChangeNodeDataDto = { workspaceId, nodeId: id, name }
    await scoped(workspaceId, { method: 'PUT', path: '/storage/nodes/change-data', body })
  },

  async move(workspaceId, id, parentId) {
    await scoped(workspaceId, { method: 'PUT', path: `/storage/nodes/${id}/move`, body: { parentId } })
  },

  async setRoles(workspaceId, id, roleIds) {
    const body: D.SetNodeRolesDto = { roleIds }
    await scoped(workspaceId, { method: 'PUT', path: `/storage/nodes/${id}/roles`, body })
  },

  async projectFolder(workspaceId, projectId) {
    return toNode(await scoped<D.StorageNodeResponseDto>(workspaceId, { method: 'GET', path: `/storage/projects/${projectId}/folder` }))
  },

  remove: (workspaceId, id) => scoped<void>(workspaceId, { method: 'DELETE', path: `/storage/nodes/${id}` }),

  download: (workspaceId, id) => scoped<Blob>(
    workspaceId, { method: 'GET', path: `/storage/nodes/${id}/download`, blob: true, timeout: TRANSFER_TIMEOUT }),
}

const ENTITY_NAME: Partial<Record<TrashItem['type'], D.RestoreRequestDto['entityName']>> = {
  file: 'StorageNode', folder: 'StorageNode', project: 'Project', workspace: 'Workspace',
}

function toTrashType(dto: D.DeletedItemDto): TrashItem['type'] {
  if (dto.entityName === 'Project') return 'project'
  if (dto.entityName === 'Workspace') return 'workspace'
  return dto.nodeType === D.NODE_TYPE.folder ? 'folder' : 'file'
}

export const apiTrashService: TrashService = {
  async list(workspaceId) {
    const rows = await scoped<D.DeletedItemDto[]>(workspaceId, { method: 'GET', path: '/storage/trash' })
    return rows
      // The endpoint covers every workspace. A deleted workspace can't be opened, so each one lists it.
      .filter((i) => i.entityName === 'Workspace' || i.workspaceId === workspaceId)
      .map((i) => ({
        id: i.entityId, workspaceId: i.workspaceId, type: toTrashType(i), name: i.name,
        deletedAt: utc(i.deletedAt), deletedBy: null, expiresAt: utc(i.retentionExpiresAt), canRestore: i.canRestore,
      }))
  },

  async restore(workspaceId, item) {
    const entityName = ENTITY_NAME[item.type]
    if (!entityName) return unavailable()
    // Unlike `/storage/nodes/{id}/restore`, this one covers every type and enforces the 30 days.
    const body: D.RestoreRequestDto = { entityName, entityId: item.id }
    await scoped(workspaceId, { method: 'POST', path: '/storage/restore', body })
  },

  purge: unavailable,
}
