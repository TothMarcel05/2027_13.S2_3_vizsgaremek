/** Everyone in the open conversation, with their workspace role, profile and a one-click direct message. */
import { useQuery } from '@tanstack/react-query'
import type { ChatRoom } from '../../api/types'
import { workspaceKeys, workspaceService } from '../../api/workspaces'
import { useMe, useWorkspace } from '../../lib/data'
import { hueFrom } from '../../lib/utils'
import { Avatar, Badge } from '../../components/ui/core'
import { Modal } from '../../components/ui/overlay'
import { DirectMessageButton, useUserProfile } from '../../components/userProfileContext'
import { tr, useLanguage } from '../../i18n'

export function RoomMembers({ room, open, onClose }: { room: ChatRoom; open: boolean; onClose: () => void }) {
  useLanguage()
  const { workspace } = useWorkspace()
  const me = useMe()
  const { openProfile } = useUserProfile()
  // Roles are a fallback: if the lists can't be read the rows just have no role pill.
  const members = useQuery({ queryKey: workspaceKeys.members(workspace.id), queryFn: () => workspaceService.members(workspace.id), enabled: open, retry: false })
  const roles = useQuery({ queryKey: workspaceKeys.roles(workspace.id), queryFn: () => workspaceService.roles(workspace.id), enabled: open, retry: false })
  const roleOf = (userId: string) => {
    const roleId = members.data?.find((m) => m.userId === userId)?.roleId
    return roleId ? roles.data?.find((r) => r.id === roleId)?.name : undefined
  }

  return (
    <Modal open={open} onClose={onClose} title={tr('Members')} description={tr('{{count}} people in this conversation', { count: room.members.length })}>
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
            </li>
          )
        })}
      </ul>
    </Modal>
  )
}
