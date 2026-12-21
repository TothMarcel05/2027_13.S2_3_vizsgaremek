import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, CheckSquare, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import type { CalendarEvent, ID, Project, Task, TaskStatus } from '../../api/types'
import { cn, fmtDate, sameDay, startOfDay } from '../../lib/utils'
import { Avatar, Button, EmptyState, TASK_STATUS, hueStyle } from '../../components/ui/core'
import { dateLocale, tr, useLanguage } from '../../i18n'

const DAY_MS = 86_400_000
const LEFT_PX = 248
/** The name column on a phone, so the timeline keeps most of the width. */
const LEFT_PX_NARROW = 150
/** Columns rendered at once; longer ranges are paged so the DOM stays small. */
const WINDOW_DAYS = 60
export type GanttFilter = 'all' | 'tasks' | 'events'

const STATUS_DOT: Record<TaskStatus, string> = { planning: '#b8aea0', in_progress: '#c0804a', ready: '#7a9a73' }

interface Item {
  key: string
  kind: 'task' | 'event'
  title: string
  start: Date
  end: Date
  group: string
  hue: number
  dot: string
  assigneeId: ID | null
  tip: string
  open: () => void
}

type Avatars = (id: ID | null | undefined) => { name: string; hue: number; avatarUrl?: string | null } | undefined

const dayIndex = (d: Date, first: Date) => Math.round((startOfDay(d).getTime() - first.getTime()) / DAY_MS)

