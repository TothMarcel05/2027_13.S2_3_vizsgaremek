import { useState } from 'react'
import { USE_MOCK } from '../../api/client'
import { projectApi } from '../../api/services'
import type { ID, Project, ProjectStatus } from '../../api/types'
import { useAction, useMe, useWorkspace } from '../../lib/data'
import { Button, FormError, Input, PROJECT_STATUS, Select, Textarea } from '../../components/ui/core'
import { Modal } from '../../components/ui/overlay'
import { DEFAULT_PROJECT_COLOR, isProjectCode, parseHexColor } from '../../lib/projectVisual'
import { ProjectVisualFields } from './ProjectVisualFields'

export type EditableProject = Pick<Project, 'id' | 'name' | 'code' | 'color' | 'description' | 'status' | 'deadline'>

/** What the delete confirmation says. The real Trash lists a deleted project only for its owner. */
export const deleteProjectMessage = (name: string) =>
  USE_MOCK
    ? `“${name}” and its tasks can be restored from Trash for 30 days.`
    : `“${name}” and its tasks can be restored for 30 days. Only the project’s owner sees it in Trash.`

const BLANK = { id: null as ID | null, name: '', code: '', color: DEFAULT_PROJECT_COLOR, description: '', status: 'planned' as ProjectStatus, deadline: '' }

interface Props {
  /** `new` creates, a project edits it, and null keeps the modal closed. */
  target: 'new' | EditableProject | null
  onClose: () => void
  /** Called instead of `onClose` after creating, so the caller can open the new project. */
  onCreated?: (id: ID) => void
}

export function ProjectFormModal({ target, onClose, onCreated }: Props) {
  const { workspace } = useWorkspace()
  const me = useMe()
  const [form, setForm] = useState(BLANK)
  const [seen, setSeen] = useState<Props['target']>(null)
  // Refill each time the modal opens; the contents stay put while it closes.
  if (target !== seen) {
    setSeen(target)
    if (target) {
      setForm(target === 'new' ? BLANK : {
        id: target.id, name: target.name, code: target.code, color: target.color, description: target.description, status: target.status,
        deadline: target.deadline ?? '',
      })
    }
  }

  const save = useAction(async () => {
    const input = {
      name: form.name.trim(), code: form.code, color: parseHexColor(form.color) ?? DEFAULT_PROJECT_COLOR,
      description: form.description.trim(), deadline: form.deadline || null,
    }
    if (form.id) {
      await projectApi.update(workspace.id, form.id, { ...input, status: form.status })
      return null
    }
    return (await projectApi.create(workspace.id, input, me?.id ?? null)).id
  }, {
    success: form.id ? 'Project updated' : 'Project created',
    silentError: true,
    onSuccess: (createdId) => (createdId && onCreated ? onCreated(createdId) : onClose()),
  })
  const close = () => { save.reset(); onClose() }
  const valid = !!form.name.trim() && isProjectCode(form.code) && !!parseHexColor(form.color)

  return (
    <Modal open={!!target} onClose={close} onSubmit={() => { if (valid && !save.isPending) save.mutate() }}
      title={form.id ? 'Edit project' : 'New project'} description={form.id ? undefined : 'New projects start as Planned.'}
      footer={<>
        <Button variant="ghost" onClick={close}>Cancel</Button>
        <Button type="submit" variant="primary" loading={save.isPending} disabled={!valid}>{form.id ? 'Save changes' : 'Create project'}</Button>
      </>}>
      <Input label="Name" value={form.name} maxLength={255} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Spring launch" data-autofocus />
      <ProjectVisualFields code={form.code} color={form.color}
        onCode={(code) => setForm((f) => ({ ...f, code }))} onColor={(color) => setForm((f) => ({ ...f, color }))} />
      <Textarea label="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      <div className="grid grid-cols-2 gap-3">
        {form.id && (
          <Select label="Status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ProjectStatus })}>
            {Object.entries(PROJECT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </Select>
        )}
        <Input label="Deadline" type="date" value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} />
      </div>
      <FormError error={save.error} />
    </Modal>
  )
}
