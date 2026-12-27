import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { addDays, cn, sameDay, startOfDay, toDateTimeInput } from '../../lib/utils'
import { dateLocale, tr, useLanguage } from '../../i18n'
import { Button, Field, type ControlProps } from './core'

const GAP = 6
const EDGE = 8
const FALLBACK_TIME = '09:00'

/** `yyyy-mm-dd` of a local date, the value format of a native date input. */
const ymd = (d: Date) => toDateTimeInput(d).slice(0, 10)
const parse = (day: string) => (day ? new Date(`${day}T00:00`) : null)
/** The same day of another month, or that month's last day when it is shorter. */
const addMonths = (d: Date, n: number) => {
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate()
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last))
}
const now = () => new Date()
const monday = (d: Date) => addDays(d, -((d.getDay() + 6) % 7))
const pad = (n: number) => String(n).padStart(2, '0')

interface PickerProps {
  /** `yyyy-mm-dd`, or `yyyy-mm-ddThh:mm` with a time; empty when unset. */
  value: string
  /** Shaped like a change event, so handlers read `e.target.value`. */
  onChange: (e: { target: { value: string } }) => void
  onBlur?: () => void
  min?: string
  max?: string
  disabled?: boolean
  required?: boolean
  className?: string
  label?: string
  hint?: string
  error?: string | null
  'aria-label'?: string
}

/** A date field with a calendar that starts on Monday. */
export function DatePicker(props: PickerProps) {
  return <Labelled {...props} />
}

/** A date field with a calendar and hour and minute columns. */
export function DateTimePicker(props: PickerProps) {
  return <Labelled {...props} withTime />
}

function Labelled({ label, hint, error, ...props }: PickerProps & { withTime?: boolean }) {
  useLanguage()
  if (!label) return <Control {...props} />
  return (
    <Field label={label} hint={hint} error={error} required={props.required}>
      {(id, control) => <Control {...props} id={id} control={control} />}
    </Field>
  )
}

