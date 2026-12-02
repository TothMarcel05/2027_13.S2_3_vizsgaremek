import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { CalendarDays, CheckSquare, Building2, File, Folder, FolderKanban, Lock, RotateCcw, Trash2, X } from 'lucide-react'
import { storageFeatures, storageKeys, storageService, trashService } from '../../api/storage'
import type { TrashItem } from '../../api/types'
import { useAction, usePeople, useWorkspace } from '../../lib/data'
import { fmtDate, timeAgo } from '../../lib/utils'
import { Button, EmptyState, ErrorState, PageHeader, Segmented, SkeletonGrid } from '../../components/ui/core'
import { useConfirm } from '../../components/ui/overlay'

const ICONS = { project: FolderKanban, task: CheckSquare, file: File, folder: Folder, event: CalendarDays, workspace: Building2 }
const DAY = 86_400_000
/** When the item stops being restorable. */
const expiryOf = (item: TrashItem) => (item.expiresAt ? Date.parse(item.expiresAt) : Date.parse(item.deletedAt) + 30 * DAY)
export const daysLeft = (item: TrashItem) => Math.max(0, Math.ceil((expiryOf(item) - Date.now()) / DAY))

function Countdown({ days }: { days: number }) {
  const urgent = days <= 5
  return (
    <span className="relative grid size-11 shrink-0 place-items-center" title={`${days} days until permanent deletion`}>
      <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="18" cy="18" r="15.5" fill="none" stroke="var(--line)" strokeWidth="3" />
        <motion.circle cx="18" cy="18" r="15.5" fill="none" stroke={urgent ? 'var(--danger)' : 'var(--accent)'} strokeWidth="3" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: days / 30 }} transition={{ duration: 0.9, ease: 'easeOut' }} />
      </svg>
      <span className={`text-xs font-semibold ${urgent ? 'text-danger' : ''}`}>{days}d</span>
    </span>
  )
}

export function Trash() {
  const { workspace } = useWorkspace()
  const people = usePeople()
  const confirm = useConfirm()
  const [filter, setFilter] = useState<'all' | TrashItem['type']>('all')
  const accessQuery = useQuery({ queryKey: storageKeys.access(workspace.id), queryFn: () => storageService.access(workspace.id) })
  const allowed = accessQuery.data?.trash === true
  const query = useQuery({ queryKey: storageKeys.trash(workspace.id), queryFn: () => trashService.list(workspace.id), enabled: allowed })
  const restore = useAction((item: TrashItem) => trashService.restore(workspace.id, item), { success: 'Restored' })
  const purge = useAction((id: string) => trashService.purge(id), { success: 'Deleted permanently' })
  const all = query.data ?? []
  const shown = all.filter((i) => filter === 'all' || i.type === filter).sort((a, b) => daysLeft(a) - daysLeft(b))
  const types = [...new Set(all.map((i) => i.type))]
  const header = <PageHeader eyebrow={workspace.name} title="Trash" description={storageFeatures.purge
    ? 'Deleted items stay here for 30 days, then they’re removed for good.'
    : 'Deleted files, folders, projects and workspaces that you created or own. They can be restored for 30 days.'} />
  if (accessQuery.data && !allowed) {
    return <>{header}<div className="card"><EmptyState icon={<Lock size={20} />} title="No access to the trash">Your role in this workspace can’t view or restore deleted items.</EmptyState></div></>
  }
  return (
    <>
      {header}
      <div className="mb-4">
        <Segmented label="Filter by type" value={filter} onChange={setFilter} options={[
          { value: 'all', label: 'All', count: all.length },
          ...types.map((t) => ({ value: t, label: <span className="capitalize">{t}s</span>, count: all.filter((i) => i.type === t).length })),
        ]} />
      </div>
      {accessQuery.isError ? <ErrorState error={accessQuery.error} retry={() => accessQuery.refetch()} />
        : query.isError ? <ErrorState error={query.error} retry={() => query.refetch()} />
        : query.isPending ? <SkeletonGrid count={4} className="space-y-2.5" item="h-16" />
        : !shown.length ? <div className="card"><EmptyState icon={<Trash2 size={20} />} title="Trash is empty">{storageFeatures.purge ? 'Deleted projects, tasks, files and events show up here.' : 'Deleted files, folders and projects show up here.'}</EmptyState></div>
        : (
          <ul className="flex flex-col gap-2.5">
            <AnimatePresence>
              {shown.map((item, i) => {
                const Icon = ICONS[item.type]
                return (
                  <motion.li key={item.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: i * 0.04 } }} exit={{ opacity: 0, x: 60 }} className="row-card flex flex-wrap items-center gap-3 p-3">
                    <span className="empty-icon !size-10"><Icon size={17} /></span>
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="truncate text-sm font-semibold" title={item.name}>{item.name}</p>
                      <p className="break-words text-xs text-muted"><span className="capitalize">{item.type}</span> · deleted {timeAgo(item.deletedAt)}{item.deletedBy && <> by {people.get(item.deletedBy)?.name ?? 'a former member'}</>} · {storageFeatures.purge ? 'removed on' : 'restorable until'} {fmtDate(new Date(expiryOf(item)).toISOString())}</p>
                    </div>
                    <Countdown days={daysLeft(item)} />
                    <Button variant="outline" size="sm" icon={<RotateCcw size={14} />} loading={restore.isPending && restore.variables?.id === item.id} disabled={item.canRestore === false} onClick={() => restore.mutate(item)}>Restore</Button>
                    {storageFeatures.purge && <Button variant="ghost" size="sm" icon={<X size={15} />} aria-label={`Delete ${item.name} permanently`} title="Delete permanently" onClick={async () => {
                      if (await confirm({ title: 'Delete permanently?', message: `“${item.name}” will be gone for good. This can’t be undone.`, confirmLabel: 'Delete forever', danger: true })) purge.mutate(item.id)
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
