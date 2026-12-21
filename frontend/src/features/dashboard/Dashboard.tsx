import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { ArrowRight, CalendarDays, CheckCircle2, Cloud, FolderKanban, MapPin } from 'lucide-react'
import { dashboardService } from '../../api/planner'
import type { CalendarEvent, DashboardData, Project, Task } from '../../api/types'
import { useMe, useWorkspace } from '../../lib/data'
import { daysUntil, dueLabel, fmtBytes, fmtDate, fmtTime, extractGivenName } from '../../lib/utils'
import { Button, Card, EmptyState, ErrorState, Item, PageHeader, PriorityBadge, Progress, SectionTitle, Skeleton, SkeletonGrid, Stagger, TASK_STATUS, hueStyle } from '../../components/ui/core'
import { progressOf, useProjectAccess, useProjects, useTasksByProject } from '../projects/hooks'
import { TaskDetailModal } from '../projects/TaskDetailModal'
import { tr, useLanguage } from '../../i18n'

const greeting = () => { const h = new Date().getHours(); return h < 12 ? tr('Good morning') : h < 18 ? tr('Good afternoon') : tr('Good evening') }
/** Greeting with the user's given name in either language ("Jó reggelt, Eszter" / "Good morning, Eszter"). */
const greetingTitle = (name: string | undefined) => {
  const given = extractGivenName(name ?? '')
  return given ? `${greeting()}, ${given}` : greeting()
}
const STORAGE_TONES = ['#c87d55', '#7f9a7b', '#d3a965', '#b9ac98']

/** Share of the quota in use; an unset quota counts as empty. */
const percent = ({ used, limit }: { used: number; limit: number }) => (limit > 0 ? Math.round((used / limit) * 100) : 0)

const more = (to: string, label: string) => <Link to={to} className="link flex items-center gap-1 text-sm">{label} <ArrowRight size={13} /></Link>

function ProjectCard({ p, tasks }: { p: Project; tasks: Task[] | undefined }) {
  useLanguage()
  const progress = progressOf(tasks ?? [])
  return (
    <Link to={`/projects/${p.id}`} className="block h-full">
      <Card hover className="flex h-full flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <span className="project-dot" style={hueStyle(p.hue)}><FolderKanban size={15} /></span>
          <span className="shrink-0 text-xs text-muted">{p.deadline ? tr('Due {{value}}', { value: fmtDate(p.deadline) }) : tr('No deadline')}</span>
        </div>
        <div>
          <h3 className="card-title line-clamp-2 break-words" title={p.name}>{p.name}</h3>
          <p className="mt-1 line-clamp-2 break-words text-sm text-muted" title={p.description}>{p.description}</p>
        </div>
        <div className="mt-auto space-y-2">
          <Progress value={progress.value} hue={p.hue} />
          <p className="text-end text-xs text-muted">{tasks ? tr('{{done}} of {{total}} tasks ready', { done: progress.done, total: progress.total }) : tr('Tasks not loaded')}</p>
        </div>
      </Card>
    </Link>
  )
}

function TaskRows({ tasks, projects, onOpen }: { tasks: Task[]; projects: Project[]; onOpen: (t: Task) => void }) {
  useLanguage()
  if (!tasks.length) return <EmptyState icon={<CheckCircle2 size={18} />} title={tr('Nothing on your plate')}>{tr('Open tasks assigned to you or reserved by you show up here.')}</EmptyState>
  return (
    <Stagger className="divide-y divide-line">
      {tasks.map((t) => (
        <Item key={t.id}>
          <button type="button" className="list-row w-full text-start" onClick={() => onOpen(t)}>
            <span className={`status-ring tone-${TASK_STATUS[t.status].tone}`} aria-label={TASK_STATUS[t.status].label} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium" title={t.title}>{t.title}</span>
              <span className="block truncate text-xs text-muted" title={projects.find((p) => p.id === t.projectId)?.name}>{projects.find((p) => p.id === t.projectId)?.name ?? TASK_STATUS[t.status].label}</span>
            </span>
            <span className="hidden sm:block"><PriorityBadge value={t.priority} /></span>
            <span className={`w-24 shrink-0 text-end text-xs ${t.dueDate && daysUntil(t.dueDate) <= 0 ? 'font-semibold text-danger' : 'text-muted'}`}>{dueLabel(t.dueDate)}</span>
          </button>
        </Item>
      ))}
    </Stagger>
  )
}

