import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { publicProfileKey, userApi } from '../api/users'
import { Copy, MessageSquare, Pencil } from 'lucide-react'
import { workspaceKeys, workspaceService } from '../api/workspaces'
import { useMe, useWorkspace } from '../lib/data'
import { fmtDate, hueFrom } from '../lib/utils'
import { useProjects, useTasksByProject, useWorkspacePeople } from '../features/projects/hooks'
import { Avatar, Badge, Button, ProfileBio } from './ui/core'
import { Modal, useToast } from './ui/overlay'
import { useOpenDirectMessage, type ProfileTarget } from './userProfileContext'
import { tr, useLanguage } from '../i18n'

/** Mounted once in the app shell; `target` is null while closed so the modal can animate out. */
export function UserProfileModal({ target, onClose }: { target: ProfileTarget | null; onClose: () => void }) {
  useLanguage()
  const { workspace } = useWorkspace()
  const me = useMe()
  const people = useWorkspacePeople()
  const navigate = useNavigate()
  const toast = useToast()
  const openDm = useOpenDirectMessage()
  const open = !!target
  const userId = target?.userId
  const projects = useProjects()
  const tasks = useTasksByProject(open ? (projects.data ?? []).map((p) => p.id) : [])
  // Naming a role needs a permission many members lack, so a failure just hides the role.
  const roles = useQuery({ queryKey: workspaceKeys.roles(workspace.id), queryFn: () => workspaceService.roles(workspace.id), enabled: open, retry: false })

  const isMe = !!userId && userId === me?.id
  // Fresh on every open. Suspended or deleted accounts answer 404, so the caller's copy is the fallback.
  const profile = useQuery({ queryKey: publicProfileKey(userId ?? ''), queryFn: () => userApi.publicProfile(userId!), enabled: !!userId && !isMe, retry: false, staleTime: 0 })
  const member = userId ? people.byId.get(userId) : undefined
  const name = (isMe ? me?.name : member?.name) ?? target?.hint?.name ?? tr('Former member')
  const email = (isMe ? me?.email : member?.email) ?? null
  const avatarUrl = (isMe ? me?.avatarUrl : member?.avatarUrl) ?? target?.hint?.avatarUrl ?? null
  const hue = member?.hue ?? me?.hue ?? hueFrom(userId ?? '')
  const roleName = userId === workspace.ownerId ? tr('Owner') : member ? roles.data?.find((r) => r.id === member.roleId)?.name : undefined
  const joined = member?.joinedAt ?? null
  const bio = isMe ? me?.bio : profile.data ? profile.data.bio : member?.bio ?? target?.hint?.bio
  // The admin table lists people from every workspace. Only a system admin can message across workspaces.
  const canMessage = me?.systemRole === 'super_admin' || !!member || !target?.hint?.fromAdmin

  // The client has no project member list, so a shared project is one where the person holds tasks.
  const shared = (projects.data ?? []).filter((p) => !!userId && (tasks.byProject.get(p.id) ?? []).some((t) => t.assigneeId === userId))

  const copy = async () => {
    if (!email) return
    try { await navigator.clipboard.writeText(email); toast(tr('Email copied')) } catch { toast(tr('Couldn’t copy the email'), 'error') }
  }

  return (
    <Modal open={open} onClose={onClose} title={tr('Profile')}
      footer={userId && (isMe || canMessage) && (isMe
        ? <Button variant="primary" icon={<Pencil size={15} />} onClick={() => { onClose(); navigate('/profile') }}>{tr('Edit profile')}</Button>
        : <Button variant="primary" icon={<MessageSquare size={15} />} onClick={() => { onClose(); openDm(userId) }}>{tr('Send direct message')}</Button>)}>
      <div className="flex flex-col items-center gap-2 text-center">
        <Avatar user={{ name, hue, avatarUrl }} size={80} className="!h-20 !w-20 shrink-0 aspect-square rounded-full object-cover" />
        <h3 className="max-w-full break-words text-lg font-semibold" title={name}>{name}{isMe && <span className="text-muted">{' '}{tr('(you)')}</span>}</h3>
        {email && (
          <span className="flex max-w-full items-center gap-1 text-sm text-muted">
            <span className="min-w-0 truncate" title={email}>{email}</span>
            <button type="button" className="icon-btn !size-7" title={tr('Copy email')} aria-label={tr('Copy email')} onClick={() => void copy()}><Copy size={13} /></button>
          </span>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {roleName && <Badge tone="accent">{roleName}</Badge>}
          {joined && <span className="text-xs text-muted">{tr('Joined {{value}}', { value: fmtDate(joined, { month: 'long', year: 'numeric' }) })}</span>}
        </div>
      </div>
      {bio?.trim() && (
      <div>
        <p className="label mb-2.75">{tr('Bio')}</p>
        <ProfileBio bio={bio} />
      </div>
      )}
      <div>
        <p className="label mb-1.5">{tr('Projects')}</p>
        {open && tasks.isPending && !!projects.data?.length ? <p className="text-sm text-muted">{tr('Loading…')}</p>
          : shared.length ? (
            <div className="flex flex-wrap gap-1.5">
              {shared.map((p) => (
                <button key={p.id} type="button" className="badge tone-neutral max-w-full cursor-pointer hover:bg-sand" title={p.name}
                  onClick={() => { onClose(); navigate(`/projects/${p.id}`) }}>
                  <span className="size-2 shrink-0 rounded-full" style={{ background: p.color }} /><span className="min-w-0 truncate">{p.name}</span>
                </button>
              ))}
            </div>
          ) : <p className="text-sm text-muted">{tr('No shared projects found.')}</p>}
      </div>
    </Modal>
  )
}
