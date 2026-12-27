import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '../../lib/utils'

/** Pointer travel (px) after which a press counts as a drag, not a click. */
const DRAG_THRESHOLD = 5
/** Hidden width (px) too small to be worth a fade: it is the strip padding, not content. */
const SLACK = 8

/** Fade colour, matching the background the strip sits on. Both follow the theme variables. */
const FADE = {
  sand: { both: 'from-sand', left: 'rounded-l-[calc(var(--r-ctl)+3px)]', right: 'rounded-r-[calc(var(--r-ctl)+3px)]' },
  surface: { both: 'from-surface', left: '', right: '' },
}

export interface ScrollableTabsProps {
  /** Changes when another tab is selected; the selected one is then scrolled into view. */
  activeKey: string | number
  /** Accessible name of the tab set. */
  label: string
  /** The tab buttons. Mark the selected one with `aria-pressed` or `aria-selected`. */
  children: ReactNode
  role?: 'group' | 'tablist'
  /** Extra classes for the outer container, e.g. to size it inside a toolbar. */
  className?: string
  /** Look of the scrolling strip itself. */
  stripClassName?: string
  background?: keyof typeof FADE
}

/**
 * A single-row, horizontally scrollable tab strip: swipe, mouse drag or (on wider screens) the edge arrows.
 * The fades and arrows show only on a side that has more to scroll to.
 */
export function ScrollableTabs({ activeKey, label, children, role = 'group', className, stripClassName, background = 'sand' }: ScrollableTabsProps) {
  const ref = useRef<HTMLDivElement>(null)
  const dragged = useRef(false)
  const endDrag = useRef<() => void>(undefined)
  const [more, setMore] = useState({ left: false, right: false })

  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    // scrollLeft runs from 0 down to negative values in right-to-left layouts.
    const rtl = getComputedStyle(el).direction === 'rtl'
    const max = el.scrollWidth - el.clientWidth
    const left = rtl ? max + el.scrollLeft : el.scrollLeft
    // A snap point can rest a few px short of an end; an arrow there would cover the last tab for nothing.
    const next = { left: left > SLACK, right: max - left > SLACK }
    setMore((prev) => (prev.left === next.left && prev.right === next.right ? prev : next))
  }, [])

  // Every render, because counts, labels and the set of tabs can change the content width.
  useEffect(measure)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [measure])

  // Centres the selected tab. Not scrollIntoView: that would also scroll the page down
  // to a strip that sits below the fold as soon as it mounts.
  useEffect(() => {
    const el = ref.current
    const tab = el?.querySelector('[aria-pressed="true"], [aria-selected="true"]')
    if (!el || !tab) return
    const strip = el.getBoundingClientRect()
    const box = tab.getBoundingClientRect()
    el.scrollBy?.({ left: box.left + box.width / 2 - (strip.left + strip.width / 2), behavior: 'smooth' })
  }, [activeKey])

  useEffect(() => () => endDrag.current?.(), [])

  // Touch screens scroll natively; this adds the same gesture for a mouse.
  const onMouseDown = (down: ReactMouseEvent) => {
    const el = ref.current
    if (!el || down.button !== 0) return
    const startX = down.clientX
    const startLeft = el.scrollLeft
    dragged.current = false

    const onMouseMove = (move: MouseEvent) => {
      const delta = move.clientX - startX
      if (!dragged.current && Math.abs(delta) < DRAG_THRESHOLD) return
      dragged.current = true
      // Snapping and smooth scrolling would both fight the pointer while it is held.
      el.style.scrollSnapType = 'none'
      el.style.scrollBehavior = 'auto'
      el.style.cursor = 'grabbing'
      el.scrollLeft = startLeft - delta
    }
    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
      el.style.scrollSnapType = el.style.scrollBehavior = el.style.cursor = ''
      // The click that ends a drag fires before this runs; later clicks are real ones.
      setTimeout(() => { dragged.current = false })
    }
    endDrag.current = onMouseUp
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
  }

  const page = (direction: -1 | 1) => ref.current?.scrollBy({ left: direction * ref.current.clientWidth * 0.6, behavior: 'smooth' })

  // Pointer-only shortcuts: keyboard users reach every tab directly, and focus scrolls it into view.
  const arrow = 'absolute top-1/2 z-30 hidden size-6 -translate-y-1/2 place-items-center rounded-full border border-line bg-surface text-muted shadow-sm hover:text-ink min-[40rem]:grid'
  const fade = cn('pointer-events-none absolute inset-y-0 z-20 w-12 from-30% to-transparent', FADE[background].both)

  return (
    <div className={cn('relative w-full min-w-0 max-w-full', className)}>
      <motion.div
        ref={ref}
        layoutScroll
        role={role}
        aria-label={label}
        className={cn('flex min-w-0 max-w-full select-none scroll-px-7 snap-x snap-mandatory items-center gap-1 overflow-x-auto scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', stripClassName)}
        onScroll={measure}
        onMouseDown={onMouseDown}
        onClickCapture={(e) => { if (dragged.current) { e.preventDefault(); e.stopPropagation() } }}
      >
        {children}
      </motion.div>
      {more.left && (<>
        <div aria-hidden="true" className={cn(fade, FADE[background].left, 'left-0 bg-linear-to-r')} />
        <button type="button" tabIndex={-1} aria-hidden="true" className={cn(arrow, 'left-1')} onClick={() => page(-1)}><ChevronLeft size={14} /></button>
      </>)}
      {more.right && (<>
        <div aria-hidden="true" className={cn(fade, FADE[background].right, 'right-0 bg-linear-to-l')} />
        <button type="button" tabIndex={-1} aria-hidden="true" className={cn(arrow, 'right-1')} onClick={() => page(1)}><ChevronRight size={14} /></button>
      </>)}
    </div>
  )
}
