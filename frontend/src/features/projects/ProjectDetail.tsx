import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type Announcements, type DragEndEvent } from '@dnd-kit/core'
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion'
import { Activity, ArrowLeft, Bookmark, CalendarDays, FolderOpen, GripVertical, Columns3, List, Pencil, Plus, Trash2, ListFilter, Users, Megaphone } from 'lucide-react'
import { ApiError } from '../../api/errors'
import { projectApi, taskApi } from '../../api/services'
import type { Priority, ProjectStatus, Task, TaskStatus } from '../../api/types'
import { useAction, useMe, useWorkspace } from '../../lib/data'
import { cn, daysUntil, dueLabel, fmtDate } from '../../lib/utils'
import { MOTION } from '../../lib/motion'
import { DirectMessageButton, UserLink } from '../../components/userProfileContext'
import { Avatar, Badge, Button, EmptyState, ErrorState, FormError, Input, PageHeader, PRIORITY, PriorityBadge, PROJECT_STATUS, Progress, Segmented, Select, Skeleton, TASK_STATUS, Textarea } from '../../components/ui/core'
import { DatePicker } from '../../components/ui/DatePicker'
import { Modal, useConfirm, useToast } from '../../components/ui/overlay'
import { useFieldValidation } from '../../components/ui/useFieldValidation'
import * as check from '../auth/validation'
import { ProjectBadge } from '../../components/ui/ProjectBadge'
import { progressOf, projectKeys, tasksQuery, useDeleteProject, useProjectAccess, useProjects, useWorkspacePeople } from './hooks'
import { BROADCAST_PERMISSION } from '../../api/broadcast'
import { BroadcastModal } from './BroadcastModal'
import { deleteProjectMessage, ProjectFormModal, type EditableProject } from './ProjectModals'
import { ProjectFiles } from '../files/ProjectFiles'
import { TaskDetailModal } from './TaskDetailModal'
import { ProjectActivity, ProjectMembers } from './ProjectPeople'
import { TaskRoleBadge, TaskRoleSelect } from './TaskRoleFields'
import { tr, useLanguage } from '../../i18n'

const COLUMNS = Object.keys(TASK_STATUS) as TaskStatus[]
const COLUMN_GAP = 14
const MOVE_DEBOUNCE_MS = 300
interface MoveEntry { confirmed: TaskStatus; target: TaskStatus; sending: boolean; timer: ReturnType<typeof setTimeout> | undefined }

function CardFace({ task, onOpen, handle }: { task: Task; onOpen?: () => void; handle?: ReactNode }) {
  useLanguage()
  const me = useMe()
  const people = useWorkspacePeople()
  const owner = people.avatarOf(task.assigneeId)
  const mine = !!task.assigneeId && task.assigneeId === me?.id
  return (
    <div className={`kanban-card tone-${TASK_STATUS[task.status].tone}`}>
      <div className="flex items-start gap-1">
        <button type="button" className="min-w-0 flex-1 text-start text-sm font-medium after:absolute after:inset-0" onClick={onOpen} title={task.title}><span className="line-clamp-3 break-words">{task.title}</span></button>
        {handle}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <PriorityBadge value={task.priority} />
        <TaskRoleBadge task={task} />
        {mine && <Badge tone="accent"><Bookmark size={10} />{' '}{tr('Yours')}</Badge>}
      </div>
      <div className="mt-2.5 flex items-center justify-between">
        <span className={cn('flex items-center gap-1 text-xs', task.dueDate && task.status !== 'ready' && daysUntil(task.dueDate) <= 0 ? 'text-danger' : 'text-muted')}>
          <CalendarDays size={12} />{task.status === 'ready' ? fmtDate(task.dueDate) : dueLabel(task.dueDate)}
        </span>
        <span className="relative z-10"><UserLink userId={task.assigneeId} label={owner ? tr('Open profile of {{name}}', { name: owner.name }) : undefined} className="!rounded-full"><Avatar user={owner} size={22} className={owner ? '' : 'avatar-empty'} /></UserLink></span>
      </div>
    </div>
  )
}

