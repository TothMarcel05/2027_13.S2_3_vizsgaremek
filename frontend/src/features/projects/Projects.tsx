import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { AnimatePresence, motion } from 'framer-motion'
import { FolderKanban, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import type { Project, ProjectStatus } from '../../api/types'
import { useWorkspace } from '../../lib/data'
import { fmtDate } from '../../lib/utils'
import { MOTION } from '../../lib/motion'
import { Badge, Button, Card, EmptyState, ErrorState, FormError, PageHeader, PROJECT_STATUS, Progress, Segmented, SkeletonGrid, hueStyle } from '../../components/ui/core'
import { ProjectBadge } from '../../components/ui/ProjectBadge'
import { useConfirm } from '../../components/ui/overlay'
import { progressOf, useDeleteProject, useProjectAccess, useProjects, useTasksByProject } from './hooks'
import { deleteProjectMessage, ProjectFormModal } from './ProjectModals'
import { tr, useLanguage } from '../../i18n'

export function Projects() {
  useLanguage()
  const { workspace } = useWorkspace()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState<'all' | ProjectStatus>('all')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Project | null>(null)
  const creating = params.get('new') === '1'
  const setCreating = (v: boolean) => setParams(v ? { new: '1' } : {}, { replace: true })

  const query = useProjects()
  const all = query.data ?? []
  const tasks = useTasksByProject(all.map((p) => p.id))
  const access = useProjectAccess()
  const canCreate = access.can('project.create')
  const createHint = !access.isPending && !canCreate ? tr('Your role can’t create projects in this workspace.') : undefined
  const remove = useDeleteProject()
  const shown = all.filter((p) => (filter === 'all' ? p.status !== 'archived' : p.status === filter) && p.name.toLowerCase().includes(search.toLowerCase()))
  const newButton = (label: string, primary = false) => (
    <Button variant={primary ? 'primary' : 'soft'} icon={primary ? <Plus size={15} /> : undefined} disabled={!canCreate} title={createHint} onClick={() => setCreating(true)}>{label}</Button>
  )

  return (
    <>
      <PageHeader eyebrow={workspace.name} title={tr('Projects')} description={tr('Every initiative your team is working on.')}
        actions={newButton(tr('New project'), true)} />
      {access.error && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <FormError error={new Error(tr('Your permissions couldn’t be checked, so editing is off. {{message}}', { message: access.error.message }))} />
          <Button size="sm" onClick={access.retry}>{tr('Try again')}</Button>
        </div>
      )}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-full overflow-x-auto">
          <Segmented label={tr('Filter by status')} value={filter} onChange={setFilter} options={[
            { value: 'all', label: tr('All'), count: all.filter((p) => p.status !== 'archived').length },
            ...Object.entries(PROJECT_STATUS).map(([k, v]) => ({ value: k as ProjectStatus, label: v.label, count: all.filter((p) => p.status === k).length })),
          ]} />
        </div>
        <label className="search-box"><Search size={15} /><input aria-label={tr('Search projects')} placeholder={tr('Search projects')} value={search} onChange={(e) => setSearch(e.target.value)} /></label>
      </div>

      {query.isError && !query.data ? <ErrorState error={query.error} retry={() => void query.refetch()} />
        : query.isPending ? <SkeletonGrid item="h-48" />
        : !shown.length ? (
          <div className="card">
            <EmptyState icon={<FolderKanban size={20} />} title={all.length ? tr('No projects match') : tr('No projects yet')} action={canCreate ? newButton(tr('Create a project')) : undefined}>
              {all.length ? tr('Try another filter or search.') : canCreate ? tr('Start something new.') : tr('Projects created in this workspace appear here.')}
            </EmptyState>
          </div>
        ) : (
          <motion.div layout className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <AnimatePresence mode="popLayout">
              {shown.map((p, i) => {
                const mine = tasks.byProject.get(p.id)
                const progress = progressOf(mine ?? [])
                const canEdit = access.can('project.edit', p.id)
                const canDelete = access.can('project.delete', p.id)
                return (
                  <motion.div key={p.id} layout initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i, 8) * MOTION.stagger } }} exit={{ opacity: 0, scale: 0.96 }} transition={MOTION.spring}>
                    <Card hover className="relative flex h-full flex-col gap-3 p-5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="project-dot" style={hueStyle(p.hue)}><FolderKanban size={16} /></span>
                          <ProjectBadge code={p.code} color={p.color} />
                        </span>
                        <span className="shrink-0"><Badge tone={PROJECT_STATUS[p.status].tone} dot>{PROJECT_STATUS[p.status].label}</Badge></span>
                      </div>
                      <div>
                        {/* The link stretches over the card; the buttons below sit above it. */}
                        <h2 className="card-title line-clamp-2 break-words" title={p.name}><Link to={`/projects/${p.id}`} className="after:absolute after:inset-0">{p.name}</Link></h2>
                        <p className="mt-1 line-clamp-2 break-words text-sm text-muted" title={p.description}>{p.description}</p>
                      </div>
                      <div className="mt-auto space-y-2.5 pt-1">
                        <div className="flex flex-wrap justify-between gap-x-2 gap-y-0.5 text-xs text-muted">
                          <span>{mine ? tr('{{done}} of {{total}} tasks ready', { done: progress.done, total: progress.total }) : tasks.error ? tr('Tasks unavailable') : tr('Loading tasks…')}</span>
                          <span>{p.deadline ? tr('Due {{value}}', { value: fmtDate(p.deadline) }) : tr('No deadline')}</span>
                        </div>
                        <Progress value={progress.value} hue={p.hue} />
                        {(canEdit || canDelete) && (
                          <div className="flex justify-end gap-1">
                            {canEdit && <Button size="sm" variant="ghost" className="relative z-10" icon={<Pencil size={14} />} aria-label={tr('Edit “{{name}}”', { name: p.name })} title={tr('Edit project')} onClick={() => setEditing(p)} />}
                            {canDelete && <Button size="sm" variant="ghost" className="relative z-10" icon={<Trash2 size={14} />} aria-label={tr('Delete “{{name}}”', { name: p.name })} title={tr('Delete project')}
                              disabled={remove.isPending} onClick={async () => {
                                if (await confirm({ title: tr('Delete project?'), message: deleteProjectMessage(p.name), confirmLabel: tr('Delete project'), danger: true })) remove.mutate(p.id)
                              }} />}
                          </div>
                        )}
                      </div>
                    </Card>
                  </motion.div>
                )
              })}
            </AnimatePresence>
          </motion.div>
        )}

      <ProjectFormModal target={creating && canCreate ? 'new' : editing}
        onClose={() => { if (creating) setCreating(false); setEditing(null) }}
        onCreated={(id) => navigate(`/projects/${id}`)} />
    </>
  )
}