export function GanttView({ days: allDays, projects, tasksByProject, events, filter, projectId, avatarOf, onEvent, onTask }: {
  days: Date[]
  projects: Project[]
  tasksByProject: Map<ID, Task[]>
  events: CalendarEvent[]
  filter: GanttFilter
  projectId: ID
  avatarOf: Avatars
  onEvent: (e: CalendarEvent) => void
  onTask: (t: Task) => void
}) {
  useLanguage()
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [win, setWin] = useState({ key: '', idx: 0 })
  const key = `${allDays[0]?.getTime()}|${allDays.length}`
  const pages = Math.max(1, Math.ceil(allDays.length / WINDOW_DAYS))
  const idx = Math.min(win.key === key ? win.idx : 0, pages - 1)
  const days = useMemo(() => (pages === 1 ? allDays : allDays.slice(idx * WINDOW_DAYS, (idx + 1) * WINDOW_DAYS)), [allDays, pages, idx])
  const first = startOfDay(days[0])
  // Short ranges stretch their day columns to fill the card instead of leaving an empty band on the right.
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  const [boxW, setBoxW] = useState(0)
  useEffect(() => {
    if (!box) return
    const ro = new ResizeObserver(([entry]) => { if (entry) setBoxW(entry.contentRect.width) })
    ro.observe(box)
    return () => ro.disconnect()
  }, [box])
  const leftPx = boxW > 0 && boxW < 560 ? LEFT_PX_NARROW : LEFT_PX
  const baseColPx = days.length > 120 ? 18 : days.length > 60 ? 26 : 36
  const colPx = Math.max(baseColPx, Math.floor((boxW - leftPx) / Math.max(1, days.length)))
  const width = days.length * colPx
  // Read once per mount: rendering stays pure, and the view is rebuilt on every visit.
  const [today] = useState(() => new Date())
  const todayIdx = dayIndex(today, first)

  const groups = useMemo(() => {
    const out: { id: string; name: string; hue: number; items: Item[] }[] = []
    const range = (a: Date, b: Date) => b.getTime() >= a.getTime() ? [a, b] : [b, a]
    const keep = (a: Date, b: Date) => dayIndex(b, first) >= 0 && dayIndex(a, first) < days.length

    for (const p of projects) {
      if (projectId && p.id !== projectId) continue
      const items: Item[] = []
      if (filter !== 'events') {
        for (const t of tasksByProject.get(p.id) ?? []) {
          const created = t.createdAt ? new Date(t.createdAt) : null
          const due = t.dueDate ? new Date(`${t.dueDate}T00:00`) : null
          const anchor = created ?? due
          if (!anchor) continue
          const [start, end] = range(created ?? due!, due ?? created!)
          if (!keep(start, end)) continue
          items.push({
            key: `t-${t.id}`, kind: 'task', title: t.title, start, end, group: p.id, hue: p.hue, dot: STATUS_DOT[t.status],
            assigneeId: t.assigneeId, open: () => onTask(t),
            tip: `${t.title}\n${TASK_STATUS[t.status].label} · ${fmtDate(start.toISOString())} – ${fmtDate(end.toISOString())}`,
          })
        }
      }
      if (filter !== 'tasks') {
        for (const e of events.filter((e) => e.projectId === p.id)) {
          const start = new Date(e.start), end = new Date(e.end)
          if (!keep(start, end)) continue
          items.push({
            key: `e-${e.id}`, kind: 'event', title: e.title, start, end, group: p.id, hue: p.hue, dot: `hsl(${p.hue} 45% 52%)`,
            assigneeId: e.createdBy ?? null, open: () => onEvent(e),
            tip: `${e.title}\n${fmtDate(e.start)} – ${fmtDate(e.end)}${e.location ? `\n${e.location}` : ''}`,
          })
        }
      }
      if (items.length) out.push({ id: p.id, name: p.name, hue: p.hue, items: items.sort((a, b) => a.start.getTime() - b.start.getTime()) })
    }
    if (filter !== 'tasks' && !projectId) {
      const items = events.filter((e) => !e.projectId && keep(new Date(e.start), new Date(e.end))).map((e): Item => ({
        key: `e-${e.id}`, kind: 'event', title: e.title, start: new Date(e.start), end: new Date(e.end), group: 'workspace', hue: 38,
        dot: 'hsl(38 45% 52%)', assigneeId: e.createdBy ?? null, open: () => onEvent(e),
        tip: `${e.title}\n${fmtDate(e.start)} – ${fmtDate(e.end)}${e.location ? `\n${e.location}` : ''}`,
      }))
      if (items.length) out.push({ id: 'workspace', name: tr('Workspace events'), hue: 38, items: items.sort((a, b) => a.start.getTime() - b.start.getTime()) })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects, tasksByProject, events, filter, projectId, days, onEvent, onTask])

  if (!groups.length) {
    return <EmptyState icon={<CalendarDays size={22} />} title={tr('Nothing in this window')}>{tr('Tasks (created → due) and events in the selected dates appear here.')}</EmptyState>
  }

  const toggle = (id: string) => setCollapsed((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n })
  const months: { label: string; span: number }[] = []
  days.forEach((d) => {
    const label = d.toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' })
    const last = months[months.length - 1]
    if (last?.label === label) last.span += 1; else months.push({ label, span: 1 })
  })
  const weekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6

  const stepBar = pages > 1 && (
    <div className="flex items-center justify-between gap-2 border-b border-line bg-bg/60 px-3 py-2">
      <Button variant="outline" size="sm" icon={<ChevronLeft size={15} />} disabled={idx === 0} onClick={() => setWin({ key, idx: idx - 1 })}>{tr('Earlier')}</Button>
      <span className="min-w-0 truncate text-xs text-muted">{tr('{{value}} – {{value2}} · window', { value: fmtDate(days[0].toISOString(), { day: 'numeric', month: 'short', year: 'numeric' }), value2: fmtDate(days[days.length - 1].toISOString(), { day: 'numeric', month: 'short', year: 'numeric' }) })}{' '}{idx + 1}{' '}{tr('of {{pages}}', { pages })}</span>
      <Button variant="outline" size="sm" disabled={idx >= pages - 1} onClick={() => setWin({ key, idx: idx + 1 })}>{tr('Later')}{' '}<ChevronRight size={15} /></Button>
    </div>
  )

  return (
    <div className="min-w-0">
    {stepBar}
    <div ref={setBox} className="max-w-full overflow-x-auto" dir="ltr">
      <div className="relative" style={{ width: leftPx + width }}>
        {/* header */}
        <div className="sticky top-0 z-20 flex border-b border-line bg-surface">
          <div className="sticky left-0 z-30 flex shrink-0 items-end border-r border-line bg-surface px-3 pb-2" style={{ width: leftPx }}>
            <span className="eyebrow !mb-0">{tr('Task / event')}</span>
          </div>
          <div style={{ width }}>
            <div className="flex">{months.map((m) => <div key={m.label} className="truncate border-l border-line px-2 pt-1.5 text-[0.7rem] font-semibold" style={{ width: m.span * colPx }}>{m.span * colPx > 70 ? m.label : ''}</div>)}</div>
            <div className="flex">{days.map((d) => (
              <div key={d.getTime()} style={{ width: colPx }} className={cn('border-l border-line/60 py-1 text-center text-[0.65rem] text-muted', weekend(d) && 'bg-sand/40', sameDay(d, today) && '!font-bold !text-ink')}>
                {colPx >= 26 ? d.getDate() : d.getDate() % 5 === 0 ? d.getDate() : ''}
              </div>
            ))}</div>
          </div>
        </div>

        {/* body */}
        <div className="relative">
          <div className="pointer-events-none absolute inset-y-0 z-0" style={{ left: leftPx, width }} aria-hidden>
            {days.map((d, i) => weekend(d) && <div key={i} className="absolute inset-y-0 bg-sand/40" style={{ left: i * colPx, width: colPx }} />)}
            {todayIdx >= 0 && todayIdx < days.length && <div className="absolute inset-y-0 w-px" style={{ left: todayIdx * colPx + colPx / 2, background: 'var(--danger)' }} />}
          </div>
          {groups.map((g) => {
            const shut = collapsed.has(g.id)
            return (
              <div key={g.id}>
                <div className="relative z-10 flex border-b border-line">
                  <button type="button" onClick={() => toggle(g.id)} aria-expanded={!shut}
                    className="sticky left-0 z-10 flex min-w-0 shrink-0 items-center gap-2 border-r border-line bg-bg px-3 py-2 text-left text-sm font-semibold" style={{ width: leftPx, ...hueStyle(g.hue) }}>
                    {shut ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: `hsl(${g.hue} 45% 52%)` }} />
                    <span className="truncate" title={g.name}>{g.name}</span>
                    <span className="ml-auto text-xs font-normal text-muted">{g.items.length}</span>
                  </button>
                  <div style={{ width }} />
                </div>
                {!shut && g.items.map((it) => {
                  const a = Math.max(0, dayIndex(it.start, first))
                  const b = Math.min(days.length - 1, dayIndex(it.end, first))
                  const left = a * colPx + 2
                  const w = Math.max(colPx - 4, (b - a + 1) * colPx - 4)
                  const who = avatarOf(it.assigneeId)
                  return (
                    <div key={it.key} className="relative z-10 flex border-b border-line/60">
                      <button type="button" onClick={it.open} title={it.tip}
                        className="sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r border-line bg-surface px-3 py-1.5 text-left hover:bg-bg" style={{ width: leftPx }}>
                        <span className="size-2 shrink-0 rounded-full" style={{ background: it.dot }} />
                        {it.kind === 'task' ? <CheckSquare size={13} className="shrink-0 text-muted" /> : <CalendarDays size={13} className="shrink-0 text-muted" />}
                        <span className="min-w-0 flex-1 truncate text-[0.8rem]">{it.title}</span>
                        <Avatar user={who} size={20} />
                      </button>
                      <div className="relative h-9" style={{ width }}>
                        <button type="button" onClick={it.open} title={it.tip} style={{ ...hueStyle(it.hue), left, width: w }}
                          className={cn('absolute top-1.5 h-6 truncate rounded-md border px-1.5 text-left text-[0.68rem] font-medium leading-[1.3rem] transition-shadow hover:shadow-md',
                            it.kind === 'event' ? 'border-[hsl(var(--h)_45%_52%)] bg-[hsl(var(--h)_48%_84%)]' : 'border-[hsl(var(--h)_40%_70%)] bg-[hsl(var(--h)_48%_94%)]')}>
                          <span className="text-[hsl(var(--h)_38%_22%)]">{w > 60 ? it.title : ''}</span>
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
    </div>
    </div>
  )
}
