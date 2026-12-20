import { useMemo, useRef, useState, type DragEvent } from 'react'
import { Link, useLocation } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowUpRight, Bookmark, BookmarkCheck, CircleSlash, Download, Eye, Link2, Lock, Paperclip, Trash2, UnlinkIcon, UploadCloud } from 'lucide-react'
import { projectApi, taskApi } from '../../api/services'
import { fetchFileBlob, storageKeys, storageService } from '../../api/storage'
import type { FileNode, Priority, Task, TaskPatch, TaskStatus } from '../../api/types'
import { useAction, useMe, useWorkspace } from '../../lib/data'
import { cn, dueLabel, fmtBytes, fmtDate, saveBlob } from '../../lib/utils'
import { fileVisual } from '../../lib/fileVisuals'
import { DirectMessageButton, UserLink } from '../../components/userProfileContext'
import { Avatar, Badge, Button, EmptyState, ErrorState, Input, PRIORITY, PriorityBadge, Select, Skeleton, TASK_STATUS, Textarea } from '../../components/ui/core'
import { Modal, useConfirm, useToast } from '../../components/ui/overlay'
import { FilePreviewModal, previewItemOf } from '../../components/FilePreviewModal'
import { projectKeys, tasksQuery, useProjectAccess, useProjectArchived, useTaskRoles, useWorkspacePeople } from './hooks'
import { TaskRoleBadge, TaskRoleSelect } from './TaskRoleFields'
import { TaskComments } from './TaskComments'
import { tr, useLanguage } from '../../i18n'

/**
 * Saves as soon as a whole date is chosen or typed. Half-typed years are ignored,
 * and clearing the field saves when it loses focus.
 */
function DueDateInput({ value, disabled, onSave }: { value: string | null; disabled: boolean; onSave: (v: string | null) => void }) {
  useLanguage()
  const [text, setText] = useState(value ?? '')
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    setText(value ?? '')
  }
  const commit = (next: string) => { if ((next || null) !== value) onSave(next || null) }
  return (
    <Input label={tr('Due date')} type="date" value={text} disabled={disabled} hint={dueLabel(value)}
      onChange={(e) => { setText(e.target.value); if (e.target.value >= '1900') commit(e.target.value) }}
      onBlur={() => { if (!text || text >= '1900') commit(text); else setText(value ?? '') }} />
  )
}


/** Folders of one project (the project folder and everything below it), in tree order with their depth. */
function projectFolders(nodes: FileNode[], projectId: string) {
  const root = nodes.find((n) => n.kind === 'folder' && n.projectId === projectId)
  const children = new Map<string, FileNode[]>()
  nodes.forEach((n) => { if (n.parentId) children.set(n.parentId, [...(children.get(n.parentId) ?? []), n]) })
  const folders: { id: string; name: string; depth: number }[] = []
  const files: FileNode[] = []
  const walk = (node: FileNode, depth: number) => {
    for (const child of [...(children.get(node.id) ?? [])].sort((a, b) => a.name.localeCompare(b.name))) {
      if (child.kind === 'folder') { folders.push({ id: child.id, name: child.name, depth }); walk(child, depth + 1) }
      else files.push(child)
    }
  }
  if (root) walk(root, 0)
  return { root, folders, files }
}

