import { useState } from 'react'
import { workspaceService } from '../../api/workspaces'
import type { ID } from '../../api/types'
import { useAction } from '../../lib/data'
import { Button, FormError, Input } from '../ui/core'
import { Modal } from '../ui/overlay'
import { useFieldValidation } from '../ui/useFieldValidation'
import * as check from '../../features/auth/validation'
import { tr, useLanguage } from '../../i18n'

export function CreateWorkspaceModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: ID) => void }) {
  useLanguage()
  const [name, setName] = useState('')
  const validation = useFieldValidation({ name: check.filled(name) }, open)
  const create = useAction(async () => {
    if (!name.trim()) throw new Error(tr('Give the workspace a name.'))
    return workspaceService.create(name.trim())
  }, {
    success: tr('Workspace created'), silentError: true,
    onSuccess: ({ id }) => { close(); onCreated(id) },
  })
  const close = () => { setName(''); create.reset(); onClose() }

  return (
    <Modal open={open} onClose={close} onSubmit={() => { if (validation.valid && !create.isPending) create.mutate() }} title={tr('Create a workspace')} description={tr('A separate home for another team or client.')}
      footer={<><Button variant="ghost" onClick={close}>{tr('Cancel')}</Button><Button type="submit" variant="primary" loading={create.isPending} disabled={!validation.valid}>{tr('Create workspace')}</Button></>}>
      <Input label={tr('Workspace name')} placeholder={tr('e.g. Harbor Collective')} maxLength={255} value={name} onChange={(e) => setName(e.target.value)} data-autofocus required {...validation.field('name')} />
      <FormError error={create.error} />
    </Modal>
  )
}
