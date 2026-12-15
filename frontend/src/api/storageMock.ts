/** Demo-mode stand-in for Module 4, built on the in-browser mock's routes. Everything is allowed. */
import { http } from './client'
import { assertUploadSize } from './uploadLimit'
import type { FileNode, TrashItem, Workspace } from './types'
import type { StorageFeatures, StorageRole, StorageService, TrashService } from './storage'

export const mockStorageFeatures: StorageFeatures = {
  purge: true,
}

export const mockStorageService: StorageService = {
  list: (workspaceId) => http.get<FileNode[]>(`/workspaces/${workspaceId}/files`),

  async quota(workspaceId) {
    const workspace = (await http.get<Workspace[]>('/workspaces')).find((w) => w.id === workspaceId)
    return { used: workspace?.storageUsed ?? 0, limit: workspace?.storageLimit ?? 0 }
  },

  access: async () => ({ read: true, write: true, remove: true, share: true, trash: true }),

  roles: (workspaceId) => http.get<StorageRole[]>(`/workspaces/${workspaceId}/file-roles`),

  async createFolder(workspaceId, name, parentId, roleIds) {
    await http.post(`/workspaces/${workspaceId}/folders`, { name, parentId, roleIds })
  },

  async upload(workspaceId, file, parentId, roleIds) {
    assertUploadSize(file)
    await http.post(`/workspaces/${workspaceId}/files`, { file, parentId, roleIds })
  },

  async uploadToTask(workspaceId, file, taskId, parentId) {
    assertUploadSize(file)
    await http.post(`/workspaces/${workspaceId}/files`, { file, parentId, roleIds: [], taskId })
  },
  taskFiles: (_workspaceId, taskId) => http.get<FileNode[]>(`/tasks/${taskId}/files`),
  async setTask(_workspaceId, id, taskId) { await http.patch(`/files/${id}`, { taskId }) },

  async rename(_workspaceId, id, name) { await http.patch(`/files/${id}`, { name }) },
  async move(_workspaceId, id, parentId) { await http.patch(`/files/${id}`, { parentId }) },
  async setRoles(_workspaceId, id, roleIds) { await http.put(`/files/${id}/roles`, { roleIds }) },
  projectFolder: (_workspaceId, projectId) => http.get<FileNode>(`/projects/${projectId}/folder`),
  remove: (_workspaceId, id) => http.delete<void>(`/files/${id}`),
  download: (_workspaceId, id) => http.blob(`/files/${id}/download`),
}

export const mockTrashService: TrashService = {
  list: (workspaceId) => http.get<TrashItem[]>(`/workspaces/${workspaceId}/trash`),
  restore: (_workspaceId, item) => http.post<void>(`/trash/${item.id}/restore`),
  purge: (id) => http.delete<void>(`/trash/${id}`),
}