function TaskAttachments({ task }: { task: Task }) {
  useLanguage()
  const { workspace } = useWorkspace()
  const client = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const people = useWorkspacePeople()
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [folderId, setFolderId] = useState('')
  const [linkId, setLinkId] = useState('')
  const [uploading, setUploading] = useState<string[]>([])
  const [previewId, setPreviewId] = useState<string | null>(null)

  const access = useQuery({ queryKey: storageKeys.access(workspace.id), queryFn: () => storageService.access(workspace.id) })
  const attached = useQuery({ queryKey: storageKeys.taskFiles(workspace.id, task.id), queryFn: () => storageService.taskFiles(workspace.id, task.id) })
  const drive = useQuery({ queryKey: storageKeys.files(workspace.id), queryFn: () => storageService.list(workspace.id), enabled: !!access.data?.read })
  const tree = useMemo(() => projectFolders(drive.data ?? [], task.projectId), [drive.data, task.projectId])
  const linkable = tree.files.filter((f) => !f.taskId)
  const archived = useProjectArchived(task.projectId)
  const canWrite = !archived && !!access.data?.write
  const canRemove = !archived && !!access.data?.remove
  const files = attached.data ?? []

  const refresh = () => client.invalidateQueries({ queryKey: ['files', workspace.id] })
  const upload = useMutation({
    mutationFn: async (picked: File[]) => {
      for (const file of picked) {
        setUploading((u) => [...u, file.name])
        try { await storageService.uploadToTask(workspace.id, file, task.id, folderId || null) }
        finally { setUploading((u) => u.filter((n, i) => n !== file.name || i !== u.indexOf(file.name))) }
      }
    },
    onSuccess: () => toast(tr('File attached to the task')),
    onError: (e: Error) => toast(e.message, 'error'),
    onSettled: () => refresh(),
  })
  const link = useMutation({
    mutationFn: (id: string) => storageService.setTask(workspace.id, id, task.id),
    onSuccess: () => { setLinkId(''); toast(tr('File attached to the task')) },
    onError: (e: Error) => toast(e.message, 'error'),
    onSettled: () => refresh(),
  })
  const detach = useMutation({
    mutationFn: (id: string) => storageService.setTask(workspace.id, id, null),
    onSuccess: () => toast(tr('File detached from the task')),
    onError: (e: Error) => toast(e.message, 'error'),
    onSettled: () => refresh(),
  })
  const remove = useMutation({
    mutationFn: (id: string) => storageService.remove(workspace.id, id),
    onSuccess: () => toast(tr('Moved to trash')),
    onError: (e: Error) => toast(e.message, 'error'),
    onSettled: () => refresh(),
  })
  const download = useMutation({
    mutationFn: async (f: FileNode) => saveBlob((await fetchFileBlob(workspace.id, { id: f.id, name: f.name, mime: f.mime })).blob, f.name),
    onError: (e: Error) => toast(e.message, 'error'),
  })

  const pick = (list: FileList | File[] | null) => {
    const picked = list ? [...list] : []
    if (picked.length && canWrite) upload.mutate(picked)
  }
  const onDrop = (e: DragEvent) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files) }
  const previewItems = files.map((f) => previewItemOf(f, f.ownerId ? people.byId.get(f.ownerId)?.name : undefined))
  const previewIndex = previewItems.findIndex((f) => f.id === previewId)

  return (
    <section aria-labelledby={`attach-${task.id}`} className="flex min-w-0 flex-col gap-2">
      <h3 id={`attach-${task.id}`} className="flex items-center gap-2 text-sm font-semibold"><Paperclip size={15} className="text-muted" />{tr('Attachments')}{files.length > 0 && <span className="badge ft-text">{files.length}</span>}</h3>

      {attached.isError ? <ErrorState error={attached.error} retry={() => void attached.refetch()} />
        : attached.isPending ? <Skeleton className="h-8" />
        : files.length === 0 ? <p className="rounded-lg border border-dashed border-line px-3 py-1.5 text-xs text-muted">{tr('No files attached to this task yet.')}</p>
        : (
          <ul className="card divide-y divide-line">
            {files.map((f) => {
              const { Icon, tone, badge } = fileVisual(f.name, f.mime)
              return (
                <li key={f.id} className="flex min-w-0 items-center gap-3 px-2.5 py-1">
                  <span className={`file-mini shrink-0 ${tone}`}><Icon size={16} /></span>
                  <button type="button" className="min-w-0 flex-1 text-start" onClick={() => setPreviewId(f.id)} title={tr('Preview {{name}}', { name: f.name })}>
                    <span className="block truncate text-sm font-medium">{f.name}</span>
                    <span className="block truncate text-xs text-muted">{fmtBytes(f.size)} · {fmtDate(f.updatedAt)}</span>
                  </button>
                  {badge && <span className={cn('badge hidden shrink-0 sm:inline-flex', tone)}>{badge}</span>}
                  <span className="flex shrink-0 items-center">
                    <Button variant="ghost" size="sm" icon={<Eye size={15} />} aria-label={tr('Preview')} title={tr('Preview')} onClick={() => setPreviewId(f.id)} />
                    <Button variant="ghost" size="sm" icon={<Download size={15} />} aria-label={tr('Download')} title={tr('Download')} loading={download.isPending && download.variables?.id === f.id} onClick={() => download.mutate(f)} />
                    {canWrite && <Button variant="ghost" size="sm" icon={<UnlinkIcon size={15} />} aria-label={tr('Detach from task')} title={tr('Detach from task')} loading={detach.isPending && detach.variables === f.id} onClick={() => detach.mutate(f.id)} />}
                    {canRemove && <Button variant="ghost" size="sm" className="text-danger" icon={<Trash2 size={15} />} aria-label={tr('Delete file')} title={tr('Delete file')} onClick={async () => {
                      if (await confirm({ title: tr('Move file to trash?'), message: tr('“{{name}}” can be restored from the trash for 30 days.', { name: f.name }), confirmLabel: tr('Move to trash'), danger: true })) remove.mutate(f.id)
                    }} />}
                  </span>
                </li>
              )
            })}
          </ul>
        )}

      {canWrite && (
        <div className="flex min-w-0 flex-col gap-2" onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
          <div className={cn('grid grid-cols-1 items-end gap-2 rounded-xl sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] [&>*]:min-w-0', over && 'dropzone-over ring-2 ring-[var(--accent)]')}>
            <Select label={tr('Upload to folder')} value={folderId} onChange={(e) => setFolderId(e.target.value)}>
              <option value="">{tr('Project root folder')}</option>
              {tree.folders.map((f) => <option key={f.id} value={f.id}>{`${'  '.repeat(f.depth)}${f.depth ? '↳ ' : ''}${f.name}`}</option>)}
            </Select>
            <Button variant="outline" icon={<UploadCloud size={16} />} onClick={() => input.current?.click()}>{over ? tr('Release to upload') : tr('Upload')}</Button>
            <Select label={tr('Link an existing project file')} value={linkId} disabled={!linkable.length || link.isPending} onChange={(e) => { if (e.target.value) link.mutate(e.target.value) }}>
              <option value="">{linkable.length ? tr('Choose a file…') : tr('No other project files')}</option>
              {linkable.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </Select>
          </div>
          <input ref={input} type="file" multiple hidden onChange={(e) => { pick(e.target.files); e.target.value = '' }} />
          {uploading.map((name, i) => (
            <div key={`${name}-${i}`} className="row-card overflow-hidden px-3 py-2 text-sm"><span className="block truncate">{tr('Uploading {{name}}…', { name })}</span><div className="loading-line !relative mt-1.5" /></div>
          ))}
        </div>
      )}
      {!canWrite && !archived && access.isSuccess && <p className="inline-flex items-center gap-1.5 text-xs text-muted"><Link2 size={12} />{tr('Your role can’t change attachments.')}</p>}

      {previewId && previewIndex >= 0 && (
        <FilePreviewModal workspaceId={workspace.id} items={previewItems} index={previewIndex}
          onIndexChange={(i) => setPreviewId(previewItems[i]?.id ?? null)} onClose={() => setPreviewId(null)} />
      )}
    </section>
  )
}

