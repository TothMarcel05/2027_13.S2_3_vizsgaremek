import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronLeft, ChevronRight, Plus, Trash2, X } from 'lucide-react'
import { calendarService, eventDeleteNote, eventDeleteToast } from '../../api/planner'
import { projectApi } from '../../api/services'
import type { CalendarEvent, Project, Task } from '../../api/types'
import { useAction, useWorkspace } from '../../lib/data'
import { addDays, cn, fmtDate, fmtTime, sameDay, startOfDay, toDateTimeInput, useMediaQuery } from '../../lib/utils'
import { Button, ErrorState, FormError, Input, PageHeader, Segmented, Select, Textarea, hueStyle } from '../../components/ui/core'
import { Modal, useConfirm } from '../../components/ui/overlay'
import { DatePicker, DateTimePicker } from '../../components/ui/DatePicker'
import { useFieldValidation } from '../../components/ui/useFieldValidation'
import * as check from '../auth/validation'
import { useTasksByProject, useWorkspacePeople } from '../projects/hooks'
import { TaskDetailModal } from '../projects/TaskDetailModal'
import { DayView } from './DayView'
import { GanttView, type GanttFilter } from './GanttView'
import { AgendaView } from './AgendaView'
import { dateLocale, tr, useLanguage } from '../../i18n'

type Mode = 'day' | 'week' | 'month' | 'custom'
type Kind = 'calendar' | 'gantt'
const ymd = (d: Date) => toDateTimeInput(d).slice(0, 10)
const parseYmd = (v: string) => (v ? new Date(`${v}T00:00`) : null)
const HOUR_PX = 52
const weekdays = () => [tr('Mon'), tr('Tue'), tr('Wed'), tr('Thu'), tr('Fri'), tr('Sat'), tr('Sun')]
const monday = (d: Date) => addDays(startOfDay(d), -((d.getDay() + 6) % 7))

interface Draft { id?: string; title: string; description: string; location: string; projectId: string; start: string; end: string }
const draftFor = (day: Date, hour = 10): Draft => {
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour)
  return { title: '', description: '', location: '', projectId: '', start: toDateTimeInput(start), end: toDateTimeInput(new Date(start.getTime() + 3_600_000)) }
}
const draftOf = (e: CalendarEvent): Draft => ({ id: e.id, title: e.title, description: e.description, location: e.location, projectId: e.projectId ?? '', start: toDateTimeInput(new Date(e.start)), end: toDateTimeInput(new Date(e.end)) })

/** Events that overlap share the column width side by side. */
function layoutDay(events: CalendarEvent[]) {
  const lanes: number[] = []
  const placed = events.map((e) => {
    let lane = lanes.findIndex((end) => end <= Date.parse(e.start))
    if (lane === -1) lane = lanes.length
    lanes[lane] = Date.parse(e.end)
    return { e, lane }
  })
  return placed.map((p) => ({ ...p, lanes: lanes.length }))
}

