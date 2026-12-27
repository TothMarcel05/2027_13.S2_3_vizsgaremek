/** The renderers behind `FilePreviewModal`, one per kind of file. Heavy parsers load only when needed. */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft, ChevronDown, ChevronRight, Copy, File, Folder, Minus, Plus } from 'lucide-react'
import { extOf, isGenericMime, markdownToHtml, mimeForName, parseCsv, previewKindOf, sanitizeHtml } from '../../lib/previewKind'
import { ScrollableTabs } from '../ui/ScrollableTabs'
import { cn, fmtBytes } from '../../lib/utils'
import { Button } from '../ui/core'
import { useToast } from '../ui/overlay'
import { PdfViewer } from './PdfViewer'
import { Pill, PillButton, PillDivider } from './ui'
import { tr, useLanguage } from '../../i18n'

export interface Source {
  name: string
  blob: Blob
}

/** A value that is computed asynchronously from `key`; it reads as loading until the key's result is in. */
function useLoaded<T>(load: () => Promise<T>, key: unknown) {
  useLanguage()
  const [state, setState] = useState<{ key: unknown; data?: T; error?: string } | null>(null)
  useEffect(() => {
    let off = false
    load().then(
      (data) => { if (!off) setState({ key, data }) },
      (e: unknown) => { if (!off) setState({ key, error: e instanceof Error ? e.message : tr('The preview failed.') }) })
    return () => { off = true }
    // `load` is rebuilt every render; `key` says when it would give a different result.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const done = state?.key === key ? state : null
  return { data: done?.data, error: done?.error, loading: !done }
}

function useObjectUrl(blob: Blob) {
  useLanguage()
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    const next = URL.createObjectURL(blob)
    // An object URL is an outside resource that must be released, so it is made and revoked in the effect.
    // oxlint-disable-next-line react/set-state-in-effect
    setUrl(next)
    return () => { setUrl(null); URL.revokeObjectURL(next) }
  }, [blob])
  return url
}

/** The browser picks a viewer by MIME type, so a generic one is replaced by what the extension says. */
const typed = (blob: Blob, name: string) => (isGenericMime(blob.type) && mimeForName(name) !== 'application/octet-stream' ? new Blob([blob], { type: mimeForName(name) }) : blob)

/** Messages sit straight on the dark stage. */
const Notice = ({ children }: { children: ReactNode }) => <div className="grid h-full place-items-center p-6 text-center text-sm text-white/70">{children}</div>
const Busy = () => <div className="mx-auto w-full max-w-3xl animate-pulse space-y-2 p-6"><div className="h-6 rounded bg-white/10" /><div className="h-6 rounded bg-white/10" /><div className="h-6 w-2/3 rounded bg-white/10" /></div>
/** Text-like viewers are white cards centred on the dark stage. */
const Paper = ({ children }: { children: ReactNode }) => (
  <div data-backdrop className="size-full p-3 sm:p-6"><div className="mx-auto size-full max-w-6xl overflow-hidden paper rounded-lg shadow-2xl">{children}</div></div>
)
/** Inside a Paper, where the stage's light-on-dark text would vanish. */
const Quiet = ({ children }: { children: ReactNode }) => <div className="grid h-full place-items-center p-6 text-center text-sm text-muted">{children}</div>

