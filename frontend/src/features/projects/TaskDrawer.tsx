import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowUpRight, Bookmark, BookmarkCheck, CircleSlash, Lock, Trash2 } from 'lucide-react'
import { projectApi, taskApi } from '../../api/services'
import type { Priority, Task, TaskPatch, TaskStatus } from '../../api/types'
import { useAction, useMe, useWorkspace } from '../../lib/data'
import { dueLabel } from '../../lib/utils'
import { DirectMessageButton, UserLink } from '../../components/userProfileContext'
import { Avatar, Badge, Button, EmptyState, ErrorState, Input, PRIORITY, PriorityBadge, Select, Skeleton, TASK_STATUS, Textarea } from '../../components/ui/core'
import { Drawer, useConfirm, useToast } from '../../components/ui/overlay'
import { projectKeys, tasksQuery, useProjectAccess, useTaskRoles, useWorkspacePeople } from './hooks'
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

function Body({ task }: { task: Task }) {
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

  const canEdit = access.can('task.edit', task.projectId)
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
    <div className="flex flex-col gap-5">
      <div>
        {project.data && !pathname.startsWith('/projects/') && (
          <Link to={`/projects/${task.projectId}`} className="link mb-1 flex max-w-full items-center gap-1 text-xs" title={project.data.name}><span className="min-w-0 truncate">{project.data.name}</span> <ArrowUpRight size={12} className="shrink-0" /></Link>
        )}
        <textarea rows={1} key={`${revision}-${task.title}`} aria-label={tr('Task title')} className="title-input" defaultValue={task.title} maxLength={255} readOnly={!canEdit}
          onBlur={(e) => { const v = e.target.value.trim(); if (!v) e.target.value = task.title; else if (canEdit && v !== task.title) update.mutate({ title: v }) }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }} />
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Badge tone={TASK_STATUS[task.status].tone}>{TASK_STATUS[task.status].label}</Badge>
          <PriorityBadge value={task.priority} />
          <TaskRoleBadge task={task} />
        </div>
      </div>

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
            disabled={!!cannotRelease || update.isPending} onClick={() => unreserve.mutate(undefined, { onError: refresh })}>{tr('Release task')}</Button>
        ) : (
          <Button size="lg" variant="primary" className="w-full" icon={takenByOther ? <Lock size={16} /> : <Bookmark size={17} />}
            disabled={takenByOther || finished || !!blocked || update.isPending} loading={reserve.isPending} onClick={() => reserve.mutate(undefined, { onError: refresh })}>
            {takenByOther ? tr('Not available') : tr('Reserve task')}
          </Button>
        )}
      </motion.section>

      <Textarea key={`${revision}-${task.description}`} label={tr('Description')} rows={5} defaultValue={task.description} readOnly={!canEdit}
        onBlur={(e) => { if (canEdit && e.target.value !== task.description) update.mutate({ description: e.target.value }) }} />

      <div className="grid grid-cols-1 gap-3 min-[525px]:grid-cols-2 [&>*]:min-w-0">
        <Select label={tr('Status')} value={task.status} disabled={!canEdit} onChange={(e) => update.mutate({ status: e.target.value as TaskStatus })}>
          {Object.entries(TASK_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </Select>
        <Select label={tr('Priority')} value={task.priority} disabled={!canEdit} onChange={(e) => update.mutate({ priority: e.target.value as Priority })}>
          {Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </Select>
        <DueDateInput value={task.dueDate} disabled={!canEdit} onSave={(dueDate) => update.mutate({ dueDate })} />
        <Select label={tr('Assignee')} value={task.assigneeId ?? ''} disabled={!canEdit} onChange={(e) => update.mutate({ assigneeId: e.target.value || null })}>
          <option value="">{tr('Unassigned')}</option>
          {unknownAssignee && <option value={task.assigneeId ?? ''}>{people.nameOf(task.assigneeId ?? '')}</option>}
          {people.list.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
        </Select>
      </div>
      <TaskRoleSelect projectId={task.projectId} value={task.assigneeRoleId} hasAssignee={!!task.assigneeId} disabled={!canEdit}
        onChange={(assigneeRoleId) => update.mutate({ assigneeRoleId })} />
      {people.error && <p className="text-xs text-muted">{tr('Members couldn’t be loaded. {{message}}', { message: people.error.message })}</p>}
      <TaskComments task={task} />
    </div>
  )
}

export function TaskDrawer({ taskId, projectId, onClose }: { taskId: string | null; projectId: string | null; onClose: () => void }) {
  useLanguage()
  const { workspace } = useWorkspace()
  const client = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const access = useProjectAccess()
  const query = useQuery({ ...tasksQuery(projectId ?? ''), enabled: !!projectId })
  // While the drawer slides away, it keeps showing what it last rendered.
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

  return (
    <Drawer open={!!taskId} onClose={onClose} title={tr('Task details')}
      footer={task && <>
        {access.can('task.delete', task.projectId) && (
          <Button variant="ghost" className="text-danger" icon={<Trash2 size={15} />} loading={remove.isPending} onClick={async () => {
            if (await confirm({ title: tr('Delete task permanently?'), message: tr('“{{title}}” can’t be restored.', { title: task.title }), confirmLabel: tr('Delete task'), danger: true })) remove.mutate(task)
          }}>{tr('Delete')}</Button>
        )}
        <span className="ms-auto text-xs text-muted">{access.can('task.edit', task.projectId) ? tr('Changes save automatically') : tr('Read-only access')}</span>
      </>}>
      {task ? <Body key={task.id} task={task} />
        : query.isError ? <ErrorState error={query.error} retry={() => void query.refetch()} />
        : query.isSuccess && !query.isFetching ? <EmptyState icon={<CircleSlash size={18} />} title={tr('This task is no longer available')} />
        : <div className="space-y-3" role="status" aria-label={tr('Loading task')}><Skeleton className="h-8 w-3/4" /><Skeleton className="h-28" /><Skeleton className="h-32" /></div>}
    </Drawer>
  )
}