function EventRows({ events }: { events: CalendarEvent[] }) {
  useLanguage()
  if (!events.length) return <EmptyState icon={<CalendarDays size={18} />} title={tr('No upcoming events')} />
  return (
    <Stagger className="flex flex-col">
      {events.map((e) => (
        <Item key={e.id}>
          <Link to="/calendar" className="list-row">
            <span className="date-chip"><span>{fmtDate(e.start, { month: 'short' })}</span><strong>{new Date(e.start).getDate()}</strong></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium" title={e.title}>{e.title}</span>
              <span className="flex min-w-0 items-center gap-1 text-xs text-muted"><span className="shrink-0">{fmtTime(e.start)}–{fmtTime(e.end)}</span>{e.location && <><MapPin size={11} className="ms-1 shrink-0" /><span className="truncate" title={e.location}>{e.location}</span></>}</span>
            </span>
          </Link>
        </Item>
      ))}
    </Stagger>
  )
}

function StorageBar({ storage }: { storage: DashboardData['storage'] }) {
  useLanguage()
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <p><span className="display text-3xl">{storage.used ? fmtBytes(storage.used) : '0 GB'}</span> <span className="text-sm text-muted">{storage.limit > 0 ? tr('of {{value}}', { value: fmtBytes(storage.limit) }) : tr('used')}</span></p>
        <span className="text-sm font-medium">{percent(storage)}%</span>
      </div>
      <div className="progress mt-3 flex !h-2.5 gap-px" role="img" aria-label={tr('Storage used by file type')}>
        {storage.breakdown.map((b, i) => (
          <motion.span key={b.label} style={{ background: STORAGE_TONES[i] }} initial={{ width: 0 }} animate={{ width: `${storage.limit > 0 ? Math.min(100, (b.bytes / storage.limit) * 100) : 0}%` }} transition={{ duration: 0.8, delay: 0.15 + i * 0.1, ease: 'easeOut' }} />
        ))}
      </div>
      {!storage.breakdown.length && <p className="mt-3 text-xs text-muted">{tr('No files yet.')}</p>}
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        {storage.breakdown.map((b, i) => (
          <li key={b.label} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: STORAGE_TONES[i] }} /><span className="min-w-0 flex-1 truncate text-muted">{tr(b.label)}</span><span className="shrink-0">{fmtBytes(b.bytes)}</span></li>
        ))}
      </ul>
    </div>
  )
}