function Control({ value, onChange, onBlur, min, max, disabled, required, className, withTime, id, control, 'aria-label': label }:
  Omit<PickerProps, 'label' | 'hint' | 'error'> & { withTime?: boolean; id?: string; control?: ControlProps }) {
  useLanguage()
  const panelId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const [panel, setPanel] = useState<HTMLDivElement | null>(null)
  const [wantsOpen, setOpen] = useState(false)
  const [position, setPosition] = useState<CSSProperties>({ top: 0, left: 0 })
  const open = wantsOpen && !disabled
  const chosen = parse(value.slice(0, 10))
  const time = value.slice(11, 16)

  const emit = (next: string) => { if (next !== value) onChange({ target: { value: next } }) }
  const close = () => { setOpen(false); trigger.current?.focus() }
  const inside = (node: EventTarget | null) => node instanceof Node && (!!trigger.current?.contains(node) || !!panel?.contains(node))
  // Moving between the trigger and its panel is not leaving the field.
  const blur = (e: FocusEvent) => {
    if (inside(e.relatedTarget)) return
    setOpen(false)
    onBlur?.()
  }

  // Below the trigger, else above it, else as low as the window allows.
  useLayoutEffect(() => {
    if (!open || !panel) return
    const update = () => {
      if (!trigger.current) return
      const r = trigger.current.getBoundingClientRect()
      const width = panel.offsetWidth
      const height = panel.scrollHeight
      const below = window.innerHeight - r.bottom - GAP - EDGE
      const up = height > below && r.top - GAP - EDGE >= height
      const top = up ? r.top - GAP - height : height <= below ? r.bottom + GAP : Math.max(EDGE, window.innerHeight - height - EDGE)
      const start = getComputedStyle(trigger.current).direction === 'rtl' ? r.right - width : r.left
      setPosition({ top, left: Math.max(EDGE, Math.min(start, window.innerWidth - width - EDGE)), transformOrigin: up ? 'bottom' : 'top' })
    }
    update()
    // The month view and six-week grid differ in height.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    observer?.observe(panel)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => { observer?.disconnect(); window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true) }
  }, [open, panel])

  useEffect(() => {
    if (open) panel?.querySelector<HTMLElement>('[data-day][tabindex="0"]')?.focus({ preventScroll: true })
  }, [open, panel])

  // Covers browsers that don't focus a clicked button, where no blur would follow an outside click.
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      const node = e.target as Node
      if (!trigger.current?.contains(node) && !panel?.contains(node)) setOpen(false)
    }
    document.addEventListener('pointerdown', down, true)
    return () => document.removeEventListener('pointerdown', down, true)
  }, [open, panel])

  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) return
    // Stops here, so a surrounding dialog doesn't close or move the focus too.
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
    else if (e.key === 'Tab' && panel) {
      e.stopPropagation()
      const items = [...panel.querySelectorAll<HTMLElement>('button:not(:disabled):not([tabindex="-1"])')]
      const at = items.indexOf(document.activeElement as HTMLElement)
      const next = items[at < 0 ? 0 : (at + (e.shiftKey ? -1 : 1) + items.length) % items.length]
      e.preventDefault()
      next?.focus()
    }
  }

  const today = ymd(now())
  const allowed = (day: string) => (!min || day >= min.slice(0, 10)) && (!max || day <= max.slice(0, 10))
  const join = (day: string, at: string) => (withTime ? `${day}T${at}` : day)
  const pickDay = (day: string) => {
    emit(join(day, time || FALLBACK_TIME))
    if (!withTime) close()
  }
  const pickToday = () => {
    emit(join(today, time || toDateTimeInput(now()).slice(11)))
    if (!withTime) close()
  }
  const pickTime = (hour: string, minute: string) => emit(`${value.slice(0, 10) || today}T${hour}:${minute}`)

  // `required` isn't a button attribute; the label's asterisk and the field's own validation carry it.
  const { required: _required, ...aria } = control ?? {}
  const text = chosen && new Date(withTime ? value : `${value}T00:00`).toLocaleString(dateLocale(), {
    year: 'numeric', month: 'short', day: 'numeric', ...(withTime && { hour: '2-digit', minute: '2-digit' }),
  })

  return (
    <>
      <button
        {...aria} ref={trigger} id={id} type="button" disabled={disabled} data-required={required || undefined}
        aria-label={label && `${label}${text ? `: ${text}` : ''}`} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => { if (open) close(); else { trigger.current?.focus(); setOpen(true) } }}
        onKeyDown={(e) => {
          if (!open && e.key === 'ArrowDown') { e.preventDefault(); setOpen(true) } else onKeyDown(e)
        }}
        onBlur={blur}
        className={cn('input flex items-center justify-between gap-2 text-start enabled:hover:border-[var(--line-strong)] disabled:cursor-not-allowed', className)}
      >
        <span className={cn('min-w-0 truncate', !text && 'text-[var(--placeholder)]')} title={text || undefined}>{text || tr('Choose a date')}</span>
        <CalendarDays size={15} aria-hidden className="shrink-0 text-muted" />
      </button>
      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={setPanel} id={panelId} role="dialog" aria-label={label ?? tr('Choose a date')}
              onKeyDown={onKeyDown} onBlur={blur}
              // Keeps focus where it is while the panel is clicked; portals bubble, so clicks stop here.
              onMouseDown={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()}
              style={position}
              className="fixed z-[70] flex max-h-[calc(100dvh-16px)] max-w-[calc(100vw-16px)] flex-col overflow-y-auto rounded-xl border border-line bg-surface text-ink shadow-lg"
              initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.1 } }} transition={{ duration: 0.14, ease: 'easeOut' }}
            >
              <div className="flex flex-wrap justify-center">
                <Calendar chosen={chosen} allowed={allowed} onPick={pickDay} />
                {withTime && <TimeColumns time={time} onPick={pickTime} />}
              </div>
              <div className="flex items-center gap-2 border-t border-line p-2">
                <Button variant="ghost" size="sm" disabled={!value} onClick={() => { emit(''); close() }}>{tr('Clear')}</Button>
                <Button variant="ghost" size="sm" className="ms-auto !text-[var(--accent-ink)]" disabled={!allowed(today)} onClick={pickToday}>{tr('Today')}</Button>
                {withTime && <Button variant="primary" size="sm" onClick={close}>{tr('Done')}</Button>}
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  )
}

