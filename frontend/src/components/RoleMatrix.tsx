import { Fragment, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, Lock, Plus, Trash2 } from 'lucide-react'
import { useAction } from '../lib/data'
import { cn } from '../lib/utils'
import { Button, FormError, Input } from './ui/core'
import { Modal, useConfirm } from './ui/overlay'
import { tr, useLanguage } from '../i18n'

export interface MatrixRole {
  id: string
  name: string
  permissions: string[]
  /** Shown but not editable (default roles, or a role the caller may not change). */
  locked?: boolean
  /** Tooltip explaining why the role is locked. */
  lockedHint?: string
  /** Only roles that can be deleted get a delete button. */
  deletable?: boolean
}

export interface MatrixPermission { key: string; label: string; group: string }

interface Props<R extends MatrixRole> {
  roles: R[]
  permissions: MatrixPermission[]
  onSave: (draft: R[]) => Promise<unknown>
  onCreate?: (name: string, description: string) => Promise<unknown>
  onDelete?: (role: R) => Promise<unknown>
  /** Admin roles carry a description; workspace roles do not. */
  withDescription?: boolean
  /** False hides "New role" and disables every cell. */
  canEdit?: boolean
}

/** The permission matrix shared by the global Admin panel and the Workspace "Roles & permissions" tab. */
export function RoleMatrix<R extends MatrixRole>({ roles, permissions, onSave, onCreate, onDelete, withDescription = false, canEdit = true }: Props<R>) {
  useLanguage()
  const confirm = useConfirm()
  const [draft, setDraft] = useState(roles)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ name: '', description: '' })
  useEffect(() => {
    // Keep unsaved toggles when the server list changes (for example after adding a role).
    setDraft((current) => roles.map((r) => current.find((c) => c.id === r.id) ?? r))
  }, [roles])
  const key = (r: R) => [...r.permissions].sort().join('|')
  const changes = draft.reduce((n, r) => {
    const saved = new Set(roles.find((x) => x.id === r.id)?.permissions)
    return n + permissions.filter((p) => saved.has(p.key) !== r.permissions.includes(p.key)).length
  }, 0)
  const save = useAction(() => onSave(draft), { success: tr('Permissions saved') })
  const add = useAction(() => onCreate!(form.name, form.description), { success: tr('Role created'), silentError: true, onSuccess: () => { setAdding(false); setForm({ name: '', description: '' }) } })
  const remove = useAction((r: R) => onDelete!(r), { success: tr('Role deleted') })
  const set = (roleId: string, keys: string[], on: boolean) =>
    setDraft((d) => d.map((r) => (r.id !== roleId ? r : { ...r, permissions: on ? [...new Set([...r.permissions, ...keys])] : r.permissions.filter((p) => !keys.includes(p)) })))
  const groups = [...new Set(permissions.map((p) => p.group))]
  const editable = (r: R) => canEdit && !r.locked

  return (
    <>
      {canEdit && onCreate && <div className="mb-3 flex justify-end"><Button variant="outline" icon={<Plus size={15} />} onClick={() => setAdding(true)}>{tr('New role')}</Button></div>}
      <section className="card overflow-x-auto">
        <table className="data-table matrix">
          <thead>
            <tr>
              <th>{tr('Permission')}</th>
              {draft.map((r) => (
                <th key={r.id} className="!text-center">
                  <span className="flex items-center justify-center gap-1" title={r.locked ? r.lockedHint : r.name}>
                    <span className="max-w-32 truncate">{r.name}</span>
                    {r.locked && <Lock size={11} aria-label={r.lockedHint ?? tr('Locked')} />}
                    {canEdit && r.deletable && onDelete && (
                      <button type="button" className="text-muted hover:text-danger" aria-label={tr('Delete role {{name}}', { name: r.name })} title={tr('Delete role')} disabled={remove.isPending}
                        onClick={async () => {
                          if (await confirm({ title: tr('Delete {{name}}?', { name: r.name }), message: tr('The role is removed from this workspace. Roles still assigned to someone can’t be deleted.'), confirmLabel: tr('Delete role'), danger: true })) remove.mutate(r)
                        }}><Trash2 size={12} /></button>
                    )}
                  </span>
                  <span className="block text-[0.68rem] font-normal normal-case tracking-normal text-muted">{tr('{{total}}/{{total2}} granted', { total: r.permissions.length, total2: permissions.length })}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const inGroup = permissions.filter((p) => p.group === g)
              return (
                <Fragment key={g}>
                  <tr className="matrix-group">
                    <td>{g}</td>
                    {draft.map((r) => {
                      const all = inGroup.every((p) => r.permissions.includes(p.key))
                      return <td key={r.id} className="text-center">{editable(r) && <button type="button" className="link text-[0.7rem]" onClick={() => set(r.id, inGroup.map((p) => p.key), !all)} aria-label={all ? tr('Clear all {{group}} permissions for {{name}}', { group: g, name: r.name }) : tr('Grant all {{group}} permissions for {{name}}', { group: g, name: r.name })}>{all ? tr('Clear all') : tr('Grant all')}</button>}</td>
                    })}
                  </tr>
                  {inGroup.map((p) => (
                    <tr key={p.key}>
                      <td><p className="font-medium">{p.label}</p><code className="text-[0.7rem] text-muted">{p.key}</code></td>
                      {draft.map((r) => {
                        const on = r.permissions.includes(p.key)
                        const changed = on !== !!roles.find((x) => x.id === r.id)?.permissions.includes(p.key)
                        return (
                          <td key={r.id} className="text-center">
                            <motion.button type="button" role="checkbox" aria-checked={on} aria-label={`${r.name}: ${p.label}`} title={r.locked ? r.lockedHint : undefined} disabled={!editable(r)} whileTap={{ scale: 0.8 }} onClick={() => set(r.id, [p.key], !on)} className={cn('matrix-cell', on && 'matrix-on', changed && 'matrix-changed')}>
                              <AnimatePresence initial={false}>{on && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }}><Check size={14} strokeWidth={3} /></motion.span>}</AnimatePresence>
                            </motion.button>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </section>
      <AnimatePresence>
        {draft.some((r) => roles.find((x) => x.id === r.id) && key(r) !== key(roles.find((x) => x.id === r.id)!)) && (
          <motion.div className="save-bar" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}>
            <span className="text-sm">{tr('{{count}} unsaved changes', { count: changes })}</span>
            <Button size="sm" variant="ghost" className="!text-inherit" onClick={() => setDraft(roles)}>{tr('Discard')}</Button>
            <Button size="sm" variant="primary" loading={save.isPending} onClick={() => save.mutate()}>{tr('Save permissions')}</Button>
          </motion.div>
        )}
      </AnimatePresence>
      {onCreate && (
        <Modal open={adding} onClose={() => setAdding(false)} onSubmit={() => add.mutate()} title={tr('New role')}
          footer={<><Button variant="ghost" onClick={() => setAdding(false)}>{tr('Cancel')}</Button><Button type="submit" variant="primary" loading={add.isPending}>{tr('Create role')}</Button></>}>
          <Input label={tr('Role name')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-autofocus />
          {withDescription && <Input label={tr('Description')} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />}
          <FormError error={add.error} />
        </Modal>
      )}
    </>
  )
}
