/** Files in chat: the cards under a message and the picker over the workspace's Storage. */
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Check, Download, ExternalLink, Eye, FileText, Folder, Search } from 'lucide-react'
import { storageKeys, storageService } from '../../api/storage'
import type { ChatAttachment, FileNode, ID } from '../../api/types'
import { cn, fmtBytes, saveBlob } from '../../lib/utils'
import { Button, EmptyState, ErrorState, Skeleton } from '../../components/ui/core'
import { Modal, useToast } from '../../components/ui/overlay'
import { FilePreviewModal } from '../../components/FilePreviewModal'

const MAX_ATTACHMENTS = 10
const IMAGE_NAME = /\.(png|jpe?g|gif|webp|avif|bmp)$/i

export function useStorageAccess(workspaceId: ID) {
  return useQuery({ queryKey: storageKeys.access(workspaceId), queryFn: () => storageService.access(workspaceId) })
}

/** Downloads need the workspace token, so an image can't be pointed at the API directly. */
function ImagePreview({ workspaceId, nodeId, name }: { workspaceId: ID; nodeId: ID; name: string }) {
  const query = useQuery({
    queryKey: ['chat-preview', workspaceId, nodeId],
    queryFn: () => storageService.download(workspaceId, nodeId),
    staleTime: Infinity, gcTime: 60_000, retry: false,
  })
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    if (!query.data || !image.current) return
    const url = URL.createObjectURL(query.data)
    image.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [query.data])
  if (query.isError) return null
  return query.data ? <img ref={image} alt={name} className="h-28 w-full object-cover" /> : <Skeleton className="h-28 !rounded-none" />
}

export function AttachmentCard({ workspaceId, attachment }: { workspaceId: ID; attachment: ChatAttachment }) {
  const toast = useToast()
  const access = useStorageAccess(workspaceId)
  const [busy, setBusy] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const { storageNodeId: nodeId, fileName, fileUrl } = attachment
  // Only web links are followed: anything else in `fileUrl` could run script or point nowhere.
  const link = !nodeId && /^https?:\/\//i.test(fileUrl) ? fileUrl : null
  const canRead = access.data?.read === true

  const download = async (id: ID) => {
    setBusy(true)
    try {
      saveBlob(await storageService.download(workspaceId, id), fileName)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'The file couldn’t be downloaded.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const note = nodeId
    ? access.data && !canRead ? 'No access to files' : 'From Files'
    : link ? 'Link' : 'No longer available'
  return (
    <div className="attachment">
      {nodeId && canRead && IMAGE_NAME.test(fileName) && (
        <button type="button" className="block w-full" onClick={() => setPreviewing(true)} aria-label={`Preview ${fileName}`}><ImagePreview workspaceId={workspaceId} nodeId={nodeId} name={fileName} /></button>
      )}
      <div className="flex items-center gap-2 px-2.5 py-2">
        <FileText size={16} className="shrink-0 text-accent" />
        {nodeId && canRead
          ? <button type="button" className="min-w-0 flex-1 text-left" title={`Preview ${fileName}`} onClick={() => setPreviewing(true)}><span className="block truncate text-xs font-medium">{fileName}</span><span className="block truncate text-[0.7rem] text-muted">{note}</span></button>
          : <span className="min-w-0 flex-1"><span className="block truncate text-xs font-medium" title={fileName}>{fileName}</span><span className="block truncate text-[0.7rem] text-muted">{note}</span></span>}
        {nodeId && canRead && <button type="button" className="icon-btn !size-7" onClick={() => setPreviewing(true)} aria-label={`Preview ${fileName}`}><Eye size={14} /></button>}
        {nodeId && <button type="button" className="icon-btn !size-7" disabled={!canRead || busy} onClick={() => void download(nodeId)} aria-label={`Download ${fileName}`}><Download size={14} /></button>}
        {link && <a className="icon-btn !size-7" href={link} target="_blank" rel="noopener noreferrer" aria-label={`Open ${fileName}`}><ExternalLink size={14} /></a>}
      </div>
      {previewing && nodeId && (
        <FilePreviewModal workspaceId={workspaceId} items={[{ id: nodeId, name: fileName, size: 0 }]} index={0} onIndexChange={() => {}} onClose={() => setPreviewing(false)} />
      )}
    </div>
  )
}

interface PickerProps {
  workspaceId: ID
  selected: FileNode[]
  onClose: () => void
  onPick: (files: FileNode[]) => void
}

/** Mounted only while open, so every opening starts from the composer's current selection. */
export function StoragePicker({ workspaceId, selected, onClose, onPick }: PickerProps) {
  const files = useQuery({ queryKey: storageKeys.files(workspaceId), queryFn: () => storageService.list(workspaceId) })
  const [folderId, setFolderId] = useState<ID | null>(null)
  const [search, setSearch] = useState('')
  const [chosen, setChosen] = useState(selected)
  const nodes = files.data ?? []
  const folder = nodes.find((n) => n.id === folderId)
  const term = search.trim().toLowerCase()
  // Searching looks through every folder.
  const rows = nodes
    .filter((n) => (term ? n.kind === 'file' && n.name.toLowerCase().includes(term) : n.parentId === folderId))
    .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'folder' ? -1 : 1))
  const toggle = (node: FileNode) => setChosen((list) =>
    list.some((f) => f.id === node.id) ? list.filter((f) => f.id !== node.id) : [...list, node])

  return (
    <Modal open onClose={onClose} title="Attach from Files" description={`Choose up to ${MAX_ATTACHMENTS} files from this workspace.`}
      onSubmit={() => onPick(chosen)}
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={chosen.length > MAX_ATTACHMENTS}>Attach {chosen.length || ''}</Button>
      </>}>
      <label className="search-box !w-full"><Search size={14} /><input aria-label="Search files" placeholder="Search files" value={search}
        onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} /></label>
      {folder && !term && (
        <button type="button" className="pick-row font-medium" onClick={() => setFolderId(folder.parentId)}><ArrowLeft size={15} className="shrink-0" /><span className="min-w-0 truncate">{folder.name}</span></button>
      )}
      {chosen.length > MAX_ATTACHMENTS && <p className="text-sm text-danger" role="alert">Remove {chosen.length - MAX_ATTACHMENTS} to continue.</p>}
      <div className="min-h-40">
        {files.isPending ? <div className="space-y-2"><Skeleton className="h-9" /><Skeleton className="h-9" /><Skeleton className="h-9" /></div>
          : files.isError ? <ErrorState error={files.error} retry={() => void files.refetch()} />
          : !rows.length ? <EmptyState icon={<Folder size={18} />} title={term ? 'No matching files' : 'Nothing here yet'}>{!term && !folder ? 'Upload files on the Files screen first.' : undefined}</EmptyState>
          : rows.map((n) => {
            const on = chosen.some((f) => f.id === n.id)
            return n.kind === 'folder'
              ? <button key={n.id} type="button" className="pick-row" onClick={() => setFolderId(n.id)}><Folder size={15} className="shrink-0 text-accent" /><span className="min-w-0 truncate">{n.name}</span></button>
              : (
                <button key={n.id} type="button" role="checkbox" aria-checked={on} className={cn('pick-row', on && 'channel-on')} onClick={() => toggle(n)}>
                  {on ? <Check size={15} className="shrink-0 text-accent" /> : <FileText size={15} className="shrink-0 text-muted" />}
                  <span className="min-w-0 flex-1 truncate">{n.name}</span>
                  <span className="shrink-0 text-xs text-muted">{fmtBytes(n.size)}</span>
                </button>
              )
          })}
      </div>
    </Modal>
  )
}
