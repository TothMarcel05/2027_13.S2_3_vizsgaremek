import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Info, Lock, Plus, Search, Trash2 } from 'lucide-react'
import { useAction } from '../lib/data'
import { cn } from '../lib/utils'
import { Button, FormError, Input, Switch } from './ui/core'
import { Modal, useConfirm } from './ui/overlay'
import { useFieldValidation } from './ui/useFieldValidation'
import * as check from '../features/auth/validation'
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
  /** Global default role; defaults to `locked` when unset. */
  isDefault?: boolean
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
  /** False hides "New role" and disables every toggle. */
  canEdit?: boolean
}

interface PermissionInfo { title: string; description: string }

/** Human-readable copy for the known permission keys. Unknown keys fall back to the raw key. */
const permissionInfo = (key: string): PermissionInfo | undefined => {
  switch (key) {
    case 'calendar.manage': return { title: tr('Manage calendar'), description: tr('Create, edit and remove calendar events.') }
    case 'chat.room.create': return { title: tr('Create chat rooms'), description: tr('Start new chat rooms in the workspace.') }
    case 'comment.create': return { title: tr('Write comments'), description: tr('Comment on tasks, projects and files.') }
    case 'comment.delete': return { title: tr('Delete comments'), description: tr('Remove comments written by other people.') }
    case 'invitation.manage': return { title: tr('Manage invitations'), description: tr('Send, resend and cancel workspace invitations.') }
    case 'project.create': return { title: tr('Create projects'), description: tr('Start new projects in the workspace.') }
    case 'project.edit': return { title: tr('Edit projects'), description: tr('Change project details and settings.') }
    case 'project.delete': return { title: tr('Delete projects'), description: tr('Move projects to the trash.') }
    case 'project.notifications.send': return { title: tr('Send project notifications'), description: tr('Notify project members, roles or everyone in a project.') }
    case 'project.members.manage': return { title: tr('Manage project members'), description: tr('Add people to projects and remove them.') }
    case 'storage.read': return { title: tr('View files'), description: tr('Open and download files and folders.') }
    case 'storage.write': return { title: tr('Upload and edit files'), description: tr('Upload, rename and move files and folders.') }
    case 'storage.delete': return { title: tr('Delete files'), description: tr('Move files and folders to the trash.') }
    case 'storage.share': return { title: tr('Share files'), description: tr('Create share links and give others access.') }
    case 'storage.tags.manage': return { title: tr('Manage file tags'), description: tr('Create, rename and remove storage tags.') }
    case 'task.create': return { title: tr('Create tasks'), description: tr('Add new tasks to projects.') }
    case 'task.edit': return { title: tr('Edit tasks'), description: tr('Change task details, status and priority.') }
    case 'task.delete': return { title: tr('Delete tasks'), description: tr('Move tasks to the trash.') }
    case 'task.assign': return { title: tr('Assign tasks'), description: tr('Assign tasks to other members.') }
    case 'task.reserve': return { title: tr('Reserve tasks'), description: tr('Claim an open task for yourself.') }
    case 'trash.manage': return { title: tr('Manage trash'), description: tr('Restore or permanently delete trashed items.') }
    case 'workspace.manage': return { title: tr('Manage workspace'), description: tr('Rename the workspace and change its settings.') }
    case 'workspace.members.manage': return { title: tr('Manage members'), description: tr('Change member roles and remove members.') }
    case 'workspace.roles.manage': return { title: tr('Manage roles'), description: tr('Create roles and edit their permissions.') }
    case 'workspace.ownership.transfer': return { title: tr('Transfer ownership'), description: tr('Hand the workspace over to another member.') }
    default: return undefined
  }
}

const categoryLabel = (group: string): string => {
  switch (group) {
    case 'calendar': return tr('Calendar')
    case 'chat': return tr('Chat')
    case 'comment': return tr('Comment')
    case 'invitation': return tr('Invitation')
    case 'project': return tr('Project')
    case 'storage': return tr('Storage')
    case 'task': return tr('Task')
    case 'trash': return tr('Trash')
    case 'workspace': return tr('Workspace')
    case 'system': return tr('System')
    default: return group.charAt(0).toUpperCase() + group.slice(1)
  }
}

