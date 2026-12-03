/** A canvas PDF viewer (pdf.js): page thumbnails, stacked white pages and a floating zoom/page pill. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Minus, PanelLeft, Plus } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { cn } from '../../lib/utils'
import { Pill, PillButton, PillDivider } from './ui'
import { tr, useLanguage } from '../../i18n'

interface Size { w: number; h: number }
type Zoom = 'width' | 'page' | number

async function openPdf(blob: Blob) {
  const pdfjs = await import('pdfjs-dist')
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  }
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) })
  const doc = await task.promise
  const sizes: Size[] = await Promise.all(Array.from({ length: doc.numPages }, async (_, i) => {
    const v = (await doc.getPage(i + 1)).getViewport({ scale: 1 })
    return { w: v.width, h: v.height }
  }))
  return { doc, sizes, task }
}

/** One page drawn to a canvas once it is near the screen, and redrawn when its scale changes. */
function PdfPage({ doc, num, width, height, scale, className }: { doc: PDFDocumentProxy; num: number; width: number; height: number; scale: number; className?: string }) {
  useLanguage()
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [near, setNear] = useState(false)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setNear(!!e?.isIntersecting), { rootMargin: '800px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (!near || !canvas.current) return
    const target = canvas.current
    let task: { cancel: () => void; promise: Promise<unknown> } | undefined
    let off = false
    void doc.getPage(num).then((page) => {
      if (off) return
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      const viewport = page.getViewport({ scale: scale * ratio })
      target.width = Math.floor(viewport.width)
      target.height = Math.floor(viewport.height)
      task = page.render({ canvas: target, viewport })
      task.promise.catch(() => { /* cancelled by a newer render */ })
    })
    return () => { off = true; task?.cancel() }
  }, [doc, num, scale, near])

  return (
    <div ref={box} data-page={num} className={cn('relative shrink-0 bg-white', className)} style={{ width, height }}>
      <canvas ref={canvas} className="size-full" aria-label={tr('Page {{num}}', { num })} />
    </div>
  )
}

const PAD = 32

