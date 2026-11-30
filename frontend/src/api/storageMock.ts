/** Demo-mode stand-in for Module 4, built on the in-browser mock's routes. Everything is allowed. */
import { http } from './client'
import type { FileNode, TrashItem, Workspace } from './types'
import type { StorageFeatures, StorageService, TrashService } from './storage'

export const mockStorageFeatures: StorageFeatures = {
  sharing: true, editTags: true, uploadTags: false, purge: true,
}

export const mockStorageService: StorageService = {
  list: (workspaceId) => http.get<FileNode[]>(`/workspaces/${workspaceId}/files`),

  async quota(workspaceId) {
    const workspace = (await http.get<Workspace[]>('/workspaces')).find((w) => w.id === workspaceId)
    return { used: workspace?.storageUsed ?? 0, limit: workspace?.storageLimit ?? 0 }
  },

  access: async () => ({ read: true, write: true, remove: true, share: true, trash: true }),

  async createFolder(workspaceId, name, parentId) {
    await http.post(`/workspaces/${workspaceId}/folders`, { name, parentId })
  },

  async upload(workspaceId, file, parentId) {
    await http.post(`/workspaces/${workspaceId}/files`, { file, parentId })
  },

  async rename(_workspaceId, id, name) { await http.patch(`/files/${id}`, { name }) },
  async setTags(id, tags) { await http.patch(`/files/${id}`, { tags }) },
  async share(id, shares) { await http.put(`/files/${id}/shares`, { shares }) },
  remove: (_workspaceId, id) => http.delete<void>(`/files/${id}`),
  download: (_workspaceId, id) => http.blob(`/files/${id}/download`),
}

export const mockTrashService: TrashService = {
  list: (workspaceId) => http.get<TrashItem[]>(`/workspaces/${workspaceId}/trash`),
  restore: (_workspaceId, item) => http.post<void>(`/trash/${item.id}/restore`),
  purge: (id) => http.delete<void>(`/trash/${id}`),
}