function DraggableCard({ task, canMove, onOpen }: { task: Task; canMove: boolean; onOpen: () => void }) {
  useLanguage()
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, isDragging } = useDraggable({ id: task.id, disabled: !canMove })
  // The whole card drags with a mouse or long-press; the grip is the keyboard handle.
  const { onKeyDown, ...pointer } = listeners ?? {}
  return (
    <motion.div ref={setNodeRef} layout layoutId={task.id} transition={MOTION.spring}
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
      className={cn('relative', canMove && 'cursor-grab touch-manipulation', isDragging && 'kanban-ghost')} {...pointer}>
      <CardFace task={task} onOpen={onOpen} handle={canMove && (
        <button ref={setActivatorNodeRef} type="button" {...attributes} onKeyDown={onKeyDown as never} className="grip relative z-10" aria-label={tr('Move “{{title}}”', { title: task.title })}>
          <GripVertical size={14} />
        </button>
      )} />
    </motion.div>
  )
}

function Column({ status, tasks, canMove, onOpen, onAdd }: { status: TaskStatus; tasks: Task[]; canMove: boolean; onOpen: (id: string) => void; onAdd?: () => void }) {
  useLanguage()
  const { setNodeRef, isOver } = useDroppable({ id: status })
  return (
    <section ref={setNodeRef} className={cn('kanban-col', `tone-${TASK_STATUS[status].tone}`, isOver && 'kanban-over')} aria-label={TASK_STATUS[status].label}>
      <header className="mb-2.5 flex items-center gap-2 px-1">
        <span className={`status-ring tone-${TASK_STATUS[status].tone}`} />
        <h2 className="column-title">{TASK_STATUS[status].label}</h2>
        <span className="text-xs text-muted">{tasks.length}</span>
        {onAdd && <Button size="sm" variant="ghost" className="ms-auto" icon={<Plus size={14} />} aria-label={tr('Add task to {{label}}', { label: TASK_STATUS[status].label })} onClick={onAdd} />}
      </header>
      <div className="flex min-h-24 flex-1 flex-col gap-2.5">
        {/* No AnimatePresence: an exiting copy of a moved card would stay mounted with the same draggable id as its
            replacement in the new column, and its unmount would unregister the live card from dnd-kit. */}
        {tasks.map((t) => <DraggableCard key={t.id} task={t} canMove={canMove} onOpen={() => onOpen(t.id)} />)}
        {!tasks.length && <p className="drop-hint">{canMove ? tr('Drop a task here') : tr('No tasks')}</p>}
      </div>
    </section>
  )
}

const BLANK_TASK = { title: '', description: '', priority: 'medium' as Priority, due: '', assigneeId: '', assigneeRoleId: '', status: 'planning' as TaskStatus }