function ImageBody({ source }: { source: Source }) {
  useLanguage()
  const blob = useMemo(() => typed(source.blob, source.name), [source])
  const url = useObjectUrl(blob)
  const [zoom, setZoom] = useState<'fit' | number>('fit')
  const [broken, setBroken] = useState(false)
  const step = (d: number) => setZoom((z) => Math.min(8, Math.max(0.1, Math.round(((z === 'fit' ? 1 : z) + d) * 100) / 100)))
  if (broken) return <Notice>{tr('This image can’t be displayed. Download it to open it elsewhere.')}</Notice>
  return (
    <div className="relative size-full">
      <div data-backdrop className="size-full overflow-auto p-4 pb-20">
        {url && (
          <div data-backdrop className="grid min-h-full min-w-full place-items-center">
            <img src={url} alt={source.name} onError={() => setBroken(true)} draggable={false}
              className={cn('rounded-sm bg-white/5 shadow-2xl', zoom === 'fit' && 'max-h-[calc(100vh-9rem)] max-w-full object-contain')}
              style={zoom === 'fit' ? undefined : { width: `${zoom * 100}%`, maxWidth: 'none' }} />
          </div>
        )}
      </div>
      <Pill label={tr('Image zoom')} className="absolute bottom-4 left-1/2 -translate-x-1/2">
        <PillButton active={zoom === 'fit'} onClick={() => setZoom('fit')}>{tr('Fit')}</PillButton>
        <PillButton aria-label={tr('Zoom out')} onClick={() => step(-0.25)}><Minus size={14} /></PillButton>
        <PillButton active={zoom === 1} onClick={() => setZoom(1)}>100%</PillButton>
        <PillButton aria-label={tr('Zoom in')} onClick={() => step(0.25)}><Plus size={14} /></PillButton>
        <PillDivider />
        <span className="w-12 text-center text-xs tabular-nums text-white/70">{zoom === 'fit' ? tr('Fit') : `${Math.round(zoom * 100)}%`}</span>
      </Pill>
    </div>
  )
}

const PdfBody = ({ source }: { source: Source }) => <PdfViewer blob={source.blob} name={source.name} />

function MediaBody({ source, video }: { source: Source; video: boolean }) {
  useLanguage()
  const url = useObjectUrl(useMemo(() => typed(source.blob, source.name), [source]))
  const [broken, setBroken] = useState(false)
  if (broken) return <Notice>{video ? tr('This video format can’t be played in the browser. Download it to open it elsewhere.') : tr('This audio format can’t be played in the browser. Download it to open it elsewhere.')}</Notice>
  if (!url) return <Busy />
  return (
    <div data-backdrop className="grid size-full place-items-center p-4">
      {video
        ? <video src={url} controls onError={() => setBroken(true)} className="max-h-full max-w-full rounded-md bg-black shadow-2xl" />
        : <audio src={url} controls onError={() => setBroken(true)} className="w-full max-w-lg" />}
    </div>
  )
}

const MAX_CHARS = 1_000_000
const MAX_LINES = 10_000

function useText(blob: Blob) {
  useLanguage()
  return useLoaded(async () => {
    const text = await blob.slice(0, MAX_CHARS).text()
    return { text, cut: blob.size > MAX_CHARS }
  }, blob)
}

function CodeView({ text, cut }: { text: string; cut: boolean }) {
  useLanguage()
  const toast = useToast()
  const lines = useMemo(() => text.replace(/\r\n?/g, '\n').split('\n'), [text])
  const shown = lines.slice(0, MAX_LINES)
  const copy = () => navigator.clipboard.writeText(text).then(() => toast(tr('Content copied')), () => toast(tr('Couldn’t copy the content.'), 'error'))
  return (
    <div className="relative size-full">
      <div className="absolute end-4 top-3 z-10"><Button variant="outline" size="sm" icon={<Copy size={14} />} onClick={copy}>{tr('Copy content')}</Button></div>
      <div className="size-full paper overflow-auto py-3 font-mono text-[0.8rem] leading-6" tabIndex={0} aria-label={tr('File content')}>
        <div className="w-max min-w-full">
          {shown.map((line, i) => (
            <div key={i} className="flex hover:bg-sand/60">
              <span className="sticky start-0 w-12 shrink-0 select-none bg-white pe-3 text-end text-muted/70">{i + 1}</span>
              <pre className="whitespace-pre pe-24">{line || ' '}</pre>
            </div>
          ))}
          {(cut || lines.length > MAX_LINES) && <p className="px-4 pt-3 font-sans text-xs text-muted">{tr('Only the start of this file is shown. Download it to see the rest.')}</p>}
        </div>
      </div>
    </div>
  )
}

