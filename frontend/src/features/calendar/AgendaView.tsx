import { useState } from 'react'
import { CalendarDays, CheckSquare, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import type { CalendarEvent, ID, Project, Task } from '../../api/types'
import { cn, fmtDate, fmtTime, sameDay } from '../../lib/utils'
import { Avatar, Button, EmptyState, TASK_STATUS, hueStyle } from '../../components/ui/core'
import { tr, useLanguage } from '../../i18n'
import { useToday } from '../../lib/useToday'

const STATUS_DOT = { planning: '#b8aea0', in_progress: '#c0804a', ready: '#7a9a73' } as const
type Avatars = (id: ID | null | undefined) => { name: string; hue: number; avatarUrl?: string | null } | undefined

/** A compact, day-grouped schedule for an arbitrary date range. */
const PAGE_SIZE = 10

export function AgendaView({ days, resetKey, events, tasks, projects, avatarOf, onEvent, onTask, onAdd }: {
  days: Date[]
  /** Changes whenever the range or a filter changes; the list then returns to page 1. */
  resetKey: string
  events: CalendarEvent[]
  tasks: Task[]
  projects: Project[]
  avatarOf: Avatars
  onEvent: (e: CalendarEvent) => void
  onTask: (t: Task) => void
  onAdd: (day: Date) => void
}) {
  useLanguage()
  const [pageState, setPageState] = useState({ key: resetKey, page: 0 })
  const today = useToday()
  const project = (id: ID | null) => projects.find((p) => p.id === id)
  const rows = days.map((day) => ({
    day,
    events: events.filter((e) => sameDay(new Date(e.start), day)),
    tasks: tasks.filter((t) => t.dueDate && sameDay(new Date(`${t.dueDate}T00:00`), day)),
  }))
  const total = rows.reduce((n, r) => n + r.events.length + r.tasks.length, 0)
  const active = rows.filter((r) => r.events.length || r.tasks.length)
  const pages = Math.max(1, Math.ceil(active.length / PAGE_SIZE))
  const page = Math.min(pageState.key === resetKey ? pageState.page : 0, pages - 1)
  const shown = active.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const go = (n: number) => setPageState({ key: resetKey, page: n })
  const span = `${fmtDate(days[0].toISOString(), { day: 'numeric', month: 'short' })} – ${fmtDate(days[days.length - 1].toISOString(), { day: 'numeric', month: 'short', year: 'numeric' })}`

  const pill = (p?: Project) => p && (
    <span className="max-w-32 truncate rounded-full px-2 py-0.5 text-[0.68rem] font-medium" style={{ ...hueStyle(p.hue), background: 'hsl(var(--h) 48% 92%)', color: 'hsl(var(--h) 38% 24%)' }} title={p.name}>{p.name}</span>
  )

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-bg/60 px-4 py-2.5">
        <p className="min-w-0 text-sm font-semibold">{span}<span className="font-normal text-muted"> · {tr('{{count}} days', { count: days.length })} · {tr('{{count}} items', { count: total })}</span></p>
      </div>
      {!shown.length ? (
        <EmptyState icon={<CalendarDays size={22} />} title={tr('Nothing scheduled in this range')}>{tr('Events and task deadlines in the selected dates appear here.')}</EmptyState>
      ) : (
        <ul className="flex flex-col gap-2 p-3">
          {shown.map(({ day, events: es, tasks: ts }) => {
            const isToday = sameDay(day, today)
            return (
              <li key={day.getTime()} className="flex min-w-0 gap-3 rounded-xl border border-line bg-surface p-3">
                <div className="flex w-14 shrink-0 flex-col items-center justify-center rounded-lg bg-bg py-1.5">
                  <span className="eyebrow !mb-0">{fmtDate(day.toISOString(), { weekday: 'short' })}</span>
                  <span className={cn('day-num !size-8 !self-center !text-sm', isToday && 'day-today')}>{day.getDate()}</span>
                  <span className="text-[0.65rem] uppercase text-muted">{fmtDate(day.toISOString(), { month: 'short' })}</span>
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                                    {es.map((e) => {
                    const p = project(e.projectId)
                    return (
                      <button key={e.id} type="button" onClick={() => onEvent(e)} title={e.title}
                        className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-start hover:bg-bg">
                        <span className="w-24 shrink-0 text-xs tabular-nums text-muted">{e.allDay ? tr('All day') : `${fmtTime(e.start)} – ${fmtTime(e.end)}`}</span>
                        <span className="size-2 shrink-0 rounded-full" style={{ background: `hsl(${p?.hue ?? 38} 45% 52%)` }} />
                        <span className="min-w-0 flex-1 truncate text-sm">{e.title}</span>
                        {pill(p)}
                        <Avatar user={avatarOf(e.createdBy ?? null)} size={20} />
                      </button>
                    )
                  })}
                  {ts.map((t) => (
                    <button key={t.id} type="button" onClick={() => onTask(t)} title={`${t.title} · ${TASK_STATUS[t.status].label}`}
                      className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-start hover:bg-bg">
                      <span className="flex w-24 shrink-0 items-center gap-1 text-xs text-muted"><CheckSquare size={12} />{' '}{tr('Due')}</span>
                      <span className="size-2 shrink-0 rounded-full" style={{ background: STATUS_DOT[t.status] }} />
                      <span className="min-w-0 flex-1 truncate text-sm">{t.title}</span>
                      {pill(project(t.projectId))}
                      <Avatar user={avatarOf(t.assigneeId)} size={20} />
                    </button>
                  ))}
                  <button type="button" onClick={() => onAdd(day)} className="link mt-0.5 flex items-center gap-1 self-start px-2 text-xs"><Plus size={12} />{' '}{tr('Add event on {{value}}', { value: fmtDate(day.toISOString(), { day: 'numeric', month: 'short' }) })}</button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2">
          <Button variant="outline" size="sm" icon={<ChevronLeft size={15} />} disabled={page === 0} onClick={() => go(page - 1)}>{tr('Previous')}</Button>
          <span className="text-xs text-muted" aria-live="polite">{tr('Page')}{' '}{page + 1}{' '}{tr('of {{pages}}', { pages })}</span>
          <Button variant="outline" size="sm" disabled={page >= pages - 1} onClick={() => go(page + 1)}>{tr('Next')}{' '}<ChevronRight size={15} /></Button>
        </div>
      )}
    </div>
  )
}
