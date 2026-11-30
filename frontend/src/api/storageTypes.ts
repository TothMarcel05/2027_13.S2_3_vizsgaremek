/**
 * Mirrors backend/PROTOTYPE-backend/DTOs/Storage/StorageDtos.cs and DTOs/SoftDelete/SoftDeleteDtos.cs,
 * as serialised by ASP.NET Core (camelCase).
 */

/** storage_node.type */
export const NODE_TYPE = { folder: 1, file: 2 } as const

export interface StorageNodeResponseDto {
  id: string
  workspaceId: string
  name: string
  type: number
  mimeType: string | null
  sizeBytes: number | null
  createdAt: string | null
  labels: string[]
  parentId: string | null
}

export interface CreateFolderDto {
  workspaceId: string
  projectId: string | null
  parentId: string | null
  folderName: string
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
