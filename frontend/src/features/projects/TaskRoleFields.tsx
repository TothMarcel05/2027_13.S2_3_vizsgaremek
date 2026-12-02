/** How a task's role restriction is shown and chosen. */
import { Users } from 'lucide-react'
import type { ID, Task } from '../../api/types'
import { Badge, Button, Select } from '../../components/ui/core'
import { useTaskRoles } from './hooks'

export function TaskRoleBadge({ task }: { task: Task }) {
  const roles = useTaskRoles(task.projectId)
  if (!task.assigneeRoleId) return null
  return <Badge tone="blue"><Users size={10} className="shrink-0" aria-hidden /> <span className="max-w-28 truncate">{roles.nameOf(task.assigneeRoleId)}</span></Badge>
}

export function TaskRoleSelect({ projectId, value, hasAssignee, disabled, onChange }: {
  projectId: ID
  value: ID | null
  hasAssignee: boolean
  disabled?: boolean
  onChange: (roleId: ID | null) => void
}) {
  const roles = useTaskRoles(projectId)
  const chosen = value ? roles.find(value) : undefined
  const hint = !value ? 'Everyone with access to the project can see it.'
    : chosen?.memberCount === 0 ? 'Nobody has this role on the project yet, so nobody can reserve it.'
    : hasAssignee ? 'The assignee must have this role on the project.'
    : 'Seen by this role, managers, the creator and the assignee.'
  return (
    <div className="flex flex-col gap-1.5">
      <Select label="Visible to" value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">Everyone on the project</option>
        {/* Keeps the stored role selected while the list is loading or can't be read. */}
        {value && !chosen && <option value={value}>{roles.nameOf(value)}</option>}
        {roles.list.map((r) => (
          <option key={r.id} value={r.id}>{r.name} ({r.memberCount} on this project)</option>
        ))}
      </Select>
      <p className="text-xs text-muted">{hint}</p>
      {roles.error && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-danger">Roles couldn’t be loaded. {roles.error.message}</p>
          <Button size="sm" onClick={roles.retry}>Try again</Button>
        </div>
      )}
      {roles.isEmpty && !disabled && <p className="text-xs text-muted" role="status">No roles to choose from yet.</p>}
    </div>
  )
}