export function ProjectDetail() {
  useLanguage()
  const { projectId = '' } = useParams()
  const navigate = useNavigate()
  const client = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const { workspace } = useWorkspace()
  const people = useWorkspacePeople()
  const access = useProjectAccess()
  const list = useProjects()
  const [view, setView] = useState<'board' | 'list' | 'files' | 'members' | 'activity'>('board')
  const taskView = view === 'board' || view === 'list'
  const [status, setStatus] = useState<'all' | TaskStatus>('all')
  const [priority, setPriority] = useState<'all' | Priority>('all')
  const [openId, setOpenId] = useState<string | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [editing, setEditing] = useState<EditableProject | null>(null)
  const [draft, setDraft] = useState<typeof BLANK_TASK | null>(null)
  const lastDraft = draft ?? BLANK_TASK
  const validation = useFieldValidation({ title: check.filled(lastDraft.title) }, !!draft)

  const project = useQuery({ queryKey: projectKeys.detail(projectId), queryFn: () => projectApi.get(projectId), retry: false })
  const tasks = useQuery({ ...tasksQuery(projectId), retry: false })

  const canEditProject = access.can('project.edit', projectId)
  const canDeleteProject = access.can('project.delete', projectId)
  const archived = project.data?.status === 'archived'
  const canCreateTask = !archived && access.can('task.create', projectId)
  const canEditTask = !archived && access.can('task.edit', projectId)
  const canNotify = access.can(BROADCAST_PERMISSION, projectId)
  const [notifying, setNotifying] = useState(false)
  const elsewhere = list.isSuccess && !list.isFetching && !list.data.some((x) => x.id === projectId)

  // Optimistic and never locks the board: the card moves at once, rapid moves of the same card are coalesced
  // (debounced) so only its final column is sent, and a failed save rolls back to the last server-confirmed column.
  const tasksKey = projectKeys.tasks(projectId)
  const moves = useRef(new Map<string, MoveEntry>())
  const latest = useRef({ workspaceId: workspace.id, tasksKey, client, toast })
  latest.current = { workspaceId: workspace.id, tasksKey, client, toast }

  const setCardStatus = (id: string, status: TaskStatus) => {
    const { client: qc, tasksKey: key } = latest.current
    qc.setQueryData<Task[]>(key, (rows) => rows?.map((t) => (t.id === id ? { ...t, status } : t)))
  }

  const flushMove = (id: string) => {
    const entry = moves.current.get(id)
    if (!entry || entry.sending) return
    entry.timer = undefined
    const target = entry.target
    if (target === entry.confirmed) { moves.current.delete(id); return }
    const { workspaceId, tasksKey: key, client: qc, toast: notify } = latest.current
    entry.sending = true
    void taskApi.setStatus(workspaceId, id, target).then(
      () => { entry.confirmed = target },
      (e: unknown) => {
        // Only the latest intent may roll back; a newer move supersedes this failure.
        if (entry.target !== target) return
        entry.target = entry.confirmed
        setCardStatus(id, entry.confirmed)
        const tooMany = e instanceof ApiError && e.status === 429
        notify(tooMany ? tr('Too many requests. Wait a moment and try again.') : e instanceof Error ? e.message : tr('Unknown error.'), 'error')
      },
    ).finally(() => {
      entry.sending = false
      if (entry.target !== entry.confirmed) { flushMove(id); return }
      moves.current.delete(id)
      if (moves.current.size === 0) void qc.invalidateQueries({ queryKey: key })
    })
  }

  const move = {
    mutate: ({ id, status }: { id: string; status: TaskStatus }) => {
      const current = latest.current.client.getQueryData<Task[]>(tasksKey)?.find((t) => t.id === id)
      let entry = moves.current.get(id)
      if (!entry) {
        if (!current) return
        entry = { confirmed: current.status, target: status, sending: false, timer: undefined }
        moves.current.set(id, entry)
      }
      entry.target = status
      setCardStatus(id, status)
      if (entry.timer) clearTimeout(entry.timer)
      entry.timer = setTimeout(() => flushMove(id), MOVE_DEBOUNCE_MS)
    },
  }
  // Leaving the page must not drop a move that is still waiting out its debounce.
  useEffect(() => () => { for (const [id, entry] of moves.current) if (entry.timer) { clearTimeout(entry.timer); flushMove(id) } }, [])
  // The create endpoint has no status, so a task meant for a later column is moved right after.
  const create = useAction(
    async () => {
      const d = draft ?? BLANK_TASK
      const { id } = await taskApi.create(workspace.id, projectId, {
        title: d.title.trim(), description: d.description.trim(), priority: d.priority,
        assigneeId: d.assigneeId || null, assigneeRoleId: d.assigneeRoleId || null, dueDate: d.due || null,
      })
      if (d.status === 'planning') return null
      try {
        await taskApi.setStatus(workspace.id, id, d.status)
        return null
      } catch (error) {
        // The task exists now, so reporting a failed form would invite a duplicate.
        return error instanceof Error ? error.message : tr('Unknown error.')
      }
    },
    {
      silentError: true,
      onSuccess: (moveError) => {
        setDraft(null)
        if (moveError) toast(tr('Task added to Planning, but it couldn’t be moved. {{moveError}}', { moveError }), 'error')
        else toast(tr('Task added'))
      },
    },
  )
  const setProjectStatus = useAction((s: ProjectStatus) => projectApi.update(workspace.id, projectId, { status: s }), { success: tr('Project status updated') })
  const changeStatus = async (next: ProjectStatus) => {
    if (next === 'archived' && !(await confirm({ title: tr('Archive project?'), message: tr('“{{name}}” will become read-only. You can restore it any time from the project page.', { name: project.data?.name ?? '' }), confirmLabel: tr('Archive') }))) return
    setProjectStatus.mutate(next)
  }
  const remove = useDeleteProject(() => navigate('/projects'))
  const closeDraft = () => { setDraft(null); create.reset() }

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, {
      // Left and right arrows jump a whole column.
      coordinateGetter: (e, { currentCoordinates, context }) => {
        const width = (context.droppableRects.get('planning')?.width ?? 276) + COLUMN_GAP
        const step = e.code === 'ArrowRight' ? width : e.code === 'ArrowLeft' ? -width : 0
        return step ? { ...currentCoordinates, x: currentCoordinates.x + step } : undefined
      },
    }),
  )
  const dragEnd = ({ active, over }: DragEndEvent) => {
    setDragId(null)
    const task = tasks.data?.find((t) => t.id === active.id)
    const target = COLUMNS.find((c) => c === over?.id)
    if (task && target && task.status !== target) move.mutate({ id: task.id, status: target })
  }

  // Spoken by screen readers while a card moves: task titles and column names, never ids.
  const titleOf = (id: string | number) => tasks.data?.find((t) => t.id === id)?.title ?? tr('Task')
  const columnOf = (id: string | number | undefined) => COLUMNS.find((c) => c === id)
  const announcements: Announcements = {
    onDragStart: ({ active }) => tr('Picked up “{{title}}”. Use the left and right arrows to change column, Space to drop, Escape to cancel.', { title: titleOf(active.id) }),
    onDragOver: ({ active, over }) => {
      const c = columnOf(over?.id)
      return c ? tr('“{{title}}” is over {{column}}.', { title: titleOf(active.id), column: TASK_STATUS[c].label }) : tr('“{{title}}” is not over a column.', { title: titleOf(active.id) })
    },
    onDragEnd: ({ active, over }) => {
      const c = columnOf(over?.id)
      return c ? tr('“{{title}}” dropped in {{column}}.', { title: titleOf(active.id), column: TASK_STATUS[c].label }) : tr('“{{title}}” was dropped outside the board.', { title: titleOf(active.id) })
    },
    onDragCancel: ({ active }) => tr('Moving “{{title}}” was cancelled.', { title: titleOf(active.id) }),
  }
  const screenReaderInstructions = { draggable: tr('To move a task, focus its grip and press Space. Use the left and right arrows to change column, Space to drop, Escape to cancel.') }

  const back = <Link to="/projects" className="link mb-3 inline-flex items-center gap-1.5 text-sm"><ArrowLeft size={14} />{' '}{tr('All projects')}</Link>
  // A failed refresh keeps what is on screen, unless the project is gone or no longer visible to this user.
  const lost = project.error instanceof ApiError && (project.error.status === 403 || project.error.status === 404)
  if (project.isError && (lost || !project.data)) return <>{back}<ErrorState error={project.error} retry={() => void project.refetch()} /></>
  const p = project.data
  const all = tasks.data ?? []
  const visible = all.filter((t) => priority === 'all' || t.priority === priority)
  const listed = visible.filter((t) => status === 'all' || t.status === status)
  const dragging = all.find((t) => t.id === dragId)
  const addTo = (c: TaskStatus) => (canCreateTask && (c === 'planning' || canEditTask) ? () => setDraft({ ...BLANK_TASK, status: c }) : undefined)

  return (
    <>
      {back}
      {elsewhere && <p className="form-error mb-3" role="status">{tr('This project isn’t in the current workspace, so it’s read-only here. Switch to its workspace to make changes.')}</p>}
      {access.error && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <FormError error={new Error(tr('Your permissions couldn’t be checked, so editing is off. {{message}}', { message: access.error.message }))} />
          <Button size="sm" onClick={access.retry}>{tr('Try again')}</Button>
        </div>
      )}
      {archived && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm text-muted" role="status">
          <span className="min-w-0 flex-1">{tr('This project is archived — viewing in read-only mode.')}</span>
          {canEditProject && <Button size="sm" variant="soft" loading={setProjectStatus.isPending} onClick={() => setProjectStatus.mutate('active')}>{tr('Restore')}</Button>}
        </div>
      )}
      {!p ? <Skeleton className="mb-6 h-20" /> : (
        <PageHeader
          eyebrow={<span className="flex flex-wrap items-center gap-2"><ProjectBadge code={p.code} color={p.color} /><Badge tone={PROJECT_STATUS[p.status].tone} dot>{PROJECT_STATUS[p.status].label}</Badge> {p.deadline ? tr('Due {{value}}', { value: fmtDate(p.deadline) }) : tr('No deadline')}</span>}
          title={p.name} description={p.description || undefined}
          actions={<>
            {canEditProject && (
              <Select aria-label={tr('Project status')} className="!w-auto" value={setProjectStatus.isPending ? setProjectStatus.variables : p.status}
                disabled={setProjectStatus.isPending} onChange={(e) => void changeStatus(e.target.value as ProjectStatus)}>
                {Object.entries(PROJECT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </Select>
            )}
            {canNotify && <Button variant="ghost" icon={<Megaphone size={15} />} aria-label={tr('Send a notification')} title={tr('Send a notification')} onClick={() => setNotifying(true)} />}
            {canEditProject && <Button variant="ghost" icon={<Pencil size={15} />} aria-label={tr('Edit project')} title={tr('Edit project')} onClick={() => setEditing(p)} />}
            {canDeleteProject && <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Delete project')} title={tr('Delete project')} loading={remove.isPending} onClick={async () => {
              if (await confirm({ title: tr('Delete project?'), message: deleteProjectMessage(p.name), confirmLabel: tr('Delete project'), danger: true })) remove.mutate(projectId)
            }} />}
            <Button variant="primary" icon={<Plus size={15} />} disabled={!canCreateTask} title={canCreateTask || access.isPending ? undefined : tr('Your role can’t add tasks here.')} onClick={() => setDraft({ ...BLANK_TASK })}>{tr('Add task')}</Button>
          </>}
        />
      )}
      {p && tasks.data && <Progress value={progressOf(all).value} className="mb-5" />}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented className="!w-fit" label={tr('View')} value={view} onChange={setView} options={[
          { value: 'board', label: <><Columns3 size={14} />{' '}{tr('Board')}</> }, { value: 'list', label: <><List size={14} />{' '}{tr('List')}</> },
          { value: 'files', label: <><FolderOpen size={14} />{' '}{tr('Files')}</> },
          { value: 'members', label: <><Users size={14} />{' '}{tr('Members')}</> },
          { value: 'activity', label: <><Activity size={14} />{' '}{tr('Activity')}</> },
        ]} />
        {taskView && <div className="ms-auto flex flex-wrap items-center gap-2">
          <ListFilter size={15} className="text-muted" aria-hidden />
          {view === 'list' && (
            <Select aria-label={tr('Filter by status')} className="!w-auto" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="all">{tr('All statuses')}</option>
              {COLUMNS.map((k) => <option key={k} value={k}>{TASK_STATUS[k].label}</option>)}
            </Select>
          )}
          <Select aria-label={tr('Filter by priority')} className="!w-auto" value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)}>
            <option value="all">{tr('All priorities')}</option>
            {Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </Select>
        </div>}
      </div>

      {view === 'files' ? <ProjectFiles projectId={projectId} />
        : view === 'members' ? <ProjectMembers projectId={projectId} />
        : view === 'activity' ? <ProjectActivity projectId={projectId} onOpenTask={setOpenId} />
        : tasks.isError && !tasks.data ? <div className="card"><ErrorState error={tasks.error} retry={() => void tasks.refetch()} /></div>
        : tasks.isPending ? (
          <div className="grid gap-3 md:grid-cols-3" role="status" aria-label={tr('Loading tasks')}>{COLUMNS.map((c) => <div key={c} className="space-y-2.5"><Skeleton className="h-6" /><Skeleton className="h-28" /><Skeleton className="h-28" /></div>)}</div>
        ) : (
          <AnimatePresence mode="wait">
            <motion.div key={view} initial="hidden" animate="show" exit="exit" variants={MOTION.page}>
              {view === 'board' ? (
                <DndContext sensors={sensors} accessibility={{ announcements, screenReaderInstructions }} onDragStart={(e) => setDragId(String(e.active.id))} onDragEnd={dragEnd} onDragCancel={() => setDragId(null)} onDragAbort={() => setDragId(null)}>
                  <LayoutGroup>
                    <div className="kanban">
                      {COLUMNS.map((c) => <Column key={c} status={c} tasks={visible.filter((t) => t.status === c)} canMove={canEditTask} onOpen={setOpenId} onAdd={addTo(c)} />)}
                    </div>
                  </LayoutGroup>
                  <DragOverlay dropAnimation={null}>{dragging && <div className="kanban-drag"><CardFace task={dragging} /></div>}</DragOverlay>
                </DndContext>
              ) : !listed.length ? (
                <div className="card"><EmptyState icon={<List size={18} />} title={all.length ? tr('No tasks match these filters') : tr('No tasks yet')} /></div>
              ) : (
                <div className="card divide-y divide-line overflow-hidden">
                  <AnimatePresence initial={false}>
                    {listed.map((t, i) => (
                      <motion.div key={t.id} layout initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0, transition: { delay: Math.min(i, 10) * 0.03 } }} exit={{ opacity: 0 }} className="list-row px-4">
                        <input type="checkbox" className="check" checked={t.status === 'ready'} disabled={!canEditTask} aria-label={t.status === 'ready' ? tr('Mark “{{title}}” not ready', { title: t.title }) : tr('Mark “{{title}}” ready', { title: t.title })}
                          onChange={() => move.mutate({ id: t.id, status: t.status === 'ready' ? 'planning' : 'ready' })} />
                        <button type="button" className={cn('min-w-0 flex-1 truncate text-start text-sm font-medium', t.status === 'ready' && 'text-muted line-through')} onClick={() => setOpenId(t.id)} title={t.title}>{t.title}</button>
                        <span className="max-w-32 shrink-0 truncate max-lg:hidden"><TaskRoleBadge task={t} /></span>
                        <span className="hidden w-28 shrink-0 md:block"><Badge tone={TASK_STATUS[t.status].tone}>{TASK_STATUS[t.status].label}</Badge></span>
                        <span className="w-20 shrink-0 max-sm:hidden"><PriorityBadge value={t.priority} /></span>
                        <span className="w-16 shrink-0 text-end text-xs text-muted sm:w-24">{dueLabel(t.dueDate)}</span>
                        <span className="flex shrink-0 items-center gap-1"><UserLink userId={t.assigneeId} label={tr('Open profile of {{value}}', { value: people.nameOf(t.assigneeId ?? '') })} className="!rounded-full"><Avatar user={people.avatarOf(t.assigneeId)} size={24} /></UserLink><DirectMessageButton userId={t.assigneeId} name={people.nameOf(t.assigneeId ?? '')} className="max-sm:hidden" /></span>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        )}

      <TaskDetailModal taskId={openId} projectId={projectId} onClose={() => setOpenId(null)} />

      <ProjectFormModal target={editing} onClose={() => setEditing(null)} />
      {notifying && <BroadcastModal workspaceId={workspace.id} projectId={projectId} onClose={() => setNotifying(false)} />}

      <Modal open={!!draft} onClose={closeDraft} onSubmit={() => { if (draft && validation.valid && !create.isPending) create.mutate() }} title={tr('Add a task')}
        footer={<><Button variant="ghost" onClick={closeDraft}>{tr('Cancel')}</Button><Button type="submit" variant="primary" loading={create.isPending} disabled={!validation.valid}>{tr('Add task')}</Button></>}>
        <Input label={tr('Title')} value={lastDraft.title} maxLength={255} onChange={(e) => setDraft({ ...lastDraft, title: e.target.value })} data-autofocus required {...validation.field('title')} />
        <Textarea label={tr('Description')} value={lastDraft.description} onChange={(e) => setDraft({ ...lastDraft, description: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <Select label={tr('Status')} value={lastDraft.status} disabled={!canEditTask} onChange={(e) => setDraft({ ...lastDraft, status: e.target.value as TaskStatus })}>
            {COLUMNS.map((k) => <option key={k} value={k}>{TASK_STATUS[k].label}</option>)}
          </Select>
          <Select label={tr('Priority')} value={lastDraft.priority} onChange={(e) => setDraft({ ...lastDraft, priority: e.target.value as Priority })}>
            {Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </Select>
          <DatePicker label={tr('Due date')} value={lastDraft.due} onChange={(e) => setDraft({ ...lastDraft, due: e.target.value })} />
          <Select label={tr('Assignee')} value={lastDraft.assigneeId} onChange={(e) => setDraft({ ...lastDraft, assigneeId: e.target.value })}>
            <option value="">{tr('Unassigned (open to claim)')}</option>
            {people.list.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
          </Select>
        </div>
        <TaskRoleSelect projectId={projectId} value={lastDraft.assigneeRoleId || null} hasAssignee={!!lastDraft.assigneeId}
          onChange={(roleId) => setDraft({ ...lastDraft, assigneeRoleId: roleId ?? '' })} />
        {people.error && <p className="text-xs text-muted">{tr('Members couldn’t be loaded. {{message}}', { message: people.error.message })}</p>}
        <FormError error={create.error} />
      </Modal>
    </>
  )
}