function TextBody({ source, markdown }: { source: Source; markdown: boolean }) {
  useLanguage()
  const { data, error, loading } = useText(source.blob)
  const [raw, setRaw] = useState(false)
  const html = useMemo(() => (markdown && data ? markdownToHtml(data.text) : ''), [markdown, data])
  if (error) return <Notice>{error}</Notice>
  if (loading || !data) return <Busy />
  if (!markdown || raw) {
    return (
      <div className="relative size-full">
        {markdown && <ViewToggle raw={raw} onChange={setRaw} />}
        <Paper><CodeView text={data.text} cut={data.cut} /></Paper>
      </div>
    )
  }
  return (
    <div className="relative size-full">
      <ViewToggle raw={raw} onChange={setRaw} />
      <div data-backdrop className="size-full overflow-auto p-4 pb-20 sm:p-8">
        <article className="preview-doc mx-auto min-h-full max-w-3xl paper rounded-md p-6 shadow-2xl sm:p-12" dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </div>
  )
}

function ViewToggle({ raw, onChange }: { raw: boolean; onChange: (raw: boolean) => void }) {
  useLanguage()
  return (
    <Pill label={tr('Markdown view')} className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2">
      <PillButton active={!raw} onClick={() => onChange(false)}>{tr('Formatted')}</PillButton>
      <PillButton active={raw} onClick={() => onChange(true)}>{tr('Raw')}</PillButton>
    </Pill>
  )
}

const MAX_ROWS = 2000

