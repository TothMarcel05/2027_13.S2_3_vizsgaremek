import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { BROADCAST_MAX_LENGTH, broadcastApi, type BroadcastTarget } from '../../api/broadcast'
import type { ID } from '../../api/types'
import { Button, ErrorState, FormError, Segmented, Skeleton, Textarea } from '../../components/ui/core'
import { Modal, useToast } from '../../components/ui/overlay'
import { tr, useLanguage } from '../../i18n'

/** Composes a notification to a project's participants. */
export function BroadcastModal({ workspaceId, projectId, onClose }: { workspaceId: ID; projectId: ID; onClose: () => void }) {
  useLanguage()
  const toast = useToast()
  const [target, setTarget] = useState<BroadcastTarget>('all')
  const [picked, setPicked] = useState<ID[]>([])
  const [message, setMessage] = useState('')
  const targets = useQuery({ queryKey: ['broadcast-targets', projectId], queryFn: () => broadcastApi.targets(workspaceId, projectId), retry: false })

  const options = target === 'roles'
    ? (targets.data?.roles ?? []).map((r) => ({ id: r.id, label: `${r.name} (${r.memberCount})` }))
    : (targets.data?.users ?? []).map((u) => ({ id: u.id, label: u.name }))
  const nobody = targets.data !== undefined && targets.data.users.length === 0
  const ready = !!targets.data && !nobody && message.trim().length > 0 && (target === 'all' || picked.length > 0)

  const send = useMutation({
    mutationFn: () => broadcastApi.send(workspaceId, projectId, {
      target, message: message.trim(),
      roleIds: target === 'roles' ? picked : undefined,
      userIds: target === 'users' ? picked : undefined,
    }),
    onSuccess: (result) => {
      toast(tr('Notification sent to {{count}} people.', { count: result.recipientCount }))
      onClose()
    },
  })
  const choose = (next: BroadcastTarget) => { setTarget(next); setPicked([]) }
  const toggle = (id: ID) => setPicked((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id]))

  return (
    <Modal open onClose={onClose} title={tr('Send a notification')} onSubmit={() => { if (ready && !send.isPending) send.mutate() }}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{tr('Cancel')}</Button>
        <Button type="submit" variant="primary" loading={send.isPending} disabled={!ready}>{tr('Send')}</Button>
      </>}>
      <Segmented<BroadcastTarget> label={tr('Recipients')} value={target} onChange={choose}
        options={[{ value: 'all', label: tr('Everyone') }, { value: 'roles', label: tr('Roles') }, { value: 'users', label: tr('People') }]} />
      {targets.isError ? <ErrorState error={targets.error} retry={() => void targets.refetch()} />
        : targets.isPending ? <Skeleton className="h-20" />
        : nobody ? <p className="text-sm text-muted">{tr('There is nobody else in this project yet.')}</p>
        : target !== 'all' && (
          <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto">
            {options.map((o) => (
              <li key={o.id}>
                <label className="flex items-center gap-2.5 text-sm">
                  <input type="checkbox" className="check" checked={picked.includes(o.id)} onChange={() => toggle(o.id)} />
                  <span className="min-w-0 break-words">{o.label}</span>
                </label>
              </li>
            ))}
            {!options.length && <li className="text-sm text-muted">{tr('Nothing to choose from.')}</li>}
          </ul>
        )}
      <Textarea label={tr('Message')} rows={4} maxLength={BROADCAST_MAX_LENGTH} value={message} onChange={(e) => setMessage(e.target.value)} required data-autofocus />
      <p className="text-xs text-muted">{message.length}/{BROADCAST_MAX_LENGTH}</p>
      <FormError error={send.error} />
    </Modal>
  )
}
