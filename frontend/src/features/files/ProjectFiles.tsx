import { useQuery } from '@tanstack/react-query'
import { storageKeys, storageService } from '../../api/storage'
import { useWorkspace } from '../../lib/data'
import { ErrorState, SkeletonGrid } from '../../components/ui/core'
import { FileBrowser } from './Files'

/** The workspace's `Projektek` root folder; the backend creates it and names it this. */
const PROJECT_ROOT_NAME = 'Projektek'

/** A project's own folder inside `Projektek`, opened as a file browser that can't leave it. */
export function ProjectFiles({ projectId }: { projectId: string }) {
  const { workspace } = useWorkspace()
  const folder = useQuery({
    queryKey: storageKeys.projectFolder(workspace.id, projectId),
    queryFn: () => storageService.projectFolder(workspace.id, projectId),
    retry: false,
  })

  if (folder.isError) return <div className="card"><ErrorState error={folder.error} retry={() => void folder.refetch()} /></div>
  if (!folder.data) return <SkeletonGrid count={4} className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4" />
  return <FileBrowser key={folder.data.id} rootId={folder.data.id} rootPath={PROJECT_ROOT_NAME} embedded />
}