function DataTable({ rows }: { rows: unknown[][] }) {
  useLanguage()
  if (!rows.length) return <Quiet>{tr('This file has no data.')}</Quiet>
  const [head = [], ...body] = rows
  const cols = Math.max(...rows.map((r) => r.length))
  const cell = (v: unknown) => (v === null || v === undefined ? '' : String(v))
  return (
    <div className="size-full paper overflow-auto" tabIndex={0} aria-label={tr('Table data')}>
      <table className="min-w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th className="sticky start-0 top-0 z-20 w-10 border-b border-e border-line bg-sand px-2 py-1.5 text-end text-xs font-normal text-muted">#</th>
            {Array.from({ length: cols }, (_, c) => <th key={c} className="sticky top-0 z-10 max-w-72 truncate border-b border-e border-line bg-sand px-3 py-1.5 text-start font-semibold" title={cell(head[c])}>{cell(head[c])}</th>)}
          </tr>
        </thead>
        <tbody>
          {body.slice(0, MAX_ROWS).map((r, i) => (
            <tr key={i} className="hover:bg-sand/50">
              <td className="sticky start-0 border-b border-e border-line bg-surface px-2 py-1 text-end text-xs text-muted">{i + 1}</td>
              {Array.from({ length: cols }, (_, c) => <td key={c} className="max-w-72 truncate border-b border-e border-line px-3 py-1" title={cell(r[c])}>{cell(r[c])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {body.length > MAX_ROWS && <p className="p-3 text-xs text-muted">{tr('Showing the first {{MAX_ROWS}} of {{total}} rows.', { MAX_ROWS, total: body.length })}</p>}
    </div>
  )
}

function CsvBody({ source }: { source: Source }) {
  useLanguage()
  const { data, error, loading } = useLoaded(async () => parseCsv(await source.blob.slice(0, MAX_CHARS).text()).filter((r) => r.some((c) => c !== '')), source.blob)
  if (error) return <Notice>{error}</Notice>
  return loading || !data ? <Busy /> : <Paper><DataTable rows={data} /></Paper>
}

function DocxBody({ source }: { source: Source }) {
  useLanguage()
  const { data, error, loading } = useLoaded(async () => {
    const mammoth = await import('mammoth')
    const result = await mammoth.convertToHtml({ arrayBuffer: await source.blob.arrayBuffer() })
    return sanitizeHtml(result.value)
  }, source.blob)
  if (error) return <Notice>{tr('This document can’t be previewed ({{error}}). Download it to open it in Word.', { error })}</Notice>
  if (loading || data === undefined) return <Busy />
  return (
    <div data-backdrop className="size-full overflow-auto p-4 sm:p-8">
      <article className="preview-doc mx-auto min-h-full max-w-3xl paper rounded-md p-6 shadow-2xl sm:p-12" dangerouslySetInnerHTML={{ __html: data || tr('<p>This document is empty.</p>') }} />
    </div>
  )
}

function SheetBody({ source }: { source: Source }) {
  useLanguage()
  const { data, error, loading } = useLoaded(async () => {
    const XLSX = await import('xlsx')
    const book = XLSX.read(await source.blob.arrayBuffer(), { type: 'array' })
    return book.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name]!, { header: 1, blankrows: false, defval: '' }) }))
  }, source.blob)
  const [active, setActive] = useState(0)
  if (error) return <Notice>{tr('This spreadsheet can’t be previewed ({{error}}). Download it to open it in Excel.', { error })}</Notice>
  if (loading || !data) return <Busy />
  const sheet = data[Math.min(active, data.length - 1)]
  return (
    <Paper>
    <div className="flex h-full min-h-0 flex-col">
      <ScrollableTabs activeKey={active} label={tr('Sheets')} role="tablist" background="surface" className="shrink-0" stripClassName="border-b border-line bg-surface px-3 py-1.5">
        {data.map((s, i) => (
          <button key={s.name} type="button" role="tab" aria-selected={i === active} title={s.name} onClick={() => setActive(i)}
            className={cn('max-w-48 shrink-0 snap-start truncate aria-selected:snap-center rounded-md px-3 py-1 text-sm', i === active ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-muted hover:bg-sand')}>{s.name}</button>
        ))}
      </ScrollableTabs>
      <div className="min-h-0 flex-1">{sheet ? <DataTable rows={sheet.rows} /> : <Quiet>{tr('This workbook has no sheets.')}</Quiet>}</div>
    </div>
    </Paper>
  )
}

interface ZipNode {
  name: string
  path: string
  dir: boolean
  size: number
  packed: number
  children: ZipNode[]
}

interface ZipInfo {
  roots: ZipNode[]
  files: number
  folders: number
  size: number
  entries: Map<string, { async: (type: 'blob') => Promise<Blob> }>
}

async function readZip(blob: Blob): Promise<ZipInfo> {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(blob)
  const root: ZipNode = { name: '', path: '', dir: true, size: 0, packed: 0, children: [] }
  const dirs = new Map<string, ZipNode>([['', root]])
  const dirAt = (path: string): ZipNode => {
    const found = dirs.get(path)
    if (found) return found
    const cut = path.lastIndexOf('/')
    const node: ZipNode = { name: path.slice(cut + 1), path, dir: true, size: 0, packed: 0, children: [] }
    dirAt(path.slice(0, Math.max(cut, 0))).children.push(node)
    dirs.set(path, node)
    return node
  }
  const entries = new Map<string, { async: (type: 'blob') => Promise<Blob> }>()
  let files = 0
  let size = 0
  zip.forEach((relative, entry) => {
    const path = relative.replace(/\/$/, '')
    if (!path || path.split('/').includes('..')) return
    if (entry.dir) { dirAt(path); return }
    // The sizes are not in JSZip's public types.
    const data = (entry as unknown as { _data?: { uncompressedSize?: number; compressedSize?: number } })._data
    const cut = path.lastIndexOf('/')
    dirAt(cut < 0 ? '' : path.slice(0, cut)).children.push({ name: path.slice(cut + 1), path, dir: false, size: data?.uncompressedSize ?? 0, packed: data?.compressedSize ?? 0, children: [] })
    entries.set(path, entry)
    files++
    size += data?.uncompressedSize ?? 0
  })
  const order = (n: ZipNode) => {
    n.children.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1))
    n.children.forEach(order)
    if (n.dir) { n.size = n.children.reduce((s, c) => s + c.size, 0); n.packed = n.children.reduce((s, c) => s + c.packed, 0) }
  }
  order(root)
  return { roots: root.children, files, folders: dirs.size - 1, size, entries }
}

const NESTED_LIMIT = 30 * 1024 * 1024

function ZipBody({ source }: { source: Source }) {
  useLanguage()
  const { data, error, loading } = useLoaded(() => readZip(source.blob), source.blob)
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const [nested, setNested] = useState<Source | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const toast = useToast()
  if (error) return <Notice>{tr('This archive can’t be read ({{error}}).', { error })}</Notice>
  if (loading || !data) return <Busy />

  if (nested) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex shrink-0 items-center gap-2 border-b border-white/10 px-3 py-1.5 text-sm text-white">
          <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium hover:bg-white/10" onClick={() => setNested(null)}><ArrowLeft size={14} />{' '}{tr('Back to archive')}</button>
          <span className="min-w-0 truncate text-white/60" title={nested.name}>{source.name} / {nested.name}</span>
        </div>
        <div className="min-h-0 flex-1"><PreviewBody source={nested} /></div>
      </div>
    )
  }

  const open = async (node: ZipNode) => {
    setOpening(node.path)
    try { setNested({ name: node.path, blob: await data.entries.get(node.path)!.async('blob') }) }
    catch { toast(tr('Couldn’t open that file from the archive.'), 'error') }
    finally { setOpening(null) }
  }
  const rows: { node: ZipNode; depth: number }[] = []
  const walk = (nodes: ZipNode[], depth: number) => nodes.forEach((n) => { rows.push({ node: n, depth }); if (n.dir && !closed.has(n.path)) walk(n.children, depth + 1) })
  walk(data.roots, 0)
  const toggle = (path: string) => setClosed((c) => { const next = new Set(c); if (!next.delete(path)) next.add(path); return next })

  return (
    <Paper>
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap gap-x-6 gap-y-1 border-b border-line bg-surface px-4 py-2.5 text-sm">
        <span><strong>{data.files}</strong> <span className="text-muted">{tr('files-label', { count: data.files })}</span></span>
        <span><strong>{data.folders}</strong> <span className="text-muted">{tr('folders-label', { count: data.folders })}</span></span>
        <span><strong>{fmtBytes(data.size)}</strong> <span className="text-muted">{tr('uncompressed')}</span></span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-surface">
        <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-sand px-4 py-1.5 text-xs font-semibold text-muted">
          <span className="min-w-0 flex-1">{tr('Name')}</span><span className="w-20 shrink-0 text-end">{tr('Size')}</span><span className="hidden w-20 shrink-0 text-end sm:block">{tr('Compressed')}</span>
        </div>
        {!rows.length && <Quiet>{tr('This archive is empty.')}</Quiet>}
        {rows.map(({ node, depth }) => {
          const canOpen = !node.dir && previewKindOf(node.name) !== 'none' && node.size <= NESTED_LIMIT
          const label = (
            <>
              {node.dir ? (closed.has(node.path) ? <ChevronRight size={14} className="shrink-0" /> : <ChevronDown size={14} className="shrink-0" />) : <span className="w-3.5 shrink-0" />}
              {node.dir ? <Folder size={15} className="shrink-0 text-accent" /> : <File size={15} className="shrink-0 text-muted" />}
              <span className="min-w-0 truncate">{node.name}</span>
            </>
          )
          return (
            <div key={node.path} className="flex items-center gap-3 border-b border-line/60 px-4 py-1.5 text-sm hover:bg-sand/50" style={{ paddingLeft: `${1 + depth * 1.25}rem` }}>
              {node.dir || canOpen
                ? <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 text-start" title={node.path} disabled={opening === node.path}
                    onClick={() => (node.dir ? toggle(node.path) : void open(node))}>{label}</button>
                : <span className="flex min-w-0 flex-1 items-center gap-1.5 text-muted" title={tr('{{path}} (no preview)', { path: node.path })}>{label}</span>}
              <span className="w-20 shrink-0 text-end text-xs text-muted">{node.size ? fmtBytes(node.size) : '—'}</span>
              <span className="hidden w-20 shrink-0 text-end text-xs text-muted sm:block">{node.packed ? fmtBytes(node.packed) : '—'}</span>
            </div>
          )
        })}
      </div>
    </div>
    </Paper>
  )
}

/** The previewer for one file's bytes. Files with no previewer are the modal's job. */
export function PreviewBody({ source }: { source: Source }) {
  useLanguage()
  switch (previewKindOf(source.name)) {
    case 'image': return <ImageBody source={source} />
    case 'pdf': return <PdfBody source={source} />
    case 'audio': return <MediaBody source={source} video={false} />
    case 'video': return <MediaBody source={source} video />
    case 'markdown': return <TextBody source={source} markdown />
    case 'text': return <TextBody source={source} markdown={false} />
    case 'csv': return <CsvBody source={source} />
    case 'docx': return <DocxBody source={source} />
    case 'sheet': return <SheetBody source={source} />
    case 'zip': return <ZipBody source={source} />
    default: return <Notice>{tr('No preview for .{{ext}} files.', { ext: extOf(source.name) || '?' })}</Notice>
  }
}
