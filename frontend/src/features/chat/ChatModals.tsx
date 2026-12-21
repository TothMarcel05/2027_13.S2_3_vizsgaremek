/** Starting a direct message, and creating a group chat or channel. Both are mounted only while open. */
import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Check, Search, Users } from 'lucide-react'
import { adminApi, chatApi } from '../../api/services'
import { workspaceKeys, workspaceService, type MemberRow } from '../../api/workspaces'
import type { ChatRoom, ChatRoomKind, ID, NewChatRoom } from '../../api/types'
import { useMe, useWorkspace } from '../../lib/data'
import { cn } from '../../lib/utils'
import { Avatar, Button, EmptyState, ErrorState, FormError, Input, Segmented, Skeleton, Switch } from '../../components/ui/core'
import { Modal } from '../../components/ui/overlay'
import { useFieldValidation } from '../../components/ui/useFieldValidation'
import * as check from '../auth/validation'
import { useProjects } from '../projects/hooks'
import { ProjectPicker } from './ProjectPicker'
import { tr, useLanguage } from '../../i18n'

const MAX_ROOM_NAME = 255

type Person = Pick<MemberRow, 'userId' | 'name' | 'avatarUrl' | 'hue'>

/** A system admin may message any active account, not only people in this workspace. */
async function everyone(): Promise<Person[]> {
  const { items } = await adminApi.users({ page: 1, pageSize: Number.MAX_SAFE_INTEGER })
  return items.filter((u) => u.active).map((u) => ({ userId: u.id, name: u.name, avatarUrl: u.avatarUrl, hue: u.hue }))
}

/** The other people who can be picked: workspace members, or with `anyone` every account (direct messages by a system admin). */
function MemberPicker({ selected, onToggle, multiple, anyone = false }: { selected: ID[]; onToggle: (id: ID) => void; multiple: boolean; anyone?: boolean }) {
  useLanguage()
  const { workspace } = useWorkspace()
  const me = useMe()
  const [search, setSearch] = useState('')
  const query = useQuery<Person[]>({
    queryKey: anyone ? ['chat', 'everyone'] : workspaceKeys.members(workspace.id),
    queryFn: anyone ? everyone : () => workspaceService.members(workspace.id),
  })
  if (query.isPending) return <div className="space-y-2"><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
  if (query.isError) return <ErrorState error={query.error} retry={() => void query.refetch()} />
  const others = query.data.filter((m) => m.userId !== me?.id)
  if (!others.length) return <EmptyState icon={<Users size={18} />} title={tr('No one else is here yet')}>{tr('Invite people from the Workspace screen first.')}</EmptyState>
  const rows = others.filter((m) => m.name.toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <div className="flex flex-col gap-2">
      <label className="search-box !w-full"><Search size={14} /><input aria-label={tr('Search people')} placeholder={tr('Search people')} value={search}
        onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} /></label>
      <div className="max-h-60 min-h-24 overflow-y-auto">
        {rows.map((m) => {
          const on = selected.includes(m.userId)
          return (
            <button key={m.userId} type="button" role={multiple ? 'checkbox' : 'radio'} aria-checked={on} className={cn('pick-row', on && 'channel-on')} onClick={() => onToggle(m.userId)}>
              <span className="shrink-0"><Avatar user={m} size={28} /></span><span className="min-w-0 flex-1 truncate">{m.name}</span>
              {on && <Check size={15} className="shrink-0 text-accent" />}
            </button>
          )
        })}
        {!rows.length && <p className="p-2 text-sm text-muted">{tr('No one matches.')}</p>}
      </div>
    </div>
  )
}

interface ModalProps {
  onClose: () => void
  onOpened: (room: ChatRoom) => void
}

export function NewDirectModal({ onClose, onOpened }: ModalProps) {
  useLanguage()
  const { workspace } = useWorkspace()
  const me = useMe()
  const [target, setTarget] = useState<ID | null>(null)
  const open = useMutation({ mutationFn: (userId: ID) => chatApi.directRoom(workspace.id, userId), onSuccess: onOpened })
  const submit = () => { if (target && !open.isPending) open.mutate(target) }
  return (
    <Modal open onClose={onClose} title={tr('New direct message')} description={tr('A private conversation with one person.')} onSubmit={submit}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{tr('Cancel')}</Button>
        <Button type="submit" variant="primary" disabled={!target} loading={open.isPending}>{tr('Open chat')}</Button>
      </>}>
      <MemberPicker selected={target ? [target] : []} onToggle={setTarget} multiple={false} anyone={me?.systemRole === 'super_admin'} />
      <FormError error={open.error} />
    </Modal>
  )
}

export function NewRoomModal({ onClose, onOpened }: ModalProps) {
  useLanguage()
  const { workspace } = useWorkspace()
  const projects = useProjects()
  const [kind, setKind] = useState<Exclude<ChatRoomKind, 'direct'>>('group')
  const [name, setName] = useState('')
  const [projectId, setProjectId] = useState('')
  const [isPrivate, setPrivate] = useState(false)
  const [memberIds, setMemberIds] = useState<ID[]>([])
  const create = useMutation({ mutationFn: (input: NewChatRoom) => chatApi.createRoom(workspace.id, input), onSuccess: onOpened })
  const validation = useFieldValidation({ name: check.filled(name) })
  const submit = () => {
    if (!validation.valid || create.isPending) return
    create.mutate({
      kind, name: name.trim(), isPrivate, memberIds,
      projectId: kind === 'project_channel' ? projectId || null : null,
    })
  }
  const toggle = (id: ID) => setMemberIds((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]))
  return (
    <Modal open onClose={onClose} title={tr('New room')} onSubmit={submit}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{tr('Cancel')}</Button>
        <Button type="submit" variant="primary" disabled={!validation.valid} loading={create.isPending}>{tr('Create room')}</Button>
      </>}>
      <Segmented label={tr('Room type')} value={kind} onChange={setKind} options={[{ value: 'group', label: tr('Group chat') }, { value: 'project_channel', label: tr('Channel') }]} />
      <Input label={tr('Name')} data-autofocus maxLength={MAX_ROOM_NAME} value={name} onChange={(e) => setName(e.target.value)} required {...validation.field('name')} />
      {kind === 'project_channel' && (
        <ProjectPicker projects={projects.data ?? []} value={projectId} onChange={setProjectId} loading={projects.isPending} />
      )}
      {kind === 'project_channel' && projects.isError && <p className="text-sm text-danger" role="alert">{tr('Projects couldn’t be loaded: {{message}}', { message: projects.error.message })}</p>}
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm">{tr('Mark as private')}</span>
        <Switch label={tr('Mark as private')} checked={isPrivate} onChange={setPrivate} />
      </div>
      <div>
        <p className="label mb-1.5">{tr('Members')}{memberIds.length > 0 && ` (${memberIds.length})`}</p>
        <MemberPicker selected={memberIds} onToggle={toggle} multiple />
        <p className="mt-1.5 text-xs text-muted">{tr('You’re added automatically. You can add or remove members later from the member list.')}</p>
      </div>
      <FormError error={create.error} />
    </Modal>
  )
}
