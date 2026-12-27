import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, ChevronDown } from 'lucide-react'
import { cn } from '../../lib/utils'

export interface DropdownOption<V extends string> { value: V; label: string; disabled?: boolean }

const GAP = 6
const EDGE = 8

/** Where the panel goes: under the trigger, or above it when there is clearly more room there. */
function place(trigger: HTMLElement): { style: CSSProperties; up: boolean } {
  const r = trigger.getBoundingClientRect()
  const below = window.innerHeight - r.bottom - GAP - EDGE
  const above = r.top - GAP - EDGE
  const up = below < 220 && above > below
  const width = Math.max(r.width, 224)
  const start = getComputedStyle(trigger).direction === 'rtl' ? r.right - width : r.left
  return {
    up,
    style: {
      width,
      left: Math.max(EDGE, Math.min(start, window.innerWidth - width - EDGE)),
      maxHeight: Math.min(320, up ? above : below),
      ...(up ? { bottom: window.innerHeight - r.top + GAP } : { top: r.bottom + GAP }),
    },
  }
}

/**
 * A styled stand-in for a native `<select>` (the "select-only combobox" pattern): focus stays on the trigger,
 * and the highlighted option is announced through `aria-activedescendant`.
 * The list is portalled to <body>, so cards and scroll containers can't clip it.
 */
export function Dropdown<V extends string>({ value, options, onChange, onBlur, disabled, className, id: buttonId, required, 'aria-label': label, ...aria }: {
  value: V
  options: DropdownOption<V>[]
  onChange: (value: V) => void
  onBlur?: () => void
  disabled?: boolean
  className?: string
  id?: string
  required?: boolean
  /** Leave out when a `<label htmlFor={id}>` names the control. */
  'aria-label'?: string
  'aria-invalid'?: true
  'aria-describedby'?: string
  'data-autofocus'?: boolean
}) {
  const id = useId()
  const listId = `${id}-list`
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [wantsOpen, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [position, setPosition] = useState<ReturnType<typeof place> | null>(null)
  const open = wantsOpen && !disabled
  const selected = options.find((o) => o.value === value)

  useLayoutEffect(() => {
    if (!open) return
    const update = () => { if (trigger.current) setPosition(place(trigger.current)) }
    update()
    window.addEventListener('resize', update)
    // Capture phase, so scrolling any ancestor moves the panel along with the trigger.
    window.addEventListener('scroll', update, true)
    return () => { window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true) }
  }, [open])

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [open, active, position])

  /** The next enabled option from `from`, walking by `step`; stays put at either end. */
  const seek = (from: number, step: 1 | -1) => {
    for (let i = from + step; i >= 0 && i < options.length; i += step) if (!options[i]?.disabled) return i
    return from
  }

  const show = () => {
    const current = options.findIndex((o) => o.value === value && !o.disabled)
    setActive(current >= 0 ? current : seek(-1, 1))
    setOpen(true)
  }

  const choose = (option: DropdownOption<V> | undefined) => {
    if (!option || option.disabled) return
    setOpen(false)
    if (option.value !== value) onChange(option.value)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show() }
      return
    }
    if (e.key === 'Tab') { setOpen(false); return }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(options[active]) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive(seek(active, 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(seek(active, -1)) }
    else if (e.key === 'Home') { e.preventDefault(); setActive(seek(-1, 1)) }
    else if (e.key === 'End') { e.preventDefault(); setActive(seek(options.length, -1)) }
    else if (e.key.length === 1) {
      // Typing a letter jumps to the next option starting with it, as a native select does.
      const letter = e.key.toLocaleLowerCase()
      const order = options.map((_, i) => (active + 1 + i) % options.length)
      const hit = order.find((i) => !options[i]?.disabled && options[i]?.label.toLocaleLowerCase().startsWith(letter))
      if (hit !== undefined) setActive(hit)
    }
  }

  return (
    <>
      <button
        {...aria} ref={trigger} id={buttonId} type="button" role="combobox" disabled={disabled}
        aria-required={required || undefined} aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        // Safari doesn't focus a clicked button by itself, and closing relies on blur.
        onClick={() => { trigger.current?.focus(); if (open) setOpen(false); else show() }}
        onKeyDown={onKeyDown}
        // Space fires a click on keyup, which would reopen the list it just chose from.
        onKeyUp={(e) => { if (e.key === ' ') e.preventDefault() }}
        onBlur={() => { setOpen(false); onBlur?.() }}
        className={cn('input flex items-center justify-between gap-2 text-start enabled:hover:border-[var(--line-strong)] disabled:cursor-not-allowed', className)}
      >
        {/* Every label shares one cell, so an auto-width trigger is as wide as its longest option and doesn't jump. */}
        <span className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
          {options.map((o) => (
            <span key={o.value} className={cn('col-start-1 row-start-1 truncate', o !== selected && 'invisible')} title={o === selected ? o.label : undefined}>{o.label}</span>
          ))}
        </span>
        <ChevronDown size={15} aria-hidden className={cn('shrink-0 text-muted transition-transform duration-200', open && 'rotate-180')} />
      </button>
      {createPortal(
        <AnimatePresence>
          {open && position && (
            <motion.div
              ref={list} id={listId} role="listbox" aria-label={label}
              // Keeps focus on the trigger while the list is clicked or its scrollbar dragged.
              onMouseDown={(e) => e.preventDefault()}
              // A portal still bubbles through the React tree: keep picking an option from clicking a parent row or card.
              onClick={(e) => e.stopPropagation()}
              style={{ ...position.style, transformOrigin: position.up ? 'bottom' : 'top' }}
              className="fixed z-[70] overflow-y-auto rounded-xl border border-line bg-surface p-1 text-ink shadow-lg"
              initial={{ opacity: 0, scale: 0.96, y: position.up ? 4 : -4 }} animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.1 } }} transition={{ duration: 0.14, ease: 'easeOut' }}
            >
              {options.map((o, i) => (
                <div
                  key={o.value} id={`${id}-${i}`} role="option" aria-selected={o.value === value} aria-disabled={o.disabled || undefined}
                  onPointerMove={() => { if (!o.disabled) setActive(i) }}
                  onClick={() => choose(o)}
                  className={cn('flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm',
                    o.disabled ? 'cursor-not-allowed text-muted opacity-60' : 'cursor-pointer',
                    i === active && !o.disabled && 'bg-sand',
                    o.value === value && 'font-semibold')}
                >
                  <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-pre" title={o.label}>{o.label}</span>
                  <Check size={14} aria-hidden className={cn('shrink-0 text-accent-ink', o.value !== value && 'invisible')} />
                </div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  )
}