/** Master–detail role editor shared by the global Admin panel and the Workspace "Roles & permissions" tab. */
export function RoleMatrix<R extends MatrixRole>({ roles, permissions, onSave, onCreate, onDelete, withDescription = false, canEdit = true }: Props<R>) {
  const language = useLanguage()
  const confirm = useConfirm()
  const [draft, setDraft] = useState(roles)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ name: '', description: '' })
  const validation = useFieldValidation({ name: check.filled(form.name) }, adding)
  const [selectedId, setSelectedId] = useState<string | undefined>(roles[0]?.id)
  const [query, setQuery] = useState('')
  // A role just created: its name and the ids that existed before, so it can be selected once the list refreshes.
  const [created, setCreated] = useState<{ name: string; before: Set<string> } | null>(null)
  // Keep unsaved toggles when the server list changes (for example after adding a role).
  const [draftSource, setDraftSource] = useState(roles)
  if (draftSource !== roles) {
    setDraftSource(roles)
    setDraft((current) => roles.map((r) => current.find((c) => c.id === r.id) ?? r))
  }
  if (created) {
    const fresh = roles.filter((r) => !created.before.has(r.id))
    const match = fresh.find((r) => r.name.trim().toLowerCase() === created.name) ?? fresh[0]
    if (match) {
      setSelectedId(match.id)
      setQuery('')
      setCreated(null)
    }
  }

  const key = (r: R) => [...r.permissions].sort().join('|')
  const changes = draft.reduce((n, r) => {
    const saved = new Set(roles.find((x) => x.id === r.id)?.permissions)
    return n + permissions.filter((p) => saved.has(p.key) !== r.permissions.includes(p.key)).length
  }, 0)
  const save = useAction(() => onSave(draft), { success: tr('Permissions saved') })
  const add = useAction(async () => {
    // Taken before the request, so the new role is the one id missing from this set.
    const before = new Set(roles.map((r) => r.id))
    const name = form.name.trim().toLowerCase()
    const result = await onCreate!(form.name, form.description)
    setCreated({ name, before })
    return result
  }, { success: tr('Role created'), silentError: true, onSuccess: () => { setAdding(false); setForm({ name: '', description: '' }) } })
  const remove = useAction((r: R) => onDelete!(r), { success: tr('Role deleted') })
  const set = (roleId: string, keys: string[], on: boolean) =>
    setDraft((d) => d.map((r) => (r.id !== roleId ? r : { ...r, permissions: on ? [...new Set([...r.permissions, ...keys])] : r.permissions.filter((p) => !keys.includes(p)) })))
  const editable = (r: R) => canEdit && !r.locked

  const active = draft.find((r) => r.id === selectedId) ?? draft[0]
  const isDefault = (r: R) => r.isDefault ?? r.locked ?? false
  // Default roles follow the privilege hierarchy (not the alphabet); unknown defaults go last.
  const DEFAULT_ORDER = ['owner', 'admin', 'project manager', 'member', 'contributor', 'viewer']
  const rank = (r: R) => { const i = DEFAULT_ORDER.indexOf(r.name.trim().toLowerCase()); return i < 0 ? DEFAULT_ORDER.length : i }
  const defaults = draft.filter(isDefault).sort((a, b) => rank(a) - rank(b))
  const customs = draft.filter((r) => !isDefault(r))

  const needle = query.trim().toLowerCase()
  const cards = useMemo(() => {
    const groups = [...new Set(permissions.map((p) => p.group))]
    return groups
      .map((g) => ({
        group: g,
        all: permissions.filter((p) => p.group === g),
        shown: permissions.filter((p) => {
          if (p.group !== g) return false
          if (!needle) return true
          const info = permissionInfo(p.key)
          return [p.key, p.label, info?.title, info?.description, categoryLabel(g)].some((s) => s?.toLowerCase().includes(needle))
        }),
      }))
      .filter((c) => c.shown.length > 0)
    // categoryLabel/permissionInfo read the active language, so a language change must rebuild the cards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permissions, needle, language])

  const roleButton = (r: R) => (
    <button key={r.id} type="button" onClick={() => setSelectedId(r.id)} aria-pressed={r.id === active?.id} title={r.locked ? r.lockedHint : r.name}
      className={cn('role-item', r.id === active?.id && 'role-item-on')}>
      {r.locked && <Lock size={12} aria-hidden className="shrink-0 opacity-60" />}
      <span className="min-w-0 flex-1 truncate text-start">{r.name}</span>
      <span className="role-count">{r.permissions.length}/{permissions.length}</span>
    </button>
  )

  return (
    <>
      <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
        <aside className="card p-3 lg:sticky lg:top-4" aria-label={tr('Roles')}>
          {canEdit && onCreate && <Button className="mb-3 w-full" variant="outline" icon={<Plus size={15} />} onClick={() => setAdding(true)}>{tr('New role')}</Button>}
          {defaults.length > 0 && (
            <div className="mb-2">
              <p className="role-heading">{tr('Default roles')}</p>
              <div className="flex flex-wrap gap-1.5 lg:flex-col lg:gap-1">{defaults.map(roleButton)}</div>
            </div>
          )}
          <div>
            <p className="role-heading">{tr('Custom roles')}</p>
            {customs.length > 0
              ? <div className="flex flex-wrap gap-1.5 lg:flex-col lg:gap-1">{customs.map(roleButton)}</div>
              : <p className="px-1 text-xs text-muted">{tr('No custom roles yet.')}</p>}
          </div>
        </aside>

        {active && (
          <section className="min-w-0" aria-label={tr('Permissions for {{name}}', { name: active.name })}>
            <div className="card mb-3 p-4">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-display text-lg font-semibold">{active.name}</h2>
                  <p className="text-xs text-muted">{tr('{{total}} / {{total2}} granted', { total: active.permissions.length, total2: permissions.length })}</p>
                </div>
                <label className="relative block w-full min-w-55 sm:w-64 sm:flex-none">
                  <Search size={14} aria-hidden className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-muted" />
                  <input type="search" className="input !ps-8 !py-1.5 text-sm" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tr('Filter permissions')} aria-label={tr('Filter permissions')} />
                </label>
              </div>
              {editable(active) ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={active.permissions.length >= permissions.length} onClick={() => set(active.id, permissions.map((p) => p.key), true)}>{tr('Grant all')}</Button>
                  <Button size="sm" variant="outline" disabled={active.permissions.length === 0} onClick={() => set(active.id, permissions.map((p) => p.key), false)}>{tr('Clear all')}</Button>
                  {onDelete && active.deletable && (
                    <Button size="sm" variant="ghost" className="ms-auto !text-danger" icon={<Trash2 size={14} />} loading={remove.isPending}
                      onClick={async () => {
                        if (await confirm({ title: tr('Delete {{name}}?', { name: active.name }), message: tr('The role is removed from this workspace. Roles still assigned to someone can’t be deleted.'), confirmLabel: tr('Delete role'), danger: true })) remove.mutate(active)
                      }}>{tr('Delete role')}</Button>
                  )}
                </div>
              ) : (
                <p className="role-banner mt-3" role="note"><Info size={14} aria-hidden className="mt-0.5 shrink-0" />{active.lockedHint ?? tr('You can’t change this role.')}</p>
              )}
            </div>

            {cards.length === 0 ? (
              <p className="card p-6 text-center text-sm text-muted">{tr('No permissions match “{{query}}”.', { query })}</p>
            ) : (
              <div className="grid items-stretch gap-3 md:grid-cols-2">
                {cards.map((c) => {
                  const granted = c.all.filter((p) => active.permissions.includes(p.key)).length
                  const allOn = granted === c.all.length
                  return (
                    <div key={c.group} className="card perm-card h-full overflow-hidden">
                      <div className="perm-card-head">
                        <h3 className="text-sm font-semibold">{categoryLabel(c.group)}</h3>
                        <span className="role-count">{granted}/{c.all.length}</span>
                        {editable(active) && (
                          <button type="button" className="link ms-auto text-[0.72rem]" onClick={() => set(active.id, c.all.map((p) => p.key), !allOn)}
                            aria-label={allOn ? tr('Clear all {{group}} permissions for {{name}}', { group: categoryLabel(c.group), name: active.name }) : tr('Grant all {{group}} permissions for {{name}}', { group: categoryLabel(c.group), name: active.name })}>
                            {allOn ? tr('Clear all') : tr('Grant all')}
                          </button>
                        )}
                      </div>
                      <ul>
                        {c.shown.map((p) => {
                          const on = active.permissions.includes(p.key)
                          const changed = on !== !!roles.find((x) => x.id === active.id)?.permissions.includes(p.key)
                          const info = permissionInfo(p.key)
                          const title = info?.title ?? (p.label !== p.key ? p.label : undefined)
                          return (
                            <li key={p.key} className={cn('perm-row', changed && 'perm-row-changed')}>
                              <div className="min-w-0 flex-1">
                                {title && <p className="text-sm font-medium">{title}</p>}
                                {info && <p className="text-xs text-muted">{info.description}</p>}
                                {/* <code className="perm-key">{p.key}</code> */}
                              </div>
                              <Switch checked={on} disabled={!editable(active)} label={`${active.name}: ${title ?? p.key}`} onChange={(v) => set(active.id, [p.key], v)} />
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )}
      </div>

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
        <Modal open={adding} onClose={() => setAdding(false)} onSubmit={() => { if (validation.valid && !add.isPending) add.mutate() }} title={tr('New role')}
          footer={<><Button variant="ghost" onClick={() => setAdding(false)}>{tr('Cancel')}</Button><Button type="submit" variant="primary" loading={add.isPending} disabled={!validation.valid}>{tr('Create role')}</Button></>}>
          <Input label={tr('Role name')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-autofocus required {...validation.field('name')} />
          {withDescription && <Input label={tr('Description')} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />}
          <FormError error={add.error} />
        </Modal>
      )}
    </>
  )
}
