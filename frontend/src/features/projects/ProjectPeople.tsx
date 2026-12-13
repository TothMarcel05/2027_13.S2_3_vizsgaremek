/**
 * The project's Members and Activity views. Adding, changing and removing members needs `project.edit`;
 * anyone on the project can leave it. The server also checks that a caller only hands out roles they cover.
 */
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity, LogOut, Pencil, UserMinus, UserPlus, Users } from 'lucide-react'
import { collaborationApi, collaborationKeys, type ActivityEntry, type ProjectMember } from '../../api/collaboration'
import { workspaceKeys, workspaceService } from '../../api/workspaces'
import type { ID } from '../../api/types'
import { useMe, useWorkspace } from '../../lib/data'
import { timeAgo } from '../../lib/utils'
import { UserLink } from '../../components/userProfileContext'
import { Avatar, Badge, Button, EmptyState, ErrorState, FormError, RequiredMark, SectionTitle, Select, Skeleton } from '../../components/ui/core'
import { Modal, useConfirm, useToast } from '../../components/ui/overlay'
import { useFieldValidation } from '../../components/ui/useFieldValidation'
import { projectKeys, useProjectAccess, useWorkspacePeople } from './hooks'
import { tr, useLanguage } from '../../i18n'

/* ---------- Members ---------- */

type Editing = { userId: ID | null; roleIds: ID[] }

function MemberRolesModal({ projectId, editing, members, onClose }: { projectId: ID; editing: Editing | null; members: ProjectMember[]; onClose: () => void }) {
  useLanguage()
  const { workspace } = useWorkspace()
  const client = useQueryClient()
  const toast = useToast()
  const people = useWorkspacePeople()
  const roles = useQuery({ queryKey: workspaceKeys.roles(workspace.id), queryFn: () => workspaceService.roles(workspace.id) })
  const [draft, setDraft] = useState<Editing | null>(null)
  const [seen, setSeen] = useState(editing)
  if (editing !== seen) { setSeen(editing); setDraft(editing) }
  const current = draft ?? editing ?? { userId: null, roleIds: [] }
  const adding = !!editing && editing.userId === null

  const save = useMutation({
    mutationFn: (v: Editing) => collaborationApi.setMemberRoles(workspace.id, projectId, v.userId ?? '', v.roleIds),
    onSuccess: async () => {
      toast(adding ? tr('Member added to the project') : tr('Project roles updated'))
      onClose()
      await Promise.all([
        client.invalidateQueries({ queryKey: collaborationKeys.members(projectId) }),
        client.invalidateQueries({ queryKey: collaborationKeys.activity(projectId) }),
        client.invalidateQueries({ queryKey: projectKeys.access(workspace.id) }),
      ])
    },
  })
  const close = () => { save.reset(); onClose() }
  const candidates = people.list.filter((p) => !members.some((m) => m.userId === p.userId))
  const options = (roles.data ?? []).filter((r) => r.assignable)
  const toggle = (id: ID) => setDraft({ ...current, roleIds: current.roleIds.includes(id) ? current.roleIds.filter((x) => x !== id) : [...current.roleIds, id] })
  const name = members.find((m) => m.userId === current.userId)?.name
  const ready = !!current.userId && current.roleIds.length > 0
  const validation = useFieldValidation({ userId: current.userId ? null : tr('This field is required.') }, editing)

  return (
    <Modal open={!!editing} onClose={close} onSubmit={() => ready && !save.isPending && save.mutate(current)}
      title={adding ? tr('Add a project member') : tr('Project roles of {{name}}', { name: name ?? '' })}
      description={tr('Project roles add to what someone can do through their workspace role.')}
      footer={<><Button variant="ghost" onClick={close}>{tr('Cancel')}</Button><Button type="submit" variant="primary" loading={save.isPending} disabled={!ready}>{adding ? tr('Add member') : tr('Save')}</Button></>}>
      {adding && (
        <Select label={tr('Workspace member')} value={current.userId ?? ''} onChange={(e) => setDraft({ ...current, userId: e.target.value || null })} data-autofocus required {...validation.field('userId')}>
          <option value="">{tr('Choose a member…')}</option>
          {candidates.map((p) => <option key={p.userId} value={p.userId}>{p.name}</option>)}
        </Select>
      )}
      {adding && !people.isPending && !people.error && !candidates.length && <p className="text-xs text-muted">{tr('Everyone in this workspace is already on the project.')}</p>}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium">{tr('Roles')}<RequiredMark /></legend>
        {roles.isPending ? <Skeleton className="h-20" />
          : roles.isError ? <FormError error={roles.error} />
          : options.map((r) => (
            <label key={r.id} className="flex min-w-0 cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" className="check" checked={current.roleIds.includes(r.id)} onChange={() => toggle(r.id)} />
              <span className="min-w-0 truncate" title={r.name}>{r.name}</span>
              {r.custom && <Badge>{tr('Custom')}</Badge>}
            </label>
          ))}
      </fieldset>
      <FormError error={save.error} />
    </Modal>
  )
}

