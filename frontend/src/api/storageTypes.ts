/**
 * Mirrors backend/Okligon-backend/DTOs/Storage/StorageDtos.cs and DTOs/SoftDelete/SoftDeleteDtos.cs,
 * as serialised by ASP.NET Core (camelCase).
 */

/** storage_node.type */
export const NODE_TYPE = { folder: 1, file: 2 } as const

export interface StorageNodeResponseDto {
  id: string
  workspaceId: string
  /** Null for system folders, which belong to nobody. */
  ownerId?: string | null
  name: string
  type: number
  mimeType: string | null
  sizeBytes: number | null
  createdAt: string | null
  parentId: string | null
  /** Roles that may see the node; empty means every member with `storage.read`. */
  roleIds: string[]
  projectId: string | null
  isProtected: boolean
  /** The task the file is attached to. */
  taskId?: string | null
}

/** `PUT /storage/nodes/{id}/task`; a null `taskId` detaches the file. */
export interface SetNodeTaskDto {
  taskId: string | null
}

/** `GET /storage/roles` */
export interface StorageRoleDto {
  id: string
  name: string
}

/** The body of `PUT /storage/nodes/{id}/roles`. */
export interface SetNodeRolesDto {
  roleIds: string[]
}

export interface CreateFolderDto {
  workspaceId: string
  projectId: string | null
  parentId: string | null
  folderName: string
  roleIds?: string[]
}

/** The body of `PUT /storage/nodes/change-data` (named `GetNodesRequestDto` in C#). It only renames. */
export interface ChangeNodeDataDto {
  workspaceId: string
  nodeId: string
  name: string
}

export interface DeletedItemDto {
  entityName: 'StorageNode' | 'Project' | 'Workspace'
  entityId: string
  deletedAt: string
  retentionExpiresAt: string
  canRestore: boolean
  name: string
  /** Only for storage nodes. */
  nodeType: number | null
  workspaceId: string
}

export interface RestoreRequestDto {
  entityName: DeletedItemDto['entityName']
  entityId: string
}

/** `GET /workspaces/{id}/storage` */
export interface WorkspaceStorageUsageResponseDto {
  workspaceId: string
  workspaceName: string
  storageUsed: number
}
