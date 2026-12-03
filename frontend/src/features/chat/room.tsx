/** How a room is named and pictured, in the list and above the conversation. */
import { Hash, Lock, Users } from 'lucide-react'
import type { ChatRoom, ID } from '../../api/types'
import { hueFrom } from '../../lib/utils'
import { Avatar } from '../../components/ui/core'
import { ProjectBadge } from '../../components/ui/ProjectBadge'
import { tr, useLanguage } from '../../i18n'

const partner = (room: ChatRoom, meId: ID | undefined) => room.members.find((m) => m.userId !== meId)

export function roomName(room: ChatRoom, meId: ID | undefined) {
  return room.kind === 'direct' ? partner(room, meId)?.name ?? tr('Former member') : room.name
}

export const roomTitle = (room: ChatRoom, meId: ID | undefined) =>
  room.kind === 'project_channel' ? `# ${room.name}` : roomName(room, meId)

/** The linked project's colour and code; nothing for rooms without a project. */
export function RoomProjectBadge({ room }: { room: ChatRoom }) {
  useLanguage()
  if (room.kind !== 'project_channel' || !room.projectCode || !room.projectColor) return null
  return <ProjectBadge code={room.projectCode} color={room.projectColor} className="shrink-0" />
}

export function RoomIcon({ room, meId }: { room: ChatRoom; meId: ID | undefined }) {
  useLanguage()
  if (room.kind === 'direct') {
    const other = partner(room, meId)
    return <Avatar user={other && { name: other.name, hue: hueFrom(other.userId), avatarUrl: other.avatarUrl }} size={26} />
  }
  const Icon = room.kind === 'group' ? Users : room.isPrivate ? Lock : Hash
  return <span className="channel-icon"><Icon size={13} /></span>
}