export function PdfViewer({ blob, name }: { blob: Blob; name: string }) {
  useLanguage()
  const [loaded, setLoaded] = useState<{ blob: Blob; doc?: PDFDocumentProxy; sizes?: Size[]; error?: string } | null>(null)
  const [zoom, setZoom] = useState<Zoom>('width')
  const [side, setSide] = useState(true)
  const [page, setPage] = useState(1)
  const [typed, setTyped] = useState<string | null>(null)
  const [area, setArea] = useState<Size>({ w: 0, h: 0 })
  const scroller = useRef<HTMLDivElement>(null)
  const pages = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let off = false
    let opened: { destroy: () => Promise<void> } | undefined
    openPdf(blob).then(
      ({ doc, sizes, task }) => { opened = task; if (off) void task.destroy(); else setLoaded({ blob, doc, sizes }) },
      (e: unknown) => { if (!off) setLoaded({ blob, error: e instanceof Error ? e.message : tr('The PDF couldn’t be read.') }) })
    return () => { off = true; void opened?.destroy() }
  }, [blob])

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = () => setArea({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [loaded?.doc])

  const ready = loaded?.blob === blob ? loaded : null
  const sizes = ready?.sizes
  const widest = sizes ? Math.max(...sizes.map((s) => s.w)) : 1
  const tallest = sizes ? Math.max(...sizes.map((s) => s.h)) : 1
  const availW = Math.max(120, area.w - PAD * 2)
  const scale = zoom === 'width' ? availW / widest
    : zoom === 'page' ? Math.min(availW / widest, Math.max(120, area.h - PAD * 2) / tallest)
    : zoom

  const goTo = useCallback((n: number) => {
    const target = pages.current?.querySelector<HTMLElement>(`[data-page="${n}"]`)
    if (!target || !scroller.current) return
    scroller.current.scrollTo({ top: target.offsetTop - PAD / 2, behavior: 'smooth' })
    setPage(n)
  }, [])

  const track = () => {
    const el = scroller.current
    if (!el || !pages.current) return
    let current = 1
    for (const p of pages.current.querySelectorAll<HTMLElement>('[data-page]')) {
      if (p.offsetTop - PAD <= el.scrollTop + el.clientHeight / 3) current = Number(p.dataset.page)
      else break
    }
    setPage(current)
  }

  const step = (d: number) => setZoom(Math.min(5, Math.max(0.25, Math.round((scale + d) * 100) / 100)))
  const jump = () => {
    const n = Number(typed)
    setTyped(null)
    if (ready?.doc && Number.isInteger(n) && n >= 1 && n <= ready.doc.numPages) goTo(n)
  }

  if (ready?.error) return <div className="grid h-full place-items-center p-6 text-center text-sm text-white/70">{tr('This PDF can’t be displayed ({{error}}). Download it to open it elsewhere.', { error: ready.error })}</div>
  if (!ready?.doc || !sizes) return <div className="grid h-full place-items-center text-sm text-white/60">{tr('Loading PDF…')}</div>
  const { doc } = ready
  const thumbW = 112

  return (
    <div className="relative flex h-full min-h-0">
      {side && (
        <aside className="hidden w-40 shrink-0 overflow-y-auto border-e border-white/10 bg-black/20 py-3 sm:block" aria-label={tr('Pages')}>
          <ol className="flex flex-col items-center gap-3">
            {sizes.map((s, i) => {
              const n = i + 1
              return (
                <li key={n}>
                  <button type="button" onClick={() => goTo(n)} aria-label={tr('Go to page {{n}}', { n })} aria-current={page === n}
                    className="group flex flex-col items-center gap-1 rounded-md p-1 outline-none">
                    <span className={cn('block overflow-hidden rounded-sm border-2 transition-colors', page === n ? 'border-sky-400' : 'border-transparent group-hover:border-white/30')}>
                      <PdfPage doc={doc} num={n} width={thumbW} height={Math.round((s.h / s.w) * thumbW)} scale={thumbW / s.w} />
                    </span>
                    <span className={cn('text-xs tabular-nums', page === n ? 'font-semibold text-white' : 'text-white/60')}>{n}</span>
                  </button>
                </li>
              )
            })}
          </ol>
        </aside>
      )}
      <div className="relative min-w-0 flex-1">
        <div ref={scroller} onScroll={track} className="size-full overflow-auto scroll-smooth" tabIndex={0} aria-label={tr('{{name}}, {{numPages}} pages', { name, numPages: doc.numPages })}>
          <div ref={pages} className="mx-auto flex w-max min-w-full flex-col items-center gap-4 px-8 pb-24 pt-8">
            {sizes.map((s, i) => (
              <PdfPage key={i} doc={doc} num={i + 1} width={Math.round(s.w * scale)} height={Math.round(s.h * scale)} scale={scale} className="shadow-[0_4px_24px_rgba(0,0,0,.5)]" />
            ))}
          </div>
        </div>
        <Pill label={tr('PDF controls')} className="absolute bottom-4 left-1/2 -translate-x-1/2 max-w-[calc(100%-1rem)]">
          <PillButton aria-label={side ? tr('Hide thumbnails') : tr('Show thumbnails')} aria-pressed={side} active={side} className="hidden sm:inline-flex" onClick={() => setSide((v) => !v)}><PanelLeft size={15} /></PillButton>
          <PillDivider />
          <span className="flex items-center gap-1.5 px-2 text-xs">
            {tr('Page:')}
            <input aria-label={tr('Page number')} inputMode="numeric" value={typed ?? String(page)} onFocus={(e) => e.target.select()}
              onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))} onBlur={() => typed !== null && jump()}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); jump(); e.currentTarget.blur() } }}
              className="w-9 rounded bg-white/10 px-1 py-0.5 text-center tabular-nums outline-none focus:ring-1 focus:ring-white/40" />
            / {doc.numPages}
          </span>
          <PillDivider />
          <PillButton active={zoom === 'width' || zoom === 'page'} title={tr('Fit to width, click again to fit the page')} onClick={() => setZoom(zoom === 'width' ? 'page' : 'width')}>{tr('Fit')}</PillButton>
          <PillButton aria-label={tr('Zoom out')} onClick={() => step(-0.25)}><Minus size={14} /></PillButton>
          <PillButton active={zoom === 1} title={tr('Actual size')} onClick={() => setZoom(1)}>100%</PillButton>
          <PillButton aria-label={tr('Zoom in')} onClick={() => step(0.25)}><Plus size={14} /></PillButton>
        </Pill>
      </div>
    </div>
  )
}