function Body({ task, onDelete, deleting }: { task: Task; onDelete?: () => void; deleting?: boolean }) {
  useLanguage()
  const me = useMe()
  const { workspace } = useWorkspace()
  const client = useQueryClient()
  const toast = useToast()
  const people = useWorkspacePeople()
  const access = useProjectAccess()
  const roles = useTaskRoles(task.projectId)
  const project = useQuery({ queryKey: projectKeys.detail(task.projectId), queryFn: () => projectApi.get(task.projectId) })
  const { pathname } = useLocation()
  // Bumped when a save fails, so the typed-in fields return to the stored values.
  const [revision, setRevision] = useState(0)

  const updateKey = ['task-update', task.id]
  const update = useMutation({
    mutationKey: updateKey,
    // One save at a time: the endpoint replaces the whole task.
    scope: { id: `task-update-${task.id}` },
    mutationFn: (patch: TaskPatch) => taskApi.update(workspace.id, task.id, patch),
    onMutate: async (patch) => {
      await client.cancelQueries({ queryKey: projectKeys.tasks(task.projectId) })
      client.setQueryData<Task[]>(projectKeys.tasks(task.projectId), (rows) => rows?.map((t) => (t.id === task.id ? { ...t, ...patch } : t)))
    },
    onError: (e: Error) => { toast(e.message, 'error'); setRevision((r) => r + 1) },
    onSettled: () => (client.isMutating({ mutationKey: updateKey }) === 1 ? client.invalidateQueries({ queryKey: projectKeys.tasks(task.projectId) }) : undefined),
  })
  const reserve = useAction(() => taskApi.reserve(workspace.id, task.projectId, task.id, me?.id ?? ''), { success: tr('Task reserved. It’s yours.') })
  const unreserve = useAction(() => taskApi.unreserve(workspace.id, task.projectId, task.id, me?.id ?? ''), { success: tr('Task released back to the team.') })

  const archived = project.data?.status === 'archived'
  const canEdit = !archived && access.can('task.edit', task.projectId)
  const holder = people.avatarOf(task.assigneeId)
  const mine = !!me && task.assigneeId === me.id
  const takenByOther = !!task.assigneeId && !mine
  // Releasing needs only the permission; reserving also needs project membership.
  const cannotRelease = access.isPending ? tr('Checking your permissions…')
    : !access.can('task.reserve', task.projectId) ? tr('Your role can’t reserve tasks here.')
    : null
  const blocked = cannotRelease
    ?? (access.isMember(task.projectId) ? null : tr('Only members of this project can reserve its tasks.'))
  // The app doesn't know which project roles you hold, so the server checks the role when you reserve.
  const claim = task.assigneeRoleId
    ? tr('Reserving needs this project role: {{value}}.', { value: roles.nameOf(task.assigneeRoleId) })
    : tr('Claim it so nobody doubles up.')
  const finished = task.status === 'ready'
  const explanation = mine ? cannotRelease ?? tr('Teammates can see it’s yours.')
    : takenByOther ? tr('It has to be released before someone else can reserve it.')
    : finished ? tr('This task is already ready.')
    : blocked ?? claim
  // A refused reservation often means the task changed meanwhile, so it is read again.
  const refresh = () => void client.invalidateQueries({ queryKey: projectKeys.tasks(task.projectId) })
  const unknownAssignee = !!task.assigneeId && !people.byId.has(task.assigneeId)

  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_18.5rem]">
      <div className="flex min-w-0 flex-col gap-3">
        <div>
          {project.data && !pathname.startsWith('/projects/') && (
            <Link to={`/projects/${task.projectId}`} className="link mb-1 flex max-w-full items-center gap-1 text-xs" title={project.data.name}><span className="min-w-0 truncate">{project.data.name}</span> <ArrowUpRight size={12} className="shrink-0" /></Link>
          )}
          <textarea rows={1} key={`${revision}-${task.title}`} aria-label={tr('Task title')} className="title-input" defaultValue={task.title} maxLength={255} readOnly={!canEdit}
            onBlur={(e) => { const v = e.target.value.trim(); if (!v) e.target.value = task.title; else if (canEdit && v !== task.title) update.mutate({ title: v }) }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }} />
          <div className="mt-1 flex flex-wrap gap-1.5">
            <Badge tone={TASK_STATUS[task.status].tone}>{TASK_STATUS[task.status].label}</Badge>
            <PriorityBadge value={task.priority} />
            <TaskRoleBadge task={task} />
          </div>
        </div>

        <Textarea key={`${revision}-${task.description}`} label={tr('Description')} rows={3} className="min-h-[4.5rem] [field-sizing:content] max-h-40" defaultValue={task.description} readOnly={!canEdit}
          placeholder={tr('Add context, steps or acceptance criteria…')}
          onBlur={(e) => { if (canEdit && e.target.value !== task.description) update.mutate({ description: e.target.value }) }} />

        <TaskAttachments task={task} />
        <TaskComments task={task} />
      </div>

      <aside className="flex min-w-0 flex-col gap-2.5 lg:border-s lg:border-line lg:ps-4" aria-label={tr('Task properties')}>
        <motion.section layout className={`reserve-box ${mine ? 'reserve-mine' : ''}`}>
          <div className="flex items-center gap-3">
            <UserLink userId={task.assigneeId} label={holder ? tr('Open profile of {{name}}', { name: holder.name }) : undefined} className="!rounded-full"><Avatar user={holder} size={36} /></UserLink>
            <AnimatePresence mode="wait" initial={false}>
              <motion.p key={task.assigneeId ?? 'open'} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="min-w-0 text-sm">
                <span className="block break-words font-semibold">{mine ? tr('Reserved by you') : holder ? <>{tr('Assigned to')}{' '}<UserLink userId={task.assigneeId} className="!rounded-sm">{holder.name}</UserLink></> : tr('Open task')}</span>
                <span className="break-words text-xs text-muted">{explanation}</span>
              </motion.p>
            </AnimatePresence>
            <span className="ms-auto"><DirectMessageButton userId={task.assigneeId} name={holder?.name} /></span>
          </div>
          {mine ? (
            <Button size="lg" variant="outline" className="w-full" icon={<BookmarkCheck size={17} />} loading={unreserve.isPending}
              disabled={archived || !!cannotRelease || update.isPending} onClick={() => unreserve.mutate(undefined, { onError: refresh })}>{tr('Release task')}</Button>
          ) : (
            <Button size="lg" variant="primary" className="w-full" icon={takenByOther ? <Lock size={16} /> : <Bookmark size={17} />}
              disabled={archived || takenByOther || finished || !!blocked || update.isPending} loading={reserve.isPending} onClick={() => reserve.mutate(undefined, { onError: refresh })}>
              {takenByOther ? tr('Not available') : tr('Reserve task')}
            </Button>
          )}
        </motion.section>

        <div className="flex flex-col gap-2 [&>*]:min-w-0">
          <Select label={tr('Status')} value={task.status} disabled={!canEdit} onChange={(e) => update.mutate({ status: e.target.value as TaskStatus })}>
            {Object.entries(TASK_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </Select>
          <Select label={tr('Priority')} value={task.priority} disabled={!canEdit} onChange={(e) => update.mutate({ priority: e.target.value as Priority })}>
            {Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </Select>
          <Select label={tr('Assignee')} value={task.assigneeId ?? ''} disabled={!canEdit} onChange={(e) => update.mutate({ assigneeId: e.target.value || null })}>
            <option value="">{tr('Unassigned')}</option>
            {unknownAssignee && <option value={task.assigneeId ?? ''}>{people.nameOf(task.assigneeId ?? '')}</option>}
            {people.list.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
          </Select>
          <TaskRoleSelect projectId={task.projectId} value={task.assigneeRoleId} hasAssignee={!!task.assigneeId} disabled={!canEdit}
            onChange={(assigneeRoleId) => update.mutate({ assigneeRoleId })} />
          <DueDateInput value={task.dueDate} disabled={!canEdit} onSave={(dueDate) => update.mutate({ dueDate })} />
        </div>
        {people.error && <p className="text-xs text-muted">{tr('Members couldn’t be loaded. {{message}}', { message: people.error.message })}</p>}

        <dl className="flex flex-col gap-1 border-t border-line pt-2 text-xs">
          <div className="flex justify-between gap-3"><dt className="text-muted">{tr('Created')}</dt><dd className="min-w-0 truncate font-medium">{fmtDate(task.createdAt, { day: 'numeric', month: 'short', year: 'numeric' })}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted">{tr('Due date')}</dt><dd className="min-w-0 truncate font-medium">{task.dueDate ? fmtDate(task.dueDate, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</dd></div>
        </dl>

        {onDelete && (
          <Button variant="danger" className="mt-auto w-full" icon={<Trash2 size={15} />} loading={deleting} onClick={onDelete}>{tr('Delete task')}</Button>
        )}
      </aside>
    </div>
  )
}

export function TaskDetailModal({ taskId, projectId, onClose }: { taskId: string | null; projectId: string | null; onClose: () => void }) {
  useLanguage()
  const { workspace } = useWorkspace()
  const client = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const access = useProjectAccess()
  const archivedProject = useProjectArchived(projectId ?? '')
  const query = useQuery({ ...tasksQuery(projectId ?? ''), enabled: !!projectId })
  // While the modal fades out, it keeps showing what it last rendered.
  const task = query.data?.find((t) => t.id === taskId)
  const remove = useMutation({
    mutationFn: (v: Task) => taskApi.remove(workspace.id, v.id),
    onSuccess: (_, v) => {
      onClose()
      toast(tr('Task deleted'))
      client.setQueryData<Task[]>(projectKeys.tasks(v.projectId), (rows) => rows?.filter((t) => t.id !== v.id))
      return client.invalidateQueries()
    },
    onError: (e: Error) => toast(e.message, 'error'),
  })

  const confirmDelete = async (v: Task) => {
    if (await confirm({ title: tr('Delete task permanently?'), message: tr('“{{title}}” can’t be restored.', { title: v.title }), confirmLabel: tr('Delete task'), danger: true })) remove.mutate(v)
  }

  return (
    <Modal open={!!taskId} onClose={onClose} title={tr('Task details')} wide="xl"
      footer={task && <span className="me-auto text-xs text-muted">{access.can('task.edit', task.projectId) && !archivedProject ? tr('Changes save automatically') : tr('Read-only access')}</span>}>
      {task ? <Body key={task.id} task={task} deleting={remove.isPending} onDelete={!archivedProject && access.can('task.delete', task.projectId) ? () => void confirmDelete(task) : undefined} />
        : query.isError ? <ErrorState error={query.error} retry={() => void query.refetch()} />
        : query.isSuccess && !query.isFetching ? <EmptyState icon={<CircleSlash size={18} />} title={tr('This task is no longer available')} />
        : <div className="space-y-3" role="status" aria-label={tr('Loading task')}><Skeleton className="h-8 w-3/4" /><Skeleton className="h-28" /><Skeleton className="h-32" /></div>}
    </Modal>
  )
}