export function CalendarView() {
  useLanguage()
  const { workspace } = useWorkspace()
  const narrow = useMediaQuery('(max-width: 800px)')
  const confirm = useConfirm()
  const [mode, setMode] = useState<Mode>('month')
  const [kind, setKind] = useState<Kind>('calendar')
  const [rangeFrom, setRangeFrom] = useState('')
  const [rangeTo, setRangeTo] = useState('')
  const [ganttFilter, setGanttFilter] = useState<GanttFilter>('all')
  const [taskOpen, setTaskOpen] = useState<Task | null>(null)
  const people = useWorkspacePeople()
  const [cursor, setCursor] = useState(() => startOfDay(new Date()))
  const [direction, setDirection] = useState(1)
  const [projectId, setProjectId] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [last, setLast] = useState<Draft>(() => draftFor(new Date()))
  const open = (d: Draft) => { setDraft(d); setLast(d); save.reset() }
  const form = draft ?? last
  const patch = (p: Partial<Draft>) => { setDraft({ ...form, ...p }); setLast({ ...form, ...p }) }
  // DateRequestDto: a 3–100 character title and both times.
  const validation = useFieldValidation({
    title: check.filled(form.title) ?? check.length(form.title.trim(), tr('Title'), 3, 100),
    start: check.filled(form.start),
    end: check.filled(form.end) ?? (Date.parse(form.end) < Date.parse(form.start) ? tr('The end can’t be before the start.') : null),
  }, !!draft)

  // The From–To range drives the Custom period and Gantt; without a valid one Gantt shows the month, Custom a week.
  const rf = parseYmd(rangeFrom), rt = parseYmd(rangeTo)
  const validRange = rf && rt && rt >= rf ? { from: rf, count: Math.round((rt.getTime() - rf.getTime()) / 86_400_000) + 1 } : null
  const rangeUsed = kind === 'gantt' || mode === 'custom'
  const range = rangeUsed ? validRange : null
  const view: 'gantt' | Mode = kind === 'gantt' ? 'gantt' : mode

  const monthDays = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()
  const offset = (new Date(cursor.getFullYear(), cursor.getMonth(), 1).getDay() + 6) % 7
  let first: Date, count: number
  if (range) { first = range.from; count = range.count }
  else if (kind === 'gantt') { first = new Date(cursor.getFullYear(), cursor.getMonth(), 1); count = monthDays }
  else if (mode === 'day') { first = cursor; count = 1 }
  else if (mode === 'week' || mode === 'custom') { first = monday(cursor); count = 7 }
  else { first = monday(new Date(cursor.getFullYear(), cursor.getMonth(), 1)); count = Math.ceil((offset + monthDays) / 7) * 7 }
  const days = Array.from({ length: count }, (_, i) => addDays(first, i))
  const from = first.toISOString(), to = addDays(first, count).toISOString()

  const projects = useQuery({ queryKey: ['projects', workspace.id], queryFn: () => projectApi.list(workspace.id) }).data ?? []
  const taskData = useTasksByProject(projects.map((p) => p.id))
  const allTasks = [...taskData.byProject.entries()].flatMap(([pid, list]) => (projectId && pid !== projectId ? [] : list))
  const deadlinesOn = (day: Date) => allTasks.filter((t) => t.dueDate && sameDay(new Date(`${t.dueDate}T00:00`), day)).map((task) => {
    const p = projects.find((x) => x.id === task.projectId)
    return { task, hue: p?.hue ?? 38, project: p?.name ?? '' }
  })
  const query = useQuery({
    queryKey: ['events', workspace.id, from, to, projectId],
    queryFn: () => calendarService.list(workspace.id, from, to, projectId || undefined),
    placeholderData: (prev) => prev,
  })
  const events = query.data ?? []
  const access = useQuery({ queryKey: ['events', workspace.id, 'access'], queryFn: () => calendarService.access(workspace.id) }).data
  const canManage = (id: string | null) => !id || (access?.canManage(id) ?? false)
  /** Existing project events are changed under their current project's permission. */
  const original = form.id ? events.find((e) => e.id === form.id) : undefined
  const locked = !!original && !canManage(original.projectId)
  const on = (day: Date) => events.filter((e) => sameDay(new Date(e.start), day))
  const hue = (e: CalendarEvent, list: Project[] = projects) => list.find((p) => p.id === e.projectId)?.hue ?? 38

  const save = useAction(() => {
    const data = { title: form.title, description: form.description, location: form.location, projectId: form.projectId || null,
      start: form.start ? new Date(form.start).toISOString() : '', end: form.end ? new Date(form.end).toISOString() : '' }
    return form.id ? calendarService.update(workspace.id, form.id, data) : calendarService.create(workspace.id, data)
  }, { success: tr('Event saved'), silentError: true, onSuccess: () => setDraft(null) })
  const remove = useAction((id: string) => calendarService.remove(workspace.id, id), { success: eventDeleteToast(), onSuccess: () => setDraft(null) })

  const step = (n: number) => {
    setDirection(n)
    if (range) {
      setRangeFrom(ymd(addDays(first, n * count)))
      setRangeTo(ymd(addDays(first, n * count + count - 1)))
    } else if (kind === 'calendar' && mode === 'day') setCursor(addDays(cursor, n))
    else if (kind === 'gantt' || mode === 'month') setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + n, 1))
    else setCursor(addDays(cursor, n * 7))
  }
  const goToday = () => {
    const t = startOfDay(new Date())
    setCursor(t)
    if (range) { setRangeFrom(ymd(t)); setRangeTo(ymd(addDays(t, count - 1))) }
  }
  const applyPreset = (n: number) => { const t = startOfDay(new Date()); setRangeFrom(ymd(t)); setRangeTo(ymd(addDays(t, n - 1))) }
  const clearRange = () => { setRangeFrom(''); setRangeTo('') }
  const pickPeriod = (m: Mode) => {
    if (m === 'custom' && !validRange) applyPreset(14)
    setMode(m)
  }
  const lastDay = days[days.length - 1]
  const heading = range
    ? `${fmtDate(first.toISOString(), { day: 'numeric', month: 'short' })} – ${fmtDate(lastDay.toISOString(), { day: 'numeric', month: 'short', year: 'numeric' })}`
    : kind === 'calendar' && mode === 'day' ? fmtDate(cursor.toISOString(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      : kind === 'gantt' || mode === 'month' ? cursor.toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' })
        : `${fmtDate(days[0].toISOString())} – ${fmtDate(days[6].toISOString(), { day: 'numeric', month: 'short', year: 'numeric' })}`

  // The week grid stretches to fit anything outside office hours.
  const startHour = Math.min(8, ...events.map((e) => new Date(e.start).getHours()))
  const endHour = Math.max(19, ...events.map((e) => new Date(e.end).getHours() + 1))
  const hours = Array.from({ length: Math.min(24, endHour) - startHour }, (_, i) => startHour + i)

  const chip = (e: CalendarEvent, compact = false) => (
    <motion.button layout key={e.id} type="button" className={cn('event-chip', compact && 'event-chip-dot')} title={e.title} aria-label={compact ? e.title : undefined} style={hueStyle(hue(e))} onClick={(ev) => { ev.stopPropagation(); open(draftOf(e)) }} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}>
      <span className="opacity-70 max-md:hidden">{fmtTime(e.start)}</span> <span className={cn('truncate', compact && 'sr-only')}>{e.title}</span>
    </motion.button>
  )

  return (
    <>
      <PageHeader eyebrow={workspace.name} title={tr('Calendar')} description={tr('Deadlines, reviews and everything in between.')}
        actions={<Button variant="primary" icon={<Plus size={15} />} onClick={() => open(draftFor(new Date()))}>{tr('New event')}</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" icon={<ChevronLeft size={17} />} aria-label={range ? tr('Previous range') : mode === 'day' ? tr('Previous day') : mode === 'week' ? tr('Previous week') : tr('Previous month')} onClick={() => step(-1)} />
          <Button variant="outline" size="sm" onClick={goToday}>{tr('Today')}</Button>
          <Button variant="ghost" size="sm" icon={<ChevronRight size={17} />} aria-label={range ? tr('Next range') : mode === 'day' ? tr('Next day') : mode === 'week' ? tr('Next week') : tr('Next month')} onClick={() => step(1)} />
        </div>
        <h2 className="display min-w-0 break-words text-2xl" aria-live="polite">{heading}</h2>
        <div className="ms-auto flex min-w-0 flex-wrap items-center gap-2">
          <Select aria-label={tr('Filter by project')} className="!w-auto max-w-48" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">{tr('All projects')}</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          {kind === 'gantt' && <Segmented<GanttFilter> className="!w-fit" label={tr('Gantt items')} value={ganttFilter} onChange={setGanttFilter}
            options={[{ value: 'all', label: tr('All items') }, { value: 'tasks', label: tr('Tasks') }, { value: 'events', label: tr('Events') }]} />}
          {kind === 'calendar' && <Segmented<Mode> className="!w-fit" label={tr('Period')} value={mode} onChange={pickPeriod}
            options={[{ value: 'day', label: tr('Day') }, { value: 'week', label: tr('Week') }, { value: 'month', label: tr('Month') }, { value: 'custom', label: tr('Custom') }]} />}
          <Segmented<Kind> className="!w-fit" label={tr('Calendar or Gantt')} value={kind} onChange={setKind}
            options={[{ value: 'calendar', label: tr('Calendar') }, { value: 'gantt', label: tr('Gantt') }]} />
        </div>
      </div>
      {rangeUsed && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2">
          <span className="eyebrow !mb-0">{kind === 'gantt' ? tr('Range (optional)') : tr('Range')}</span>
          <DatePicker aria-label={tr('From date')} className="!w-40 !min-h-9" value={rangeFrom} max={rangeTo || undefined} onChange={(e) => setRangeFrom(e.target.value)} />
          <span className="text-muted">–</span>
          <DatePicker aria-label={tr('To date')} className="!w-40 !min-h-9" value={rangeTo} min={rangeFrom || undefined} onChange={(e) => setRangeTo(e.target.value)} />
          <div className="flex items-center gap-1">
            {[7, 14, 30].map((n) => <Button key={n} variant="outline" size="sm" onClick={() => applyPreset(n)}>{tr('{{days}}d', { days: n })}</Button>)}
            {(rangeFrom || rangeTo) && <Button variant="ghost" size="sm" icon={<X size={14} />} onClick={clearRange}>{kind === 'gantt' ? tr('Reset') : tr('Clear')}</Button>}
          </div>
          {(rangeFrom || rangeTo) && !validRange && <p className="text-xs text-muted">{tr('Pick a start date and an end date on or after it.')}</p>}
        </div>
      )}

      {query.isError ? <ErrorState error={query.error} retry={() => query.refetch()} /> : (
        <div className="card relative overflow-hidden">
          {query.isFetching && <div className="loading-line" />}
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={`${view}-${from}`} className="min-w-0" initial={{ opacity: 0, x: direction * 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: direction * -24 }} transition={{ duration: 0.2 }}>
              {view === 'gantt' ? (
                <GanttView days={days} projects={projects} tasksByProject={taskData.byProject} events={events} filter={ganttFilter} projectId={projectId}
                  avatarOf={people.avatarOf} onEvent={(e) => open(draftOf(e))} onTask={setTaskOpen} />
              ) : view === 'day' ? (
                <DayView day={days[0]} events={events} deadlines={deadlinesOn(days[0])} hue={hue}
                  onSlot={(d, h) => open(draftFor(d, h))} onEvent={(e) => open(draftOf(e))} onTask={setTaskOpen} />
              ) : view === 'custom' ? (
                <AgendaView days={days} resetKey={`${from}|${count}|${projectId}`} events={events} tasks={allTasks} projects={projects} avatarOf={people.avatarOf}
                  onEvent={(e) => open(draftOf(e))} onTask={setTaskOpen} onAdd={(d) => open(draftFor(d))} />
              ) : view === 'month' ? (
                <div className="grid grid-cols-7">
                  {weekdays().map((d) => <div key={d} className="eyebrow border-b border-line px-2 py-2 text-center">{d}</div>)}
                  {days.map((day) => {
                    const list = on(day)
                    const limit = narrow ? 3 : 3
                    return (
                      <div key={day.toISOString()} className={cn('day-cell', day.getMonth() !== cursor.getMonth() && 'day-out')} onClick={() => open(draftFor(day))}>
                        <button type="button" className={cn('day-num', sameDay(day, new Date()) && 'day-today')} aria-label={tr('Add event on {{value}}', { value: fmtDate(day.toISOString(), { day: 'numeric', month: 'long' }) })}>{day.getDate()}</button>
                        {list.slice(0, limit).map((e) => chip(e, narrow))}
                        {list.length > limit && <button type="button" className="link text-start text-[0.68rem]" onClick={(e) => { e.stopPropagation(); setCursor(day); setMode('week') }}>+{list.length - limit}<span className="max-sm:hidden">{' '}{tr('more')}</span></button>}
                      </div>
                    )
                  })}
                </div>
              ) : narrow ? (
                <ul className="divide-y divide-line">
                  {days.map((day) => (
                    <li key={day.toISOString()} className="flex gap-3 p-3">
                      <button type="button" className={cn('day-num !size-9 shrink-0', sameDay(day, new Date()) && 'day-today')} onClick={() => open(draftFor(day))} aria-label={tr('Add event on {{value}}', { value: fmtDate(day.toISOString()) })}>{day.getDate()}</button>
                      <div className="flex min-w-0 flex-1 flex-col gap-1"><span className="eyebrow">{fmtDate(day.toISOString(), { weekday: 'long' })}</span>{on(day).map((e) => chip(e))}{!on(day).length && <span className="text-xs text-muted">{tr('No events')}</span>}</div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="overflow-x-auto">
                  <div className="min-w-[44rem]">
                    <div className="grid grid-cols-[3.5rem_repeat(7,1fr)] border-b border-line">
                      <span />
                      {days.map((d, i) => <div key={i} className="border-s border-line py-2 text-center"><span className="eyebrow">{weekdays()[i]}</span><span className={cn('day-num mx-auto mt-1', sameDay(d, new Date()) && 'day-today')}>{d.getDate()}</span></div>)}
                    </div>
                    <div className="grid grid-cols-[3.5rem_repeat(7,1fr)]">
                      <div>{hours.map((h) => <div key={h} style={{ height: HOUR_PX }} className="pe-2 pt-1 text-end text-[0.68rem] text-muted">{String(h).padStart(2, '0')}:00</div>)}</div>
                      {days.map((day) => (
                        <div key={day.toISOString()} className="relative border-s border-line">
                          {hours.map((h) => <button key={h} type="button" tabIndex={-1} aria-label={tr('Add event {{value}} at {{h}}:00', { value: fmtDate(day.toISOString()), h })} style={{ height: HOUR_PX }} className="hour-slot" onClick={() => open(draftFor(day, h))} />)}
                          {layoutDay(on(day)).map(({ e, lane, lanes }) => {
                            const s = new Date(e.start)
                            const top = (s.getHours() - startHour + s.getMinutes() / 60) * HOUR_PX
                            const height = Math.max(24, Math.min((Date.parse(e.end) - s.getTime()) / 3_600_000 * HOUR_PX, hours.length * HOUR_PX - top) - 3)
                            return (
                              <motion.button key={e.id} type="button" className="week-event" style={{ ...hueStyle(hue(e)), top, height, left: `calc(${(lane / lanes) * 100}% + 2px)`, width: `calc(${100 / lanes}% - 4px)` }} onClick={() => open(draftOf(e))} title={e.title} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                                <strong className="block truncate">{e.title}</strong><span className="opacity-70">{fmtTime(e.start)}</span>
                              </motion.button>
                            )
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      )}

      <TaskDetailModal taskId={taskOpen?.id ?? null} projectId={taskOpen?.projectId ?? null} onClose={() => setTaskOpen(null)} />

      <Modal open={!!draft} onClose={() => setDraft(null)} onSubmit={() => { if (!locked && validation.valid && !save.isPending) save.mutate() }} title={form.id ? tr('Edit event') : tr('New event')}
        footer={<>
          {form.id && <Button variant="ghost" className="me-auto text-danger" disabled={locked} icon={<Trash2 size={15} />} onClick={async () => {
            if (await confirm({ title: tr('Delete this event?'), message: `“${form.title}” ${eventDeleteNote()}`, confirmLabel: tr('Delete event'), danger: true })) remove.mutate(form.id!)
          }}>{tr('Delete')}</Button>}
          <Button variant="ghost" onClick={() => setDraft(null)}>{tr('Cancel')}</Button>
          <Button type="submit" variant="primary" loading={save.isPending} disabled={locked || !validation.valid}>{form.id ? tr('Save changes') : tr('Create event')}</Button>
        </>}>
        <Input label={tr('Title')} value={form.title} onChange={(e) => patch({ title: e.target.value })} data-autofocus maxLength={100} required {...validation.field('title')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <DateTimePicker label={tr('Starts')} value={form.start} onChange={(e) => {
            const length = Date.parse(form.end) - Date.parse(form.start)
            const next = Date.parse(e.target.value)
            patch({ start: e.target.value, ...(next && length > 0 ? { end: toDateTimeInput(new Date(next + length)) } : {}) })
          }} required {...validation.field('start')} />
          <DateTimePicker label={tr('Ends')} value={form.end} onChange={(e) => patch({ end: e.target.value })} required {...validation.field('end')} />
        </div>
        <Select label={tr('Project')} value={form.projectId} onChange={(e) => patch({ projectId: e.target.value })}>
          <option value="">{tr('No project')}</option>
          {projects.filter((p) => canManage(p.id) || p.id === form.projectId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        {locked && <p className="text-xs text-muted">{tr('You can view this project event but not change it.')}</p>}
        <Input label={tr('Location')} value={form.location} onChange={(e) => patch({ location: e.target.value })} placeholder={tr('Room or call link')} />
        <Textarea label={tr('Notes')} value={form.description} onChange={(e) => patch({ description: e.target.value })} />
        <FormError error={save.error} />
      </Modal>
    </>
  )
}