function Panel({ id, title, action, children, className }: { id?: string; title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  useLanguage()
  return (
    <Item className={className}>
      <section id={id} className="card h-full scroll-mt-4 p-4 sm:p-5">
        <SectionTitle title={title} action={action} />
        {children}
      </section>
    </Item>
  )
}

const RowsSkeleton = () => (
  <div className="space-y-2.5" role="status" aria-label={tr('Loading')}><Skeleton className="h-11" /><Skeleton className="h-11" /><Skeleton className="h-11" /></div>
)

/** Greeting, stat cards and a two-column bento grid. Each part loads and fails on its own. */
export function Dashboard() {
  useLanguage()
  const { workspace } = useWorkspace()
  const navigate = useNavigate()
  const me = useMe()
  const [openTask, setOpenTask] = useState<{ id: string; projectId: string } | null>(null)

  const projects = useProjects()
  const all = projects.data ?? []
  const active = all.filter((p) => p.status === 'active')
  const tasks = useTasksByProject(all.filter((p) => p.status !== 'archived').map((p) => p.id))
  const mine = [...tasks.byProject.values()].flat()
    .filter((t) => t.assigneeId === me?.id && t.status !== 'ready')
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
  const access = useProjectAccess()
  const sample = useQuery({ queryKey: ['dashboard', workspace.id], queryFn: () => dashboardService.get(workspace.id) })

  const projectsReady = projects.isSuccess
  const tasksReady = projectsReady && !!me && !tasks.isPending && !tasks.error
  const storage = sample.data?.storage
  const stats = [
    { label: tr('Active projects'), value: projectsReady ? active.length : '—', icon: FolderKanban, to: '/projects' },
    { label: tr('My open tasks'), value: tasksReady ? mine.length : '—', icon: CheckCircle2, scrollTo: 'dashboard-my-tasks' },
    { label: tr('Due this week'), value: tasksReady ? mine.filter((t) => t.dueDate && daysUntil(t.dueDate) <= 7).length : '—', icon: CalendarDays, to: '/calendar' },
    { label: tr('Storage used'), value: storage ? `${percent(storage)}%` : '—', icon: Cloud, to: '/files' },
  ]
  const taskError = projects.error ?? tasks.error

  return (
    <>
      <PageHeader eyebrow={workspace.name} title={greetingTitle(me?.name)} description={tr('Here’s what needs your attention today.')}
        actions={<Button variant="primary" icon={<FolderKanban size={15} />} disabled={!access.can('project.create')} onClick={() => navigate('/projects?new=1')}>{tr('New project')}</Button>} />
      <Stagger className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:col-span-3 lg:grid-cols-4">
          {stats.map((s) => {
            const body = (
              <Card hover className="flex h-full items-center justify-between gap-2 p-4">
                <div className="min-w-0"><p className="text-xs leading-tight text-muted">{s.label}</p><p className="display mt-1 text-3xl">{s.value}</p></div>
                <span className="empty-icon shrink-0 max-[525px]:hidden"><s.icon size={17} /></span>
              </Card>
            )
            const scrollTo = s.scrollTo
            return (
              <Item key={s.label}>
                {s.to ? <Link to={s.to} className="block h-full cursor-pointer text-start">{body}</Link>
                  : <button type="button" className="block h-full w-full cursor-pointer text-start" onClick={() => document.getElementById(scrollTo ?? '')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{body}</button>}
              </Item>
            )
          })}
        </div>
        <Item className="lg:col-span-3">
          <SectionTitle title={tr('Active projects')} action={more('/projects', tr('All projects'))} />
          {projects.isError && !projects.data ? <div className="card"><ErrorState error={projects.error} retry={() => void projects.refetch()} /></div>
            : projects.isPending ? <SkeletonGrid count={3} item="h-44" />
            : active.length ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{active.map((p) => <ProjectCard key={p.id} p={p} tasks={tasks.byProject.get(p.id)} />)}</div>
            : <div className="card"><EmptyState icon={<FolderKanban size={18} />} title={tr('No active projects yet')} /></div>}
        </Item>
        <Panel id="dashboard-my-tasks" title={tr('My tasks')} className="lg:col-span-2 lg:row-span-2">
          {taskError ? <ErrorState error={taskError} retry={() => { void projects.refetch(); tasks.refetch() }} />
            : !tasksReady ? <RowsSkeleton />
            : <TaskRows tasks={mine} projects={all} onOpen={(t) => setOpenTask({ id: t.id, projectId: t.projectId })} />}
        </Panel>
        <Panel title={tr('Upcoming')} action={more('/calendar', tr('Calendar'))}>
          {sample.isError ? <ErrorState error={sample.error} retry={() => void sample.refetch()} />
            : !sample.data ? <RowsSkeleton /> : <EventRows events={sample.data.events} />}
        </Panel>
        <Panel title={tr('Storage')} action={more('/files', tr('Files'))}>
          {storage ? <StorageBar storage={storage} /> : sample.isError ? <p className="text-sm text-muted">{tr('Storage figures aren’t available.')}</p> : <Skeleton className="h-24" />}
        </Panel>
      </Stagger>
      <TaskDetailModal taskId={openTask?.id ?? null} projectId={openTask?.projectId ?? null} onClose={() => setOpenTask(null)} />
    </>
  )
}