export function ProjectMembers({ projectId }: { projectId: ID }) {
  useLanguage()
  const me = useMe()
  const navigate = useNavigate()
  const { workspace } = useWorkspace()
  const client = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const access = useProjectAccess()
  const [editing, setEditing] = useState<Editing | null>(null)
  const members = useQuery({ queryKey: collaborationKeys.members(projectId), queryFn: () => collaborationApi.members(projectId) })
  const canManage = access.can('project.edit', projectId)

  const remove = useMutation({
    mutationFn: (m: ProjectMember) => collaborationApi.removeMember(workspace.id, projectId, m.userId),
    onSuccess: async (_, m) => {
      const leaving = m.userId === me?.id
      toast(leaving ? tr('You left the project') : tr('Member removed from the project'))
      await client.invalidateQueries({ queryKey: projectKeys.access(workspace.id) })
      if (leaving && !canManage) { navigate('/projects'); return }
      await Promise.all([
        client.invalidateQueries({ queryKey: collaborationKeys.members(projectId) }),
        client.invalidateQueries({ queryKey: collaborationKeys.activity(projectId) }),
      ])
    },
    onError: (e: Error) => toast(e.message, 'error'),
  })

  const ask = async (m: ProjectMember) => {
    const leaving = m.userId === me?.id
    const ok = await confirm(leaving
      ? { title: tr('Leave this project?'), message: tr('You lose the access your project roles gave you. Someone with permission can add you back.'), confirmLabel: tr('Leave project'), danger: true }
      : { title: tr('Remove {{name}} from the project?', { name: m.name }), message: tr('They keep their workspace membership, but lose their project roles and its chat rooms.'), confirmLabel: tr('Remove'), danger: true })
    if (ok) remove.mutate(m)
  }

  return (
    <section className="card p-5">
      <SectionTitle title={tr('Project members')} action={canManage
        ? <Button size="sm" variant="outline" icon={<UserPlus size={14} />} onClick={() => setEditing({ userId: null, roleIds: [] })}>{tr('Add member')}</Button>
        : undefined} />
      {members.isPending ? <div className="space-y-2" role="status" aria-label={tr('Loading members')}><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
        : members.isError ? <ErrorState error={members.error} retry={() => void members.refetch()} />
        : !members.data.length ? <EmptyState icon={<Users size={18} />} title={tr('Nobody is on this project yet')} />
        : (
          <ul className="divide-y divide-line">
            {members.data.map((m) => {
              const self = m.userId === me?.id
              const busy = remove.isPending && remove.variables?.userId === m.userId
              return (
                <li key={m.userId} className="flex min-w-0 flex-wrap items-center gap-3 py-3">
                  <UserLink userId={m.userId} label={tr('Open profile of {{name}}', { name: m.name })} className="!rounded-full shrink-0"><Avatar user={m} size={34} /></UserLink>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium" title={m.name}>{m.name}{self && <span className="text-muted"> · {tr('You')}</span>}</p>
                    {m.email && <p className="truncate text-xs text-muted" title={m.email}>{m.email}</p>}
                  </div>
                  <div className="flex min-w-0 flex-wrap gap-1">{m.roles.map((r) => <Badge key={r.id}>{r.name}</Badge>)}</div>
                  <div className="flex shrink-0 items-center gap-1">
                    {canManage && <Button size="sm" variant="ghost" icon={<Pencil size={14} />} aria-label={tr('Change project roles of {{name}}', { name: m.name })} title={tr('Change roles')}
                      onClick={() => setEditing({ userId: m.userId, roleIds: m.roles.map((r) => r.id) })} />}
                    {self ? <Button size="sm" variant="ghost" icon={<LogOut size={14} />} loading={busy} onClick={() => void ask(m)}>{tr('Leave')}</Button>
                      : canManage && <Button size="sm" variant="ghost" className="text-danger" icon={<UserMinus size={14} />} loading={busy}
                        aria-label={tr('Remove {{name}} from the project', { name: m.name })} title={tr('Remove from project')} onClick={() => void ask(m)} />}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      {!canManage && !access.isPending && <p className="mt-3 text-xs text-muted">{tr('Only people who can edit the project can change its members.')}</p>}
      <MemberRolesModal projectId={projectId} editing={editing} members={members.data ?? []} onClose={() => setEditing(null)} />
    </section>
  )
}

/* ---------- Activity ---------- */

const str = (v: unknown) => (typeof v === 'string' ? v : null)

function describe(entry: ActivityEntry, nameOf: (id: ID) => string) {
  const user = entry.userName ?? tr('Someone')
  const task = entry.taskTitle ?? str(entry.details.title) ?? tr('a deleted task')
  const memberId = str(entry.details.user_id)
  const member = memberId ? nameOf(memberId) : tr('someone')
  switch (entry.action) {
    case 'task_created': return tr('{{user}} created “{{task}}”', { user, task })
    case 'task_updated': return tr('{{user}} edited “{{task}}”', { user, task })
    case 'status_changed': return tr('{{user}} changed the status of “{{task}}”', { user, task })
    case 'task_deleted': return tr('{{user}} deleted “{{task}}”', { user, task })
    case 'task_reserved': return tr('{{user}} reserved “{{task}}”', { user, task })
    case 'task_unreserved': return tr('{{user}} released “{{task}}”', { user, task })
    case 'comment_added': return tr('{{user}} commented on “{{task}}”', { user, task })
    case 'member_added': return tr('{{user}} added {{member}} to the project', { user, member })
    case 'member_roles_changed': return tr('{{user}} changed the project roles of {{member}}', { user, member })
    case 'member_removed': return tr('{{user}} removed {{member}} from the project', { user, member })
    case 'member_left': return tr('{{user}} left the project', { user })
    default: return `${user}: ${entry.action}`
  }
}

export function ProjectActivity({ projectId, onOpenTask }: { projectId: ID; onOpenTask: (id: ID) => void }) {
  useLanguage()
  const people = useWorkspacePeople()
  const feed = useInfiniteQuery({
    queryKey: collaborationKeys.activity(projectId),
    queryFn: ({ pageParam }) => collaborationApi.activity(projectId, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (last.hasMore ? pages.length + 1 : undefined),
  })
  const entries = feed.data?.pages.flatMap((p) => p.items) ?? []

  return (
    <section className="card p-5">
      <SectionTitle title={tr('Activity')} />
      {feed.isPending ? <div className="space-y-2" role="status" aria-label={tr('Loading activity')}><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
        : feed.isError && !entries.length ? <ErrorState error={feed.error} retry={() => void feed.refetch()} />
        : !entries.length ? <EmptyState icon={<Activity size={18} />} title={tr('Nothing has happened here yet')} />
        : (
          <ol className="flex flex-col gap-3">
            {entries.map((e) => {
              const text = describe(e, people.nameOf)
              return (
                <li key={e.id} className="flex min-w-0 items-start gap-2.5">
                  <Avatar user={e.userId ? people.avatarOf(e.userId) ?? { name: e.userName ?? '?', hue: 30 } : { name: '?', hue: 30 }} size={26} />
                  <div className="min-w-0 flex-1">
                    {e.taskId
                      ? <button type="button" className="block max-w-full text-start text-sm break-words hover:underline" onClick={() => onOpenTask(e.taskId!)}>{text}</button>
                      : <p className="text-sm break-words">{text}</p>}
                    <time className="text-xs text-muted" dateTime={e.createdAt} title={new Date(e.createdAt).toLocaleString()}>{timeAgo(e.createdAt)}</time>
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      {feed.hasNextPage && (
        <div className="mt-4 flex justify-center">
          <Button size="sm" variant="outline" loading={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>{tr('Show older')}</Button>
        </div>
      )}
    </section>
  )
}
