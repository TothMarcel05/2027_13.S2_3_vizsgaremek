import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { CalendarDays, CheckSquare, Building2, File, Folder, FolderKanban, Lock, RotateCcw, Trash2, X } from 'lucide-react'
import { ApiError } from '../../api/errors'
import { storageFeatures, storageKeys, storageService, trashService } from '../../api/storage'
import type { TrashItem } from '../../api/types'
import { useAction, usePeople, useWorkspace } from '../../lib/data'
import { fmtDate, timeAgo } from '../../lib/utils'
import { Button, EmptyState, ErrorState, PageHeader, Segmented, SkeletonGrid } from '../../components/ui/core'
import { useConfirm } from '../../components/ui/overlay'
import { tr, useLanguage } from '../../i18n'
import { fileVisual } from '../../lib/fileVisuals'

const ICONS = { project: FolderKanban, task: CheckSquare, file: File, folder: Folder, event: CalendarDays, workspace: Building2 }
const DAY = 86_400_000
/** When the item stops being restorable. */
const expiryOf = (item: TrashItem) => (item.expiresAt ? Date.parse(item.expiresAt) : Date.parse(item.deletedAt) + 30 * DAY)
export const daysLeft = (item: TrashItem) => Math.max(0, Math.ceil((expiryOf(item) - Date.now()) / DAY))

function Countdown({ days }: { days: number }) {
  useLanguage()
  const urgent = days <= 5
  return (
    <span className="relative grid size-11 shrink-0 place-items-center" title={tr('{{days}} days until permanent deletion', { days })}>
      <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="18" cy="18" r="15.5" fill="none" stroke="var(--line)" strokeWidth="3" />
        <motion.circle cx="18" cy="18" r="15.5" fill="none" stroke={urgent ? 'var(--danger)' : 'var(--accent)'} strokeWidth="3" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: days / 30 }} transition={{ duration: 0.9, ease: 'easeOut' }} />
      </svg>
      <span className={`text-xs font-semibold ${urgent ? 'text-danger' : ''}`}>{tr('{{days}}d', { days })}</span>
    </span>
  )
}

export function Trash() {
  useLanguage()
  const { workspace } = useWorkspace()
  const people = usePeople()
  const confirm = useConfirm()
  const [filter, setFilter] = useState<'all' | TrashItem['type']>('all')
  const accessQuery = useQuery({ queryKey: storageKeys.access(workspace.id), queryFn: () => storageService.access(workspace.id) })
  // Without the trash permission the server lists only the user's own files, and refuses if there are none.
  const query = useQuery({ queryKey: storageKeys.trash(workspace.id), queryFn: () => trashService.list(workspace.id), enabled: !!accessQuery.data })
  const refused = accessQuery.data?.trash === false && query.error instanceof ApiError && query.error.status === 403
  const restore = useAction((item: TrashItem) => trashService.restore(workspace.id, item), { success: tr('Restored') })
  const purge = useAction((id: string) => trashService.purge(id), { success: tr('Deleted permanently') })
  const all = query.data ?? []
  const shown = all.filter((i) => filter === 'all' || i.type === filter).sort((a, b) => daysLeft(a) - daysLeft(b))
  const types = [...new Set(all.map((i) => i.type))]
  const header = <PageHeader eyebrow={workspace.name} title={tr('Trash')} description={storageFeatures.purge
    ? tr('Deleted items stay here for 30 days, then they’re removed for good.')
    : tr('Deleted files, folders, projects and workspaces that you created or own. They can be restored for 30 days.')} />
  if (refused) {
    return <>{header}<div className="card"><EmptyState icon={<Lock size={20} />} title={tr('No access to the trash')}>{tr('Your role in this workspace can’t view or restore deleted items.')}</EmptyState></div></>
  }
  return (
    <>
      {header}
      <div className="mb-4">
        <Segmented label={tr('Filter by type')} value={filter} onChange={setFilter} options={[
          { value: 'all', label: tr('All'), count: all.length },
          ...types.map((t) => ({ value: t, label: <span className="capitalize">{tr(`${t}s`)}</span>, count: all.filter((i) => i.type === t).length })),
        ]} />
      </div>
      {accessQuery.isError ? <ErrorState error={accessQuery.error} retry={() => accessQuery.refetch()} />
        : query.isError ? <ErrorState error={query.error} retry={() => query.refetch()} />
        : query.isPending ? <SkeletonGrid count={4} className="space-y-2.5" item="h-16" />
        : !shown.length ? <div className="card"><EmptyState icon={<Trash2 size={20} />} title={tr('Trash is empty')}>{storageFeatures.purge ? tr('Deleted projects, tasks, files and events show up here.') : tr('Deleted files, folders and projects show up here.')}</EmptyState></div>
        : (
          <ul className="flex flex-col gap-2.5">
            <AnimatePresence>
              {shown.map((item, i) => {
                const fv = item.type === 'file' ? fileVisual(item.name) : null
                const Icon = fv ? fv.Icon : ICONS[item.type]
                return (
                  <motion.li key={item.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: i * 0.04 } }} exit={{ opacity: 0, x: 60 }} className="row-card flex flex-wrap items-center gap-3 p-3">
                    <span className={fv ? `file-mini !size-10 ${fv.tone}` : 'empty-icon !size-10'}><Icon size={17} /></span>
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="truncate text-sm font-semibold" title={item.name}>{item.name}</p>
                      <p className="break-words text-xs text-muted"><span className="capitalize">{tr(item.type)}</span>{' '}{tr('· deleted {{value}}', { value: timeAgo(item.deletedAt) })}{item.deletedBy && <>{' '}{tr('by')}{' '}{people.get(item.deletedBy)?.name ?? tr('a former member')}</>} · {storageFeatures.purge ? tr('removed on') : tr('restorable until')} {fmtDate(new Date(expiryOf(item)).toISOString())}</p>
                    </div>
                    <Countdown days={daysLeft(item)} />
                    <Button variant="outline" size="sm" icon={<RotateCcw size={14} />} loading={restore.isPending && restore.variables?.id === item.id} disabled={item.canRestore === false} onClick={() => restore.mutate(item)}>{tr('Restore')}</Button>
                    {storageFeatures.purge && <Button variant="ghost" size="sm" icon={<X size={15} />} aria-label={tr('Delete {{name}} permanently', { name: item.name })} title={tr('Delete permanently')} onClick={async () => {
                      if (await confirm({ title: tr('Delete permanently?'), message: tr('“{{name}}” will be gone for good. This can’t be undone.', { name: item.name }), confirmLabel: tr('Delete forever'), danger: true })) purge.mutate(item.id)
                    }} />}
                  </motion.li>
                )
              })}
            </AnimatePresence>
          </ul>
        )}
    </>
  )
}
