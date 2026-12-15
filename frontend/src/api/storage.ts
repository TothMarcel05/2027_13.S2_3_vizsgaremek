/**
 * Module 4: storage and trash. The screens see one shape; `storageApi.ts` talks to the .NET backend
 * and `storageMock.ts` to the demo mock.
 */
import { USE_MOCK } from './client'
import { apiStorageFeatures, apiStorageService, apiTrashService } from './storageApi'
import { mockStorageFeatures, mockStorageService, mockTrashService } from './storageMock'
import type { FileNode, ID, TrashItem } from './types'

/** What the signed-in user's role allows on one workspace's drive. On their own files and folders they may do everything regardless. */
export interface StorageAccess {
  read: boolean
  /** Creating folders, uploading and renaming. */
  write: boolean
  remove: boolean
  share: boolean
  /** Reading the trash and restoring from it. */
  trash: boolean
}

/** What the connected source can do at all, whoever is signed in. */
export interface StorageFeatures {
  /** Deleting one trash item permanently. */
  purge: boolean
}

/** A role an item can be restricted to. */
export interface StorageRole {
  id: ID
  name: string
}

export interface StorageQuota {
  used: number
  limit: number
}

export interface StorageService {
  /** The whole drive; folders are put together from `parentId`. */
  list: (workspaceId: ID) => Promise<FileNode[]>
  quota: (workspaceId: ID) => Promise<StorageQuota>
  access: (workspaceId: ID) => Promise<StorageAccess>
  /** The roles an item can be restricted to. Needs `share`. */
  roles: (workspaceId: ID) => Promise<StorageRole[]>
  /** An empty `roleIds` leaves the folder visible to every member. */
  createFolder: (workspaceId: ID, name: string, parentId: ID | null, roleIds: ID[]) => Promise<void>
  upload: (workspaceId: ID, file: File, parentId: ID | null, roleIds: ID[]) => Promise<void>
  /** Uploads a file attached to a task. A null folder means the project's own folder. */
  uploadToTask: (workspaceId: ID, file: File, taskId: ID, parentId: ID | null) => Promise<void>
  /** The files attached to a task. */
  taskFiles: (workspaceId: ID, taskId: ID) => Promise<FileNode[]>
  /** Attaches an existing project file to a task; null detaches it. */
  setTask: (workspaceId: ID, id: ID, taskId: ID | null) => Promise<void>
  rename: (workspaceId: ID, id: ID, name: string) => Promise<void>
  /** Puts an item into another folder; null is the top level. */
  move: (workspaceId: ID, id: ID, parentId: ID | null) => Promise<void>
  /** Replaces who can see an item. Empty: every member with `storage.read`. Needs `share`. */
  setRoles: (workspaceId: ID, id: ID, roleIds: ID[]) => Promise<void>
  /** A project's folder inside `Projektek`, created on first use. */
  projectFolder: (workspaceId: ID, projectId: ID) => Promise<FileNode>
  /** Soft delete. */
  remove: (workspaceId: ID, id: ID) => Promise<void>
  download: (workspaceId: ID, id: ID) => Promise<Blob>
}

export interface TrashService {
  list: (workspaceId: ID) => Promise<TrashItem[]>
  restore: (workspaceId: ID, item: TrashItem) => Promise<void>
  /** Needs `features.purge`. */
  purge: (id: ID) => Promise<void>
}

export const storageService: StorageService = USE_MOCK ? mockStorageService : apiStorageService
export const trashService: TrashService = USE_MOCK ? mockTrashService : apiTrashService
export const storageFeatures: StorageFeatures = USE_MOCK ? mockStorageFeatures : apiStorageFeatures

export interface FetchedFile {
  blob: Blob
  mimeType: string
  size: number
}

/**
 * A file's bytes for previewing. The real API call carries the workspace token, so the result goes
 * into `URL.createObjectURL`, never a bare API URL. Callers revoke the object URL they make.
 * In mock mode a file with no real content gets a sample made for its extension.
 */
export async function fetchFileBlob(workspaceId: ID, node: { id: ID; name: string; mime?: string }): Promise<FetchedFile> {
  let blob = await storageService.download(workspaceId, node.id)
  if (USE_MOCK && blob.type === 'text/plain' && blob.size < 300 && (await blob.text()).startsWith('Demo placeholder')) {
    blob = await (await import('./sampleFiles')).makeSampleBlob(node.name)
  }
  return { blob, mimeType: blob.type || node.mime || 'application/octet-stream', size: blob.size }
}

/** The server's limit for uploaded file names; folders and renames keep to it too. */
export const MAX_NAME_LENGTH = 200

export const storageKeys = {
  files: (id: ID) => ['files', id] as const,
  quota: (id: ID) => ['files', id, 'quota'] as const,
  access: (id: ID) => ['files', id, 'access'] as const,
  roles: (id: ID) => ['files', id, 'roles'] as const,
  trash: (id: ID) => ['trash', id] as const,
  projectFolder: (id: ID, projectId: ID) => ['files', id, 'project-folder', projectId] as const,
  taskFiles: (id: ID, taskId: ID) => ['files', id, 'task', taskId] as const,
}
