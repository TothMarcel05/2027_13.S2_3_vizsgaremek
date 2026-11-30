/**
 * Module 4: storage and trash. The screens see one shape; `storageApi.ts` talks to the .NET backend
 * and `storageMock.ts` to the demo mock.
 */
import { USE_MOCK } from './client'
import { apiStorageFeatures, apiStorageService, apiTrashService } from './storageApi'
import { mockStorageFeatures, mockStorageService, mockTrashService } from './storageMock'
import type { FileNode, ID, Share, TrashItem } from './types'

/** What the signed-in user may do with one workspace's drive. */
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
  /** Per-person sharing. */
  sharing: boolean
  /** Changing the labels of an existing item. */
  editTags: boolean
  /** Setting labels while uploading. */
  uploadTags: boolean
  /** Deleting one trash item permanently. */
  purge: boolean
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
  createFolder: (workspaceId: ID, name: string, parentId: ID | null) => Promise<void>
  upload: (workspaceId: ID, file: File, parentId: ID | null, tags: string[]) => Promise<void>
  rename: (workspaceId: ID, id: ID, name: string) => Promise<void>
  /** Needs `features.editTags`. */
  setTags: (id: ID, tags: string[]) => Promise<void>
  /** Needs `features.sharing`. */
  share: (id: ID, shares: Share[]) => Promise<void>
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

/** storage_node_label.label */
export const MAX_LABEL_LENGTH = 100
/** The server's limit for uploaded file names; folders and renames keep to it too. */
export const MAX_NAME_LENGTH = 200

/**
 * Splits comma-separated labels. The database compares them without case, and a repeated label
 * would break the upload, so they are lowercased and de-duplicated.
 */
export const parseTags = (value: string) =>
  [...new Set(value.split(',').map((tag) => tag.trim().toLowerCase().slice(0, MAX_LABEL_LENGTH)).filter(Boolean))]

export const storageKeys = {
  files: (id: ID) => ['files', id] as const,
  quota: (id: ID) => ['files', id, 'quota'] as const,
  access: (id: ID) => ['files', id, 'access'] as const,
  trash: (id: ID) => ['trash', id] as const,
}
