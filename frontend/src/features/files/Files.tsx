import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, ChevronRight, Download, File, FileArchive, FileImage, FileSpreadsheet, Eye, FileText, Folder, FolderInput, FolderPlus, LayoutGrid, List, Lock, MoreHorizontal, Pencil, Search, ShieldCheck, Trash2, UploadCloud } from 'lucide-react'
import { ApiError } from '../../api/errors'
import { MAX_NAME_LENGTH, storageFeatures, storageKeys, storageService, type StorageAccess, type StorageRole } from '../../api/storage'
import type { FileNode } from '../../api/types'
import { useAction, useMe, usePeople, useWorkspace } from '../../lib/data'
import { cn, fmtBytes, fmtDate, saveBlob } from '../../lib/utils'
import { MOTION } from '../../lib/motion'
import { Badge, Button, EmptyState, ErrorState, FormError, Input, PageHeader, Segmented, Select, Skeleton, SkeletonGrid } from '../../components/ui/core'
import { Modal, Popover, useConfirm, useToast } from '../../components/ui/overlay'
import { useFieldValidation } from '../../components/ui/useFieldValidation'
import * as check from '../auth/validation'
import { FilePreviewModal, previewItemOf } from '../../components/FilePreviewModal'
import { tr, useLanguage } from '../../i18n'

function kindOf(f: FileNode) {
  if (f.kind === 'folder') return { Icon: Folder, tone: 'amber' }
  const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
  if (f.mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'svg', 'fig', 'gif', 'webp'].includes(ext)) return { Icon: FileImage, tone: 'accent' }
  if (['xls', 'xlsx', 'csv'].includes(ext)) return { Icon: FileSpreadsheet, tone: 'sage' }
  if (['zip', 'rar', 'gz'].includes(ext)) return { Icon: FileArchive, tone: 'neutral' }
  if (['pdf', 'doc', 'docx', 'txt', 'md'].includes(ext)) return { Icon: FileText, tone: 'blue' }
  return { Icon: File, tone: 'neutral' }
}

type Category = 'documents' | 'images' | 'spreadsheets' | 'archives' | 'other'
const CATEGORIES: Category[] = ['documents', 'images', 'spreadsheets', 'archives', 'other']
const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()?.toLowerCase() ?? '' : '')

/** Groups a file by its format, from its MIME type and extension. */
function categoryOf(f: FileNode): Category {
  const ext = extOf(f.name)
  if (f.mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'svg', 'fig', 'gif', 'webp'].includes(ext)) return 'images'
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'spreadsheets'
  if (['zip', 'rar', 'gz', '7z', 'tar'].includes(ext)) return 'archives'
  if (['pdf', 'doc', 'docx', 'txt', 'md', 'odt', 'rtf', 'ppt', 'pptx'].includes(ext)) return 'documents'
  return 'other'
}
const categoryLabel = (c: Category) => ({ documents: tr('Documents'), images: tr('Images'), spreadsheets: tr('Spreadsheets'), archives: tr('Archives'), other: tr('Other') })[c]

type SortKey = 'name' | 'type' | 'size' | 'date'
const EVERYONE = '__everyone__'

/** No folder picked yet in the move dialog; '' already means the top level. */
const NOT_CHOSEN = '-'
const NO_ACCESS: StorageAccess = { read: false, write: false, remove: false, share: false, trash: false }

/** Names go into the database and, for files, onto disk, so they are checked before sending. */
function checkName(value: string, what: string) {
  const name = value.trim()
  if (!name) throw new Error(what === 'folder' ? tr('Name the folder.') : tr('Name the file.'))
  if (name.length > MAX_NAME_LENGTH) throw new Error(tr('Keep the name under {{MAX_NAME_LENGTH}} characters.', { MAX_NAME_LENGTH }))
  return name
}

const usedBytes = (n: number) => (n ? fmtBytes(n) : '0 B')