function Calendar({ chosen, allowed, onPick }: { chosen: Date | null; allowed: (day: string) => boolean; onPick: (day: string) => void }) {
  useLanguage()
  const [cursor, setCursor] = useState(() => chosen ?? startOfDay(now()))
  const [months, setMonths] = useState(false)
  const grid = useRef<HTMLDivElement>(null)
  const follow = useRef(false)
  // A value changed from outside (the Today button, a moved end time) brings its month into view.
  const key = chosen ? ymd(chosen) : ''
  const [seen, setSeen] = useState(key)
  if (key !== seen) {
    setSeen(key)
    if (chosen) setCursor(chosen)
  }

  useEffect(() => {
    if (!follow.current) return
    follow.current = false
    grid.current?.querySelector<HTMLElement>(`[data-day="${ymd(cursor)}"]`)?.focus({ preventScroll: true })
  }, [cursor])

  const locale = dateLocale()
  const start = monday(new Date(cursor.getFullYear(), cursor.getMonth(), 1))
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i))
  const todayDate = now()

  const onKeyDown = (e: KeyboardEvent) => {
    const offset = (cursor.getDay() + 6) % 7
    const step: Record<string, () => Date> = {
      ArrowLeft: () => addDays(cursor, -1), ArrowRight: () => addDays(cursor, 1),
      ArrowUp: () => addDays(cursor, -7), ArrowDown: () => addDays(cursor, 7),
      Home: () => addDays(cursor, -offset), End: () => addDays(cursor, 6 - offset),
      PageUp: () => addMonths(cursor, -1), PageDown: () => addMonths(cursor, 1),
    }
    const move = step[e.key]
    if (!move) return
    e.preventDefault()
    follow.current = true
    setCursor(move())
  }

  const nav = 'grid size-7 place-items-center rounded-lg text-muted hover:bg-sand hover:text-ink'
  return (
    <div className="w-[15.5rem] max-w-full p-2">
      <div className="mb-1 flex items-center justify-between gap-1">
        <button type="button" className={nav} aria-label={months ? tr('Previous year') : tr('Previous month')} onClick={() => setCursor(addMonths(cursor, months ? -12 : -1))}><ChevronLeft size={16} /></button>
        <button type="button" className="rounded-lg px-2 py-1 text-sm font-semibold first-letter:uppercase hover:bg-sand" aria-expanded={months} title={tr('Choose month')} onClick={() => setMonths((m) => !m)}>
          {months ? cursor.getFullYear() : cursor.toLocaleDateString(locale, { year: 'numeric', month: 'long' })}
        </button>
        <button type="button" className={nav} aria-label={months ? tr('Next year') : tr('Next month')} onClick={() => setCursor(addMonths(cursor, months ? 12 : 1))}><ChevronRight size={16} /></button>
      </div>
      {months ? (
        <div className="grid grid-cols-3 gap-1">
          {Array.from({ length: 12 }, (_, m) => (
            <button key={m} type="button" aria-pressed={m === cursor.getMonth()}
              className={cn('rounded-lg py-3 text-sm capitalize', m === cursor.getMonth() ? 'bg-[var(--accent-strong)] font-semibold text-[var(--on-accent)]' : 'hover:bg-sand')}
              onClick={() => { setCursor(addMonths(cursor, m - cursor.getMonth())); setMonths(false) }}>
              {new Date(2000, m, 1).toLocaleDateString(locale, { month: 'short' })}
            </button>
          ))}
        </div>
      ) : (
        <div ref={grid} className="grid grid-cols-7 justify-items-center gap-y-0.5" onKeyDown={onKeyDown}>
          {/* 1 January 2024 was a Monday. */}
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i} aria-hidden className="py-1 text-[0.68rem] font-semibold text-muted">{new Date(2024, 0, 1 + i).toLocaleDateString(locale, { weekday: 'narrow' })}</span>
          ))}
          {days.map((day) => {
            const iso = ymd(day)
            const selected = !!chosen && sameDay(day, chosen)
            const current = sameDay(day, todayDate)
            return (
              <button key={iso} type="button" data-day={iso} tabIndex={sameDay(day, cursor) ? 0 : -1} disabled={!allowed(iso)}
                aria-pressed={selected} aria-current={current ? 'date' : undefined}
                aria-label={day.toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' })}
                onClick={() => { setCursor(day); onPick(iso) }}
                className={cn('relative grid size-[1.9rem] place-items-center rounded-full text-xs disabled:cursor-not-allowed disabled:opacity-35',
                  selected ? 'bg-[var(--accent-strong)] font-semibold text-[var(--on-accent)]' : 'enabled:hover:bg-sand',
                  !selected && day.getMonth() !== cursor.getMonth() && 'text-[var(--faint)]',
                  current && !selected && 'border border-accent font-semibold text-accent-ink')}>
                {day.getDate()}
                {current && <span aria-hidden className="absolute bottom-[3px] size-[3px] rounded-full bg-current" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function TimeColumns({ time, onPick }: { time: string; onPick: (hour: string, minute: string) => void }) {
  useLanguage()
  const [hour = '', minute = ''] = time.split(':')
  return (
    <div className="flex justify-center gap-1 border-line p-2 max-sm:w-full max-sm:border-t sm:border-s">
      <Column label={tr('Hour')} count={24} value={hour} onPick={(h) => onPick(h, minute || '00')} />
      <Column label={tr('Minute')} count={60} value={minute} onPick={(m) => onPick(hour || FALLBACK_TIME.slice(0, 2), m)} />
    </div>
  )
}

function Column({ label, count, value, onPick }: { label: string; count: number; value: string; onPick: (v: string) => void }) {
  const list = useRef<HTMLDivElement>(null)
  const at = value ? Number(value) : -1

  // Centres the chosen number by scrolling this list only, never the page.
  useEffect(() => {
    const el = list.current
    const item = el?.children[Math.max(at, 0)] as HTMLElement | undefined
    if (el && item) el.scrollTop = item.offsetTop - (el.clientHeight - item.offsetHeight) / 2
  }, [at])

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const next = (Math.max(at, 0) + (e.key === 'ArrowDown' ? 1 : -1) + count) % count
    onPick(pad(next))
    ;(list.current?.children[next] as HTMLElement | undefined)?.focus({ preventScroll: true })
  }

  return (
    <div className="flex flex-col items-center gap-1">
      <span className="py-1 text-[0.68rem] font-semibold text-muted">{label}</span>
      <div ref={list} role="group" aria-label={label} onKeyDown={onKeyDown}
        className="relative flex h-[12.5rem] w-12 flex-col gap-0.5 overflow-y-auto overscroll-contain [scrollbar-width:none] max-sm:h-32 [&::-webkit-scrollbar]:hidden">
        {Array.from({ length: count }, (_, i) => (
          <button key={i} type="button" aria-pressed={i === at} tabIndex={i === Math.max(at, 0) ? 0 : -1} onClick={() => onPick(pad(i))}
            className={cn('shrink-0 rounded-lg py-1 text-sm tabular-nums', i === at ? 'bg-[var(--accent-strong)] font-semibold text-[var(--on-accent)]' : 'hover:bg-sand')}>
            {pad(i)}
          </button>
        ))}
      </div>
    </div>
  )
}
