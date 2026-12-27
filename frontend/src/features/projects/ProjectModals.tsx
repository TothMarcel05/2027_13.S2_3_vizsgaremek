import { useState } from 'react'
import { USE_MOCK } from '../../api/client'
import { projectApi } from '../../api/services'
import type { ID, Project, ProjectStatus } from '../../api/types'
import { useAction, useMe, useWorkspace } from '../../lib/data'
import { Button, FormError, Input, PROJECT_STATUS, Select, Textarea } from '../../components/ui/core'
import { DatePicker } from '../../components/ui/DatePicker'
import { Modal } from '../../components/ui/overlay'
import { useFieldValidation } from '../../components/ui/useFieldValidation'
import * as check from '../auth/validation'
import { DEFAULT_PROJECT_COLOR, parseHexColor, projectCodeError } from '../../lib/projectVisual'
import { ProjectVisualFields } from './ProjectVisualFields'
import { tr, useLanguage } from '../../i18n'

export type EditableProject = Pick<Project, 'id' | 'name' | 'code' | 'color' | 'description' | 'status' | 'deadline'>

/** What the delete confirmation says. The real Trash lists a deleted project only for its owner. */
export const deleteProjectMessage = (name: string) =>
  USE_MOCK
    ? tr('“{{name}}” and its tasks can be restored from Trash for 30 days.', { name })
    : tr('“{{name}}” and its tasks can be restored for 30 days. Only the project’s owner sees it in Trash.', { name })

const BLANK = { id: null as ID | null, name: '', code: '', color: DEFAULT_PROJECT_COLOR, description: '', status: 'planned' as ProjectStatus, deadline: '' }

interface Props {
  /** `new` creates, a project edits it, and null keeps the modal closed. */
  target: 'new' | EditableProject | null
  onClose: () => void
  /** Called instead of `onClose` after creating, so the caller can open the new project. */
  onCreated?: (id: ID) => void
}

export function ProjectFormModal({ target, onClose, onCreated }: Props) {
  useLanguage()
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
    success: form.id ? tr('Project updated') : tr('Project created'),
    silentError: true,
    onSuccess: (createdId) => (createdId && onCreated ? onCreated(createdId) : onClose()),
  })
  const close = () => { save.reset(); onClose() }
  const validation = useFieldValidation({ name: check.filled(form.name), code: projectCodeError(form.code) }, target)
  const valid = validation.valid && !!parseHexColor(form.color)

  return (
    <Modal open={!!target} onClose={close} onSubmit={() => { if (valid && !save.isPending) save.mutate() }}
      title={form.id ? tr('Edit project') : tr('New project')} description={form.id ? undefined : tr('New projects start as Planned.')}
      footer={<>
        <Button variant="ghost" onClick={close}>{tr('Cancel')}</Button>
        <Button type="submit" variant="primary" loading={save.isPending} disabled={!valid}>{form.id ? tr('Save changes') : tr('Create project')}</Button>
      </>}>
      <Input label={tr('Name')} value={form.name} maxLength={255} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={tr('e.g. Spring launch')} data-autofocus required {...validation.field('name')} />
      <ProjectVisualFields code={form.code} color={form.color}
        codeError={validation.field('code').error} onCodeBlur={validation.field('code').onBlur}
        onCode={(code) => setForm((f) => ({ ...f, code }))} onColor={(color) => setForm((f) => ({ ...f, color }))} />
      <Textarea label={tr('Description')} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      <div className="grid grid-cols-2 gap-3">
        {form.id && (
          <Select label={tr('Status')} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ProjectStatus })}>
            {Object.entries(PROJECT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </Select>
        )}
        <DatePicker label={tr('Deadline')} value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} />
      </div>
      <FormError error={save.error} />
    </Modal>
  )
}