/** Usage against the workspace's quota. */
function QuotaBar({ used, limit }: { used: number; limit: number }) {
  useLanguage()
  const percent = limit ? Math.min(100, (used / limit) * 100) : 0
  return (
    <div role="progressbar" aria-label={tr('Storage used')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}
      aria-valuetext={tr('{{value}} of {{value2}}', { value: usedBytes(used), value2: fmtBytes(limit) })} className="mb-4 h-1.5 overflow-hidden rounded-full bg-[var(--line)]">
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${used ? Math.max(percent, 0.5) : 0}%`, background: percent >= 90 ? 'var(--danger)' : 'var(--accent)' }} />
    </div>
  )
}

interface RolesState {
  roles: StorageRole[]
  loading: boolean
  failed: boolean
  retry: () => void
}

/** Pick any number of roles. Nothing picked leaves the item visible to every member with file access. */
function RoleField({ state, value, onChange, projectDefault }: { state: RolesState; value: string[]; onChange: (next: string[]) => void; projectDefault?: boolean }) {
  useLanguage()
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])
  const none = projectDefault
    ? tr('No roles selected: only the project’s members can see it.')
    : tr('No roles selected: every member with file access can see it.')
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-sm font-medium">{tr('Visible to roles')}</legend>
      <p className="mb-2 text-xs text-muted">{value.length ? tr('Only people with these roles, plus workspace admins and owners, can see it. Items inside follow.') : none}</p>
      {state.loading ? <Skeleton className="h-7" />
        : state.failed ? <p className="text-xs text-danger" role="alert">{tr('Couldn’t load the roles.')}{' '}<button type="button" className="link" onClick={state.retry}>{tr('Try again')}</button></p>
        : !state.roles.length ? <p className="text-xs text-muted">{tr('There are no roles to choose from.')}</p>
        : (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr('Roles that can see this item')}>
            {state.roles.map((r) => <button key={r.id} type="button" aria-pressed={value.includes(r.id)} title={r.name} className={cn('tag-chip', value.includes(r.id) && 'tag-on')} onClick={() => toggle(r.id)}>{r.name}</button>)}
          </div>
        )}
    </fieldset>
  )
}

/** Who can see an item, when that is narrower than every member. */
function AccessBadges({ node, roleName }: { node: FileNode; roleName: (id: string) => string | undefined }) {
  useLanguage()
  if (!node.roleIds.length) return node.projectId ? <Badge tone="accent"><Lock size={10} />{' '}{tr('Project members')}</Badge> : null
  const names = node.roleIds.map(roleName).filter((n): n is string => !!n)
  if (!names.length) return <Badge><Lock size={10} />{' '}{tr('Restricted')}</Badge>
  const shown = names.slice(0, 2)
  const extra = node.roleIds.length - shown.length
  return (
    <span className="flex min-w-0 max-w-full items-center gap-1 overflow-hidden" title={names.join(', ')}>
      {shown.map((n, i) => <Badge key={n}>{i === 0 && <Lock size={10} />}<span className="max-w-24 truncate">{n}</span></Badge>)}
      {extra > 0 && <Badge>+{extra}</Badge>}
    </span>
  )
}

interface FileBrowserProps {
  /** Limits the browser to one folder and what is inside it. Without it the whole drive is shown. */
  rootId?: string
  /** Inside another page: no page header or quota bar. */
  embedded?: boolean
  /** Shown before the root's name when embedded, e.g. `Projektek`. */
  rootPath?: string
}

export function FileBrowser({ rootId, embedded = false, rootPath }: FileBrowserProps) {
  useLanguage()
  const { workspace } = useWorkspace()
  const people = usePeople()
  const me = useMe()
  const toast = useToast()
  const confirm = useConfirm()
  const client = useQueryClient()
  const [folderId, setFolderId] = useState<string | null>(rootId ?? null)
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [search, setSearch] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('name')
  const [sortDesc, setSortDesc] = useState(false)
  const [typeFilter, setTypeFilter] = useState<'all' | Category>('all')
  const [roleFilter, setRoleFilter] = useState('all')
  const [over, setOver] = useState(false)
  const [uploads, setUploads] = useState<{ key: string; name: string }[]>([])
  const [folderDraft, setFolderDraft] = useState<{ name: string; roleIds: string[] } | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; value: string; kind: FileNode['kind'] } | null>(null)
  const [pending, setPending] = useState<{ files: File[]; roleIds: string[] } | null>(null)
  const [managing, setManaging] = useState<{ id: string; roleIds: string[] } | null>(null)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [moving, setMoving] = useState<{ id: string; parentId: string } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const folderCheck = useFieldValidation({ name: check.filled(folderDraft?.name ?? '') }, folderDraft !== null)
  const renameCheck = useFieldValidation({ name: check.filled(renaming?.value ?? '') }, !!renaming)
  const accessQuery = useQuery({ queryKey: storageKeys.access(workspace.id), queryFn: () => storageService.access(workspace.id) })
  const access = accessQuery.data ?? NO_ACCESS
  // Without `storage.read` the server still lists the user's own items, and refuses only if there are none.
  const query = useQuery({ queryKey: storageKeys.files(workspace.id), queryFn: () => storageService.list(workspace.id), enabled: !!accessQuery.data })
  const isOwn = (node: FileNode) => !!node.ownerId && node.ownerId === me?.id
  const ownsAnything = query.data?.some(isOwn) ?? false
  const canShareSomething = access.share || ownsAnything
  const quota = useQuery({ queryKey: storageKeys.quota(workspace.id), queryFn: () => storageService.quota(workspace.id), enabled: !embedded }).data
  const rolesQuery = useQuery({ queryKey: storageKeys.roles(workspace.id), queryFn: () => storageService.roles(workspace.id), enabled: canShareSomething })
  const rolesState: RolesState = { roles: rolesQuery.data ?? [], loading: rolesQuery.isPending, failed: rolesQuery.isError, retry: () => void rolesQuery.refetch() }
  const roleName = (id: string) => rolesQuery.data?.find((r) => r.id === id)?.name

  // Trashing a folder leaves its contents in place on the server, so anything under it is hidden here.
  const listed = query.data ?? []
  const byId = new Map(listed.map((f) => [f.id, f]))
  const reachable = (start: FileNode) => {
    const seen = new Set<string>()
    for (let node = start; node.parentId; ) {
      const parent = byId.get(node.parentId)
      if (!parent || seen.has(parent.id)) return false
      seen.add(parent.id)
      node = parent
    }
    return true
  }
  const all = listed.filter(reachable)

  const parentOf = (node: FileNode) => (node.id === rootId ? undefined : all.find((f) => f.id === node.parentId))
  const trail: FileNode[] = []
  for (let node = all.find((f) => f.id === folderId); node && trail.length < 64; node = parentOf(node)) trail.unshift(node)
  const current = trail.at(-1)?.id ?? rootId ?? null
  const inScope = (f: FileNode) => {
    if (!rootId) return true
    for (let node: FileNode | undefined = f, hops = 0; node && hops < 64; node = all.find((x) => x.id === node?.parentId), hops++) if (node.parentId === rootId) return true
    return false
  }
  // The text filter searches the whole drive (or the whole root folder); otherwise show the open folder.
  const filtering = !!search
  const dir = sortDesc ? -1 : 1
  const compare = (a: FileNode, b: FileNode) => {
    const byName = a.name.localeCompare(b.name)
    let r = 0
    if (sortKey === 'type') r = extOf(a.name).localeCompare(extOf(b.name)) || categoryOf(a).localeCompare(categoryOf(b))
    else if (sortKey === 'size') r = a.size - b.size
    else if (sortKey === 'date') r = (a.updatedAt ?? '').localeCompare(b.updatedAt ?? '')
    else r = byName
    return r * dir || byName
  }
  // Folders stay visible so the tree can still be navigated; type and role filters narrow files only.
  const passesFilters = (f: FileNode) => f.kind === 'folder'
    || ((typeFilter === 'all' || categoryOf(f) === typeFilter)
      && (roleFilter === 'all' || (roleFilter === EVERYONE ? !f.roleIds.length : f.roleIds.includes(roleFilter))))
  const filtersOn = typeFilter !== 'all' || roleFilter !== 'all'
  const shown = all
    .filter((f) => (filtering ? inScope(f) && f.name.toLowerCase().includes(search.toLowerCase()) : f.parentId === current) && passesFilters(f))
    .sort((a, b) => (a.kind === b.kind ? compare(a, b) : a.kind === 'folder' ? -1 : 1))
  // Previous and Next move through the files being listed.
  const previewItems = shown.filter((f) => f.kind === 'file').map((f) => previewItemOf(f, f.ownerId ? people.get(f.ownerId)?.name : undefined))
  const previewIndex = previewItems.findIndex((f) => f.id === previewId)
  const managed = all.find((f) => f.id === managing?.id)
  const currentFolder = all.find((f) => f.id === current)
  const canCreate = access.write || (!!currentFolder && isOwn(currentFolder))

  const movedNode = all.find((f) => f.id === moving?.id)
  const isInside = (folder: FileNode, ancestorId: string) => {
    for (let node: FileNode | undefined = folder, hops = 0; node && hops < 64; node = all.find((x) => x.id === node?.parentId), hops++) if (node.id === ancestorId) return true
    return false
  }
  /** Folders the item can go into: not itself or below it, and only where the user may add things. */
  const destinations = movedNode
    ? all
      .filter((f) => f.kind === 'folder' && f.id !== movedNode.parentId && !isInside(f, movedNode.id) && (access.write || isOwn(f)) && (!rootId || f.id === rootId || inScope(f)))
      .map((f) => {
        const names = [f.name]
        for (let node = all.find((x) => x.id === f.parentId); node && names.length < 64; node = all.find((x) => x.id === node?.parentId)) names.unshift(node.name)
        return { id: f.id, path: names.join(' / ') }
      })
      .sort((a, b) => a.path.localeCompare(b.path))
    : []
  // The top level is '' in the select.
  if (movedNode?.parentId && !rootId && access.write) destinations.unshift({ id: '', path: tr('All files') })

  const destination = destinations.find((d) => d.id === moving?.parentId)?.id ?? destinations[0]?.id ?? ''

  const createFolder = useAction(
    async () => storageService.createFolder(workspace.id, checkName(folderDraft?.name ?? '', 'folder'), current, canShareSomething ? folderDraft?.roleIds ?? [] : []),
    { success: tr('Folder created'), silentError: true, onSuccess: () => setFolderDraft(null) })
  const rename = useAction(async () => storageService.rename(workspace.id, renaming!.id, checkName(renaming!.value, renaming!.kind)), { success: tr('Renamed'), silentError: true, onSuccess: () => setRenaming(null) })
  const remove = useAction((id: string) => storageService.remove(workspace.id, id), { success: tr('Moved to trash') })
  const saveRoles = useAction(() => storageService.setRoles(workspace.id, managing!.id, managing!.roleIds), { success: tr('Access updated'), silentError: true, onSuccess: () => setManaging(null) })

  const move = useAction(() => storageService.move(workspace.id, moving!.id, destination || null), { success: tr('Moved'), silentError: true, onSuccess: () => setMoving(null) })

  const uploadFiles = async (files: File[], roleIds: string[]) => {
    const target = current
    const queued = files.map((f) => ({ key: `${f.name}-${Math.random()}`, name: f.name }))
    setUploads((u) => [...u, ...queued])
    let ok = 0
    for (const [i, file] of files.entries()) {
      try { await storageService.upload(workspace.id, file, target, roleIds); ok++ } catch (e) { toast((e as Error).message, 'error') }
      setUploads((u) => u.filter((x) => x.key !== queued[i]?.key))
      await client.invalidateQueries()
    }
    if (ok) toast(tr('{{count}} files uploaded', { count: ok }))
  }
  /** Every upload is reviewed first; people who can set access also choose it there. */
  const choose = (list: FileList | null) => {
    const files = [...(list ?? [])]
    if (!files.length || !canCreate) return
    setPending({ files, roleIds: [] })
  }
  const download = async (f: FileNode) => {
    try { saveBlob(await storageService.download(workspace.id, f.id), f.name) } catch (e) { toast((e as Error).message, 'error') }
  }
  const openNode = (f: FileNode) => {
    if (f.kind === 'folder') { setFolderId(f.id); setSearch('') } else setPreviewId(f.id)
  }
  const trash = async (f: FileNode) => {
    if (await confirm({ title: f.kind === 'folder' ? tr('Move folder to trash?') : tr('Move file to trash?'), message: `${f.kind === 'folder' ? tr('“{{name}}” and everything inside it can be restored for 30 days.', { name: f.name }) : tr('“{{name}}” can be restored for 30 days.', { name: f.name })}${f.kind === 'folder' && !storageFeatures.purge ? ` ${tr('Files inside it still count towards storage.')}` : ''}`, confirmLabel: tr('Move to trash'), danger: true })) remove.mutate(f.id)
  }

  const menu = (f: FileNode) => {
    // Owners may do everything with what they created, whatever their role allows.
    const own = isOwn(f)
    const canRename = (access.write || own) && !f.isProtected
    const canRemove = (access.remove || own) && !f.isProtected
    // The Projektek root itself has no say over who sees it; project folders do.
    const canManage = (access.share || own) && !(f.isProtected && !f.projectId)
    if (f.kind === 'folder' && !canRename && !canRemove && !canManage) return null
    return (
      <Popover align="right" className="w-52 p-1.5"
        trigger={({ open, toggle }) => <button type="button" className="icon-btn !size-7" aria-expanded={open} aria-label={tr('Actions for {{name}}', { name: f.name })} onClick={toggle}><MoreHorizontal size={16} /></button>}>
        {(close) => (<>
          {f.kind === 'file' && <button type="button" className="menu-item" onClick={() => { close(); setPreviewId(f.id) }}><Eye size={15} />{' '}{tr('Preview')}</button>}
          {f.kind === 'file' && <button type="button" className="menu-item" onClick={() => { close(); void download(f) }}><Download size={15} />{' '}{tr('Download')}</button>}
          {canRename && <button type="button" className="menu-item" onClick={() => { close(); rename.reset(); setRenaming({ id: f.id, value: f.name, kind: f.kind }) }}><Pencil size={15} />{' '}{tr('Rename')}</button>}
          {canRename && <button type="button" className="menu-item" onClick={() => { close(); move.reset(); setMoving({ id: f.id, parentId: NOT_CHOSEN }) }}><FolderInput size={15} />{' '}{tr('Move')}</button>}
          {canManage && <button type="button" className="menu-item" onClick={() => { close(); saveRoles.reset(); setManaging({ id: f.id, roleIds: f.roleIds }) }}><ShieldCheck size={15} />{' '}{tr('Manage access / roles')}</button>}
          {canRemove && <button type="button" className="menu-item text-danger" onClick={() => { close(); void trash(f) }}><Trash2 size={15} />{' '}{tr('Move to trash')}</button>}
        </>)}
      </Popover>
    )
  }
  const meta = (f: FileNode) => {
    if (f.kind === 'file') return fmtBytes(f.size)
    const n = all.filter((x) => x.parentId === f.id).length
    return tr('{{count}} items', { count: n })
  }

  const actions = canCreate ? (
    <>
      <Button variant="outline" icon={<FolderPlus size={15} />} onClick={() => { createFolder.reset(); setFolderDraft({ name: '', roleIds: [] }) }}>{tr('New folder')}</Button>
      <Button variant="primary" icon={<UploadCloud size={15} />} onClick={() => input.current?.click()}>{tr('Upload')}</Button>
      <input ref={input} type="file" multiple hidden aria-label={tr('Choose files to upload')} onChange={(e) => { choose(e.target.files); e.target.value = '' }} />
    </>
  ) : undefined
  const header = embedded
    ? (actions ? <div className="mb-3 flex flex-wrap items-center justify-end gap-2">{actions}</div> : null)
    : (
      <>
        <PageHeader eyebrow={quota ? tr('{{value}} of {{value2}} used', { value: usedBytes(quota.used), value2: fmtBytes(quota.limit) }) : workspace.name} title={tr('Files')} description={tr('Your team’s shared drive.')} actions={actions} />
        {quota && <QuotaBar used={quota.used} limit={quota.limit} />}
      </>
    )

  if (accessQuery.isError) return <>{header}<ErrorState error={accessQuery.error} retry={() => accessQuery.refetch()} /></>
  if (accessQuery.data && !access.read && query.error instanceof ApiError && query.error.status === 403) {
    return <>{header}<div className="card"><EmptyState icon={<Lock size={20} />} title={tr('No access to files')}>{tr('Your role in this workspace can’t view its drive.')}</EmptyState></div></>
  }

  const uploadTarget = trail.at(-1)?.name ?? (rootId ? tr('this folder') : tr('All files'))
  const pendingCount = pending?.files.length ?? 0

  return (
    <div onDragOver={(e) => { if (canCreate && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
      onDrop={(e) => { e.preventDefault(); setOver(false); choose(e.dataTransfer.files) }}>
      {header}

      {canCreate && (
        <motion.button type="button" onClick={() => input.current?.click()} className={cn('dropzone', over && 'dropzone-over')} animate={{ scale: over ? 1.012 : 1 }}>
          <motion.span animate={{ y: over ? -4 : 0 }}><UploadCloud size={22} /></motion.span>
          <span className="min-w-0 break-words"><strong>{over ? tr('Release to upload') : tr('Drag files here')}</strong> <span className="text-muted">{tr('or click to browse · uploads go to {{uploadTarget}}', { uploadTarget })}</span></span>
        </motion.button>
      )}
      <AnimatePresence>
        {uploads.map((u) => (
          <motion.div key={u.key} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="mb-2">
            <div className="row-card overflow-hidden px-3 py-2 text-sm">{tr('Uploading {{name}}…', { name: u.name })}<div className="loading-line !relative mt-1.5" /></div>
          </motion.div>
        ))}
      </AnimatePresence>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <nav aria-label={tr('Folder path')} className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
          {rootId ? (
            rootPath && <span className="flex min-w-0 items-center gap-1 text-muted"><span className="truncate">{rootPath}</span><ChevronRight size={13} className="shrink-0" /></span>
          ) : (
            <button type="button" className={cn('crumb', !current && 'crumb-on')} onClick={() => setFolderId(null)}>{tr('All files')}</button>
          )}
          {trail.map((f, i) => (
            <span key={f.id} className="flex min-w-0 items-center gap-1">
              {(i > 0 || !rootId) && <ChevronRight size={13} className="shrink-0 text-muted" />}
              <button type="button" className={cn('crumb', f.id === current && 'crumb-on')} title={f.name} onClick={() => { setFolderId(f.id); setSearch('') }}>{f.name}</button>
            </span>
          ))}
        </nav>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          <label className="search-box"><Search size={15} /><input aria-label={tr('Search files')} placeholder={tr('Search files')} value={search} onChange={(e) => setSearch(e.target.value)} /></label>
          <Segmented label={tr('Layout')} value={view} onChange={setView} options={[{ value: 'grid', label: <><LayoutGrid size={14} /><span className="sr-only">{tr('Grid')}</span></> }, { value: 'list', label: <><List size={14} /><span className="sr-only">{tr('List')}</span></> }]} />
        </div>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label={tr('Sort and filter')}>
        <Select aria-label={tr('Sort by')} className="!w-auto" value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)}>
          <option value="name">{tr('Name')}</option>
          <option value="type">{tr('Type')}</option>
          <option value="size">{tr('Size')}</option>
          <option value="date">{tr('Date')}</option>
        </Select>
        <Button variant="outline" icon={sortDesc ? <ArrowDownWideNarrow size={15} /> : <ArrowUpNarrowWide size={15} />} onClick={() => setSortDesc((d) => !d)} aria-label={sortDesc ? tr('Descending') : tr('Ascending')} title={sortDesc ? tr('Descending') : tr('Ascending')}>{sortDesc ? tr('Descending') : tr('Ascending')}</Button>
        <Select aria-label={tr('File type')} className="!w-auto" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as 'all' | Category)}>
          <option value="all">{tr('All types')}</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
        </Select>
        {!!rolesQuery.data?.length && (
          <Select aria-label={tr('Access role')} className="!w-auto" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
            <option value="all">{tr('All roles')}</option>
            <option value={EVERYONE}>{tr('Everyone with file access')}</option>
            {rolesQuery.data.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        )}
        {filtersOn && <button type="button" className="link text-xs" onClick={() => { setTypeFilter('all'); setRoleFilter('all') }}>{tr('Reset filters')}</button>}
      </div>
      {filtering && <div className="mb-4"><button type="button" className="link text-xs" onClick={() => setSearch('')}>{tr('Clear search')}</button></div>}

      {query.isError ? <ErrorState error={query.error} retry={() => query.refetch()} />
        : accessQuery.isPending || query.isPending ? <SkeletonGrid count={8} className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4" />
        : !shown.length ? <div className="card"><EmptyState icon={<Folder size={20} />} title={filtering || filtersOn ? tr('No matching files') : tr('This folder is empty')}>{filtering || filtersOn ? tr('Try another search or filter.') : canCreate ? tr('Drop files anywhere on this page.') : tr('Nothing has been added here yet.')}</EmptyState></div>
        : (
          <AnimatePresence mode="wait">
            <motion.div key={`${view}-${current}`} initial="hidden" animate="show" exit="exit" variants={MOTION.page}>
              {view === 'grid' ? (
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                  {shown.map((f, i) => {
                    const { Icon, tone } = kindOf(f)
                    return (
                      <motion.div key={f.id} className="card card-hover relative flex flex-col items-stretch" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.03 }}>
                        <button type="button" className="flex min-w-0 flex-1 flex-col items-stretch justify-start p-3 text-start" onClick={() => openNode(f)} title={f.kind === 'folder' ? tr('Open {{name}}', { name: f.name }) : tr('Preview {{name}}', { name: f.name })}>
                          <span className={`file-art w-full shrink-0 tone-${tone}`}><Icon size={30} strokeWidth={1.5} /></span>
                          <span className="mt-2.5 block truncate text-sm font-medium">{f.name}</span>
                          <span className="block truncate text-xs text-muted">{meta(f)} · {fmtDate(f.updatedAt)}</span>
                        </button>
                        <div className="mt-auto flex min-h-[2.375rem] items-center justify-between gap-2 px-3 pb-2.5">
                          <span className="flex min-w-0 flex-1 overflow-hidden"><AccessBadges node={f} roleName={roleName} /></span>
                          {menu(f)}
                        </div>
                      </motion.div>
                    )
                  })}
                </div>
              ) : (
                <div className="card divide-y divide-line">
                  {shown.map((f) => {
                    const { Icon, tone } = kindOf(f)
                    return (
                      <div key={f.id} className="list-row px-3">
                        <span className={`file-mini shrink-0 tone-${tone}`}><Icon size={16} /></span>
                        <button type="button" className="min-w-0 flex-1 truncate text-start text-sm font-medium" title={f.name} onClick={() => openNode(f)}>{f.name}</button>
                        <span className="hidden w-44 shrink-0 gap-1 overflow-hidden lg:flex"><AccessBadges node={f} roleName={roleName} /></span>
                        {f.ownerId && <span className="hidden w-32 shrink-0 truncate text-xs text-muted md:block" title={people.get(f.ownerId)?.name}>{people.get(f.ownerId)?.name}</span>}
                        <span className="w-16 shrink-0 text-end text-xs text-muted">{meta(f)}</span>
                        <span className="hidden w-16 shrink-0 text-end text-xs text-muted sm:block">{fmtDate(f.updatedAt)}</span>
                        {menu(f)}
                      </div>
                    )
                  })}
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        )}

      {previewId && previewIndex >= 0 && (
        <FilePreviewModal workspaceId={workspace.id} items={previewItems} index={previewIndex}
          onIndexChange={(i) => setPreviewId(previewItems[i]?.id ?? null)} onClose={() => setPreviewId(null)} />
      )}
      <Modal open={folderDraft !== null} onClose={() => setFolderDraft(null)} onSubmit={() => { if (folderCheck.valid && !createFolder.isPending) createFolder.mutate() }} title={tr('New folder')}
        footer={<><Button variant="ghost" onClick={() => setFolderDraft(null)}>{tr('Cancel')}</Button><Button type="submit" variant="primary" loading={createFolder.isPending} disabled={!folderCheck.valid}>{tr('Create folder')}</Button></>}>
        <Input label={tr('Folder name')} value={folderDraft?.name ?? ''} onChange={(e) => setFolderDraft({ name: e.target.value, roleIds: folderDraft?.roleIds ?? [] })} data-autofocus required {...folderCheck.field('name')} />
        {canShareSomething && <RoleField state={rolesState} value={folderDraft?.roleIds ?? []} onChange={(roleIds) => setFolderDraft({ name: folderDraft?.name ?? '', roleIds })} />}
        <FormError error={createFolder.error} />
      </Modal>
      <Modal open={!!pending} onClose={() => setPending(null)} onSubmit={() => { if (pending) { const { files, roleIds } = pending; setPending(null); void uploadFiles(files, roleIds) } }}
        title={tr('Upload {{count}} files', { count: pendingCount })} description={tr('To {{uploadTarget}}.', { uploadTarget })}
        footer={<><Button variant="ghost" onClick={() => setPending(null)}>{tr('Cancel')}</Button><Button type="submit" variant="primary" icon={<UploadCloud size={15} />}>{tr('Upload')}</Button></>}>
        <ul className="max-h-48 divide-y divide-line overflow-y-auto rounded-lg border border-line text-sm">
          {(pending?.files ?? []).map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex min-w-0 items-center gap-2 px-3 py-1.5">
              <span className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span>
              <Badge>{extOf(f.name).toUpperCase() || tr('Other')}</Badge>
              <span className="w-16 shrink-0 text-end text-xs text-muted">{fmtBytes(f.size)}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">{tr('Total: {{size}}', { size: fmtBytes((pending?.files ?? []).reduce((n, f) => n + f.size, 0)) })}</p>
        {canShareSomething && <RoleField state={rolesState} value={pending?.roleIds ?? []} onChange={(roleIds) => setPending({ files: pending?.files ?? [], roleIds })} />}
      </Modal>
      <Modal open={!!managing} onClose={() => setManaging(null)} onSubmit={() => saveRoles.mutate()} title={tr('Manage access / roles')}
        description={managed ? tr('Who can see “{{name}}”.', { name: managed.name }) : undefined}
        footer={<><Button variant="ghost" onClick={() => setManaging(null)}>{tr('Cancel')}</Button><Button type="submit" variant="primary" loading={saveRoles.isPending}>{tr('Save access')}</Button></>}>
        <RoleField state={rolesState} value={managing?.roleIds ?? []} projectDefault={!!managed?.projectId} onChange={(roleIds) => setManaging({ id: managing?.id ?? '', roleIds })} />
        <FormError error={saveRoles.error} />
      </Modal>
      <Modal open={!!moving} onClose={() => setMoving(null)} onSubmit={() => { if (destinations.length && !move.isPending) move.mutate() }} title={tr('Move')}
        description={movedNode ? tr('Choose where to put “{{name}}”.', { name: movedNode.name }) : undefined}
        footer={<><Button variant="ghost" onClick={() => setMoving(null)}>{tr('Cancel')}</Button><Button type="submit" variant="primary" loading={move.isPending} disabled={!destinations.length}>{tr('Move')}</Button></>}>
        {destinations.length ? (
          <Select label={tr('Destination folder')} value={destination}
            onChange={(e) => setMoving({ id: moving?.id ?? '', parentId: e.target.value })}>
            {destinations.map((d) => <option key={d.id} value={d.id}>{d.path}</option>)}
          </Select>
        ) : <p className="text-sm text-muted">{tr('There is no other folder to move it to.')}</p>}
        <FormError error={move.error} />
      </Modal>
      <Modal open={!!renaming} onClose={() => setRenaming(null)} onSubmit={() => { if (renameCheck.valid && !rename.isPending) rename.mutate() }} title={renaming?.kind === 'folder' ? tr('Rename folder') : tr('Rename file')}
        footer={<><Button variant="ghost" onClick={() => setRenaming(null)}>{tr('Cancel')}</Button><Button type="submit" variant="primary" loading={rename.isPending} disabled={!renameCheck.valid}>{tr('Save name')}</Button></>}>
        <Input label={tr('Name')} value={renaming?.value ?? ''} onChange={(e) => setRenaming({ ...renaming!, value: e.target.value })} data-autofocus required {...renameCheck.field('name')} />
        <FormError error={rename.error} />
      </Modal>
    </div>
  )
}

export function Files() {
  useLanguage()
  return <FileBrowser />
}
