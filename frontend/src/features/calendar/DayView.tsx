import { useEffect, useState } from 'react'
import { CheckSquare } from 'lucide-react'
import type { CalendarEvent, Task } from '../../api/types'
import { cn, fmtTime, sameDay } from '../../lib/utils'
import { hueStyle } from '../../components/ui/core'
import { tr, useLanguage } from '../../i18n'

export const DAY_START = 7
export const DAY_END = 21
const HOUR_PX = 52
const HOURS = Array.from({ length: DAY_END - DAY_START + 1 }, (_, i) => DAY_START + i)

const hoursOf = (d: Date) => d.getHours() + d.getMinutes() / 60

/** Overlapping events share the column width side by side. */
function layout(events: CalendarEvent[]) {
  const lanes: number[] = []
  const placed = events.map((e) => {
    let lane = lanes.findIndex((end) => end <= Date.parse(e.start))
    if (lane === -1) lane = lanes.length
    lanes[lane] = Date.parse(e.end)
    return { e, lane }
  })
  return placed.map((p) => ({ ...p, lanes: lanes.length }))
}

export interface DayDeadline { task: Task; hue: number; project: string }

export function DayView({ day, events, deadlines, hue, onSlot, onEvent, onTask }: {
  day: Date
  events: CalendarEvent[]
  deadlines: DayDeadline[]
  hue: (e: CalendarEvent) => number
  onSlot: (day: Date, hour: number) => void
  onEvent: (e: CalendarEvent) => void
  onTask: (t: Task) => void
}) {
  useLanguage()
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(id) }, [])

  const sameDayEvents = events.filter((e) => sameDay(new Date(e.start), day))
  // Events that don't sit inside the visible hours go to the strip, with their time.
  const inGrid = (e: CalendarEvent) => !e.allDay && hoursOf(new Date(e.start)) >= DAY_START && hoursOf(new Date(e.start)) < DAY_END + 1
  const timed = sameDayEvents.filter(inGrid)
  const strip = sameDayEvents.filter((e) => !inGrid(e))
  const isToday = sameDay(day, now)
  const nowTop = (hoursOf(now) - DAY_START) * HOUR_PX
  const showNow = isToday && nowTop >= 0 && nowTop <= HOURS.length * HOUR_PX

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-bg/60 px-3 py-2">
        <span className="eyebrow !mb-0 me-1 shrink-0">{tr('All day')}</span>
        {!strip.length && !deadlines.length && <span className="text-xs text-muted">{tr('Nothing without a specific hour.')}</span>}
        {strip.map((e) => (
          <button key={e.id} type="button" className="event-chip max-w-full" style={hueStyle(hue(e))} title={e.title} onClick={() => onEvent(e)}>
            {!e.allDay && <span className="opacity-70">{fmtTime(e.start)}</span>}<span className="truncate">{e.title}</span>
          </button>
        ))}
        {deadlines.map(({ task, hue: h, project }) => (
          <button key={task.id} type="button" className="event-chip max-w-full" style={hueStyle(h)} title={`${task.title} · due · ${project}`} onClick={() => onTask(task)}>
            <CheckSquare size={11} className="shrink-0 self-center" /><span className="truncate">{task.title}</span>
          </button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[18rem] grid-cols-[3.5rem_1fr]">
          <div>{HOURS.map((h) => <div key={h} style={{ height: HOUR_PX }} className="pe-2 pt-1 text-end text-[0.68rem] text-muted">{String(h).padStart(2, '0')}:00</div>)}</div>
          <div className="relative border-s border-line">
            {HOURS.map((h) => <button key={h} type="button" tabIndex={-1} aria-label={tr('Add event at {{h}}:00', { h })} style={{ height: HOUR_PX }} className="hour-slot" onClick={() => onSlot(day, h)} />)}
            {layout(timed).map(({ e, lane, lanes }) => {
              const s = new Date(e.start)
              const top = (hoursOf(s) - DAY_START) * HOUR_PX
              const endH = sameDay(new Date(e.end), s) ? hoursOf(new Date(e.end)) : DAY_END + 1
              const height = Math.max(24, Math.min((endH - hoursOf(s)) * HOUR_PX, HOURS.length * HOUR_PX - top) - 3)
              return (
                <button key={e.id} type="button" className="week-event" title={`${e.title}\n${fmtTime(e.start)} – ${fmtTime(e.end)}${e.location ? `\n${e.location}` : ''}`}
                  style={{ ...hueStyle(hue(e)), top, height, left: `calc(${(lane / lanes) * 100}% + 2px)`, width: `calc(${100 / lanes}% - 4px)` }} onClick={() => onEvent(e)}>
                  <strong className="block truncate">{e.title}</strong>
                  <span className={cn('opacity-70', height < 40 && 'sr-only')}>{fmtTime(e.start)} – {fmtTime(e.end)}</span>
                </button>
              )
            })}
            {showNow && (
              <div className="pointer-events-none absolute inset-x-0 z-[3] flex items-center" style={{ top: nowTop }} aria-hidden>
                <span className="-ms-1 size-2 rounded-full" style={{ background: 'var(--danger)' }} /><span className="h-px flex-1" style={{ background: 'var(--danger)' }} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
