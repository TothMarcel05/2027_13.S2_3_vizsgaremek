/**
 * Everyone in the open conversation, with their workspace role, profile and a one-click direct message.
 * In group and project rooms, people with `chat.room.create` can add workspace members and remove others,
 * and anyone can leave. Direct conversations keep their two members.
 */
import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { LogOut, UserMinus, UserPlus } from 'lucide-react'
import { chatApi } from '../../api/services'
import type { ChatRoom, ID } from '../../api/types'
import { workspaceKeys, workspaceService } from '../../api/workspaces'
import { useMe, useWorkspace } from '../../lib/data'
import { hueFrom } from '../../lib/utils'
import { Avatar, Badge, Button, FormError } from '../../components/ui/core'
import { Modal, useConfirm, useToast } from '../../components/ui/overlay'
import { DirectMessageButton, useUserProfile } from '../../components/userProfileContext'
import { tr, useLanguage } from '../../i18n'

interface Props {
  room: ChatRoom
  open: boolean
  onClose: () => void
  /** The member list changed: reload the rooms. */
  onChanged: () => void
}

export function RoomMembers({ room, open, onClose, onChanged }: Props) {
  useLanguage()
  const { workspace } = useWorkspace()
  const me = useMe()
  const toast = useToast()
  const confirm = useConfirm()
  const { openProfile } = useUserProfile()
  const [adding, setAdding] = useState(false)
  const [picked, setPicked] = useState<ID[]>([])
  const editable = room.kind !== 'direct'
  // Roles are a fallback: if the lists can't be read the rows just have no role pill.
  const members = useQuery({ queryKey: workspaceKeys.members(workspace.id), queryFn: () => workspaceService.members(workspace.id), enabled: open, retry: false })
  const roles = useQuery({ queryKey: workspaceKeys.roles(workspace.id), queryFn: () => workspaceService.roles(workspace.id), enabled: open, retry: false })
  const access = useQuery({ queryKey: ['chat', 'access', workspace.id], queryFn: () => chatApi.canCreateRoom(workspace.id), enabled: open && editable })
  const canManage = editable && access.data === true
  const roleOf = (userId: string) => {
    const roleId = members.data?.find((m) => m.userId === userId)?.roleId
    return roleId ? roles.data?.find((r) => r.id === roleId)?.name : undefined
  }
  const candidates = (members.data ?? []).filter((m) => !room.members.some((r) => r.userId === m.userId))

  const close = () => {
    setAdding(false)
    setPicked([])
    add.reset()
    onClose()
  }

  const add = useMutation({
    mutationFn: () => chatApi.addMembers(workspace.id, room.id, picked),
    onSuccess: () => {
      toast(tr('Members added'), 'success')
      setAdding(false)
      setPicked([])
      onChanged()
    },
  })

  const remove = async (userId: ID, name: string) => {
    if (!await confirm({ title: tr('Remove {{name}} from this room?', { name }), message: tr('They stop receiving its messages right away. They can be added again later.'), confirmLabel: tr('Remove'), danger: true })) return
    try {
      await chatApi.removeMember(workspace.id, room.id, userId)
      toast(tr('Removed from the room'), 'success')
      onChanged()
    } catch (error) {
      toast(error instanceof Error ? error.message : tr('Something went wrong'), 'error')
    }
  }

  const leave = async () => {
    if (!await confirm({ title: tr('Leave this room?'), message: tr('You stop receiving its messages. Someone in the room can add you back.'), confirmLabel: tr('Leave room'), danger: true })) return
    try {
      await chatApi.leave(room.id)
      toast(tr('You left the room'), 'success')
      close()
      onChanged()
    } catch (error) {
      toast(error instanceof Error ? error.message : tr('Something went wrong'), 'error')
    }
  }

  const toggle = (id: ID) => setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]))

  return (
    <Modal open={open} onClose={close} title={tr('Members')} description={tr('{{count}} people in this conversation', { count: room.members.length })}
      footer={editable && (
        <>
          <Button variant="ghost" className="me-auto" icon={<LogOut size={14} />} onClick={() => void leave()}>{tr('Leave room')}</Button>
          {canManage && !adding && <Button icon={<UserPlus size={14} />} onClick={() => setAdding(true)}>{tr('Add members')}</Button>}
        </>
      )}>
      {adding && (
        <form className="mb-3 rounded-lg border border-line bg-sand p-3" aria-label={tr('Add members')}
          onSubmit={(e) => { e.preventDefault(); if (picked.length) add.mutate() }}>
          {candidates.length ? (
            <fieldset className="flex max-h-48 flex-col gap-2 overflow-y-auto">
              <legend className="mb-1.5 text-sm font-medium">{tr('Workspace members')}</legend>
              {candidates.map((m) => (
                <label key={m.userId} className="flex min-w-0 cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" className="check" checked={picked.includes(m.userId)} onChange={() => toggle(m.userId)} />
                  <Avatar user={{ name: m.name, hue: m.hue, avatarUrl: m.avatarUrl }} size={22} />
                  <span className="min-w-0 truncate" title={m.name}>{m.name}</span>
                </label>
              ))}
            </fieldset>
          ) : <p className="text-sm text-muted">{members.isPending ? tr('Loading members') : tr('Everyone in this workspace is already in the room.')}</p>}
          <FormError error={add.error} />
          <div className="mt-3 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => { setAdding(false); setPicked([]); add.reset() }}>{tr('Cancel')}</Button>
            <Button size="sm" type="submit" variant="primary" loading={add.isPending} disabled={!picked.length}>
              {picked.length ? tr('Add ({{n}})', { n: picked.length }) : tr('Add')}
            </Button>
          </div>
        </form>
      )}
      <ul className="-mx-1 max-h-[60vh] divide-y divide-line overflow-y-auto">
        {room.members.map((m) => {
          const mine = m.userId === me?.id
          const role = roleOf(m.userId)
          return (
            <li key={m.userId} className="flex min-w-0 items-center gap-3 px-1 py-2">
              <button type="button" className="shrink-0 !rounded-full" aria-label={mine ? tr('Open your profile') : tr('Open profile of {{name}}', { name: m.name })}
                onClick={() => openProfile(m.userId, { name: m.name, avatarUrl: m.avatarUrl, bio: m.bio })}>
                <Avatar user={{ name: m.name, hue: hueFrom(m.userId), avatarUrl: mine ? me?.avatarUrl ?? m.avatarUrl : m.avatarUrl }} size={36} />
              </button>
              <button type="button" className="min-w-0 flex-1 truncate text-start text-sm font-medium hover:underline" title={m.name}
                onClick={() => openProfile(m.userId, { name: m.name, avatarUrl: m.avatarUrl, bio: m.bio })}>
                {m.name}{mine && <span className="ms-1 font-normal text-muted">{tr('(you)')}</span>}
              </button>
              {role && <Badge>{role}</Badge>}
              <DirectMessageButton userId={m.userId} name={m.name} />
              {canManage && !mine && (
                <button type="button" className="icon-btn" aria-label={tr('Remove {{name}} from the room', { name: m.name })} title={tr('Remove from room')}
                  onClick={() => void remove(m.userId, m.name)}><UserMinus size={16} /></button>
              )}
            </li>
          )
        })}
      </ul>
    </Modal>
  )
}
