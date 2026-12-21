/** A compact in-app file preview dialog for Files, a project's files and chat attachments. Mounted only while open. */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Download, File, FileArchive, FileAudio, FileImage, FileSpreadsheet, FileText, FileVideo, X } from 'lucide-react'
import { fetchFileBlob, storageService, type FetchedFile } from '../api/storage'
import type { FileNode, ID } from '../api/types'
import { extOf, LARGE_FILE_BYTES, previewKindOf, type PreviewKind } from '../lib/previewKind'
import { cn, fmtBytes, fmtDate, saveBlob } from '../lib/utils'
import { Button } from './ui/core'
import { useToast } from './ui/overlay'
import { PreviewBody } from './filePreview/Bodies'
import { tr, useLanguage } from '../i18n'

export interface PreviewItem {
  id: ID
  name: string
  /** Bytes; 0 when the source doesn't say. */
  size: number
  mime?: string
  uploadedBy?: string
  date?: string | null
}

export const previewItemOf = (f: FileNode, uploadedBy?: string): PreviewItem => ({
  id: f.id, name: f.name, size: f.size, mime: f.mime, uploadedBy, date: f.updatedAt,
})

const ICONS: Record<PreviewKind, typeof File> = {
  image: FileImage, pdf: FileText, markdown: FileText, csv: FileSpreadsheet, text: FileText, zip: FileArchive,
  docx: FileText, sheet: FileSpreadsheet, audio: FileAudio, video: FileVideo, none: File,
}

const DARK_BTN = 'inline-flex h-10 min-w-10 shrink-0 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-transparent'

interface Props {
  workspaceId: ID
  /** The files that Previous and Next move through. */
  items: PreviewItem[]
  index: number
  onIndexChange: (index: number) => void
  onClose: () => void
}

function InfoCard({ item, onDownload, note }: { item: PreviewItem; onDownload: () => void; note?: string }) {
  useLanguage()
  const Icon = ICONS[previewKindOf(item.name)]
  const rows: [string, string][] = [
    [tr('Type'), (extOf(item.name) ? tr('{{value}} file', { value: extOf(item.name).toUpperCase() }) : item.mime) || tr('File')],
    [tr('Size'), item.size ? fmtBytes(item.size) : '—'],
    [tr('Uploaded by'), item.uploadedBy || '—'],
    [tr('Date'), item.date ? fmtDate(item.date, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'],
  ]
  return (
    <div data-backdrop className="grid size-full place-items-center p-4">
      <div className="card w-full max-w-sm p-6 text-center text-ink">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-sand text-accent"><Icon size={28} strokeWidth={1.5} /></span>
        <h3 className="mt-3 break-words text-base font-semibold">{item.name}</h3>
        <p className="mt-1 text-sm text-muted">{note ?? tr('There’s no preview for this type of file.')}</p>
        <dl className="mt-4 space-y-1.5 text-start text-sm">
          {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-muted">{k}</dt><dd className="min-w-0 truncate font-medium" title={v}>{v}</dd></div>)}
        </dl>
        <Button variant="primary" className="mt-5 w-full" icon={<Download size={15} />} onClick={onDownload}>{tr('Download file')}</Button>
      </div>
    </div>
  )
}

export function FilePreviewModal({ workspaceId, items, index, onIndexChange, onClose }: Props) {
  useLanguage()
  const toast = useToast()
  const item = items[index]
  const root = useRef<HTMLDivElement>(null)
  const [approved, setApproved] = useState<ID | null>(null)
  const [result, setResult] = useState<{ id: ID; file?: FetchedFile; error?: string } | null>(null)
  const kind = item ? previewKindOf(item.name) : 'none'
  const guarded = !!item && kind !== 'none' && item.size > LARGE_FILE_BYTES && approved !== item.id
  const itemId = item?.id
  const itemName = item?.name

  // Esc closes and the arrows move through the list, unless a field is being typed in.
  const last = items.length - 1
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT', 'AUDIO', 'VIDEO'].includes(target.tagName)) return
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
      else if (e.key === 'ArrowLeft' && index > 0) onIndexChange(index - 1)
      else if (e.key === 'ArrowRight' && index < last) onIndexChange(index + 1)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [index, last, onClose, onIndexChange])

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    root.current?.focus()
    const scroll = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = scroll; before?.focus?.() }
  }, [])

  // The bytes are fetched with the workspace token and shown from an object URL the viewers revoke themselves.
  useEffect(() => {
    if (!itemId || !itemName || kind === 'none' || guarded) return
    let off = false
    fetchFileBlob(workspaceId, { id: itemId, name: itemName }).then(
      (file) => { if (!off) setResult({ id: itemId, file }) },
      (e: unknown) => { if (!off) setResult({ id: itemId, error: e instanceof Error ? e.message : tr('The file couldn’t be loaded.') }) })
    return () => { off = true }
  }, [workspaceId, itemId, itemName, kind, guarded])

  if (!item) return null
  const current = result?.id === item.id ? result : null
  const download = async () => {
    try { saveBlob(current?.file?.blob ?? await storageService.download(workspaceId, item.id), item.name) }
    catch (e) { toast(e instanceof Error ? e.message : tr('The file couldn’t be downloaded.'), 'error') }
  }
  const Icon = ICONS[kind]

  let stage
  if (kind === 'none') stage = <InfoCard item={item} onDownload={() => void download()} />
  else if (guarded) {
    stage = (
      <div data-backdrop className="grid size-full place-items-center p-4">
        <div className="card w-full max-w-sm p-6 text-center text-ink">
          <h3 className="text-base font-semibold">{tr('Large file')}</h3>
          <p className="mt-1 text-sm text-muted">{tr('This file is large ({{value}}). Load preview anyway or download?', { value: fmtBytes(item.size) })}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button variant="outline" icon={<Download size={15} />} onClick={() => void download()}>{tr('Download')}</Button>
            <Button variant="primary" onClick={() => setApproved(item.id)}>{tr('Load preview')}</Button>
          </div>
        </div>
      </div>
    )
  } else if (current?.error) stage = <InfoCard item={item} onDownload={() => void download()} note={current.error} />
  else if (!current?.file) stage = <div className="mx-auto w-full max-w-3xl animate-pulse space-y-2 p-6"><div className="h-6 rounded bg-white/10" /><div className="h-6 rounded bg-white/10" /><div className="h-6 w-2/3 rounded bg-white/10" /></div>
  else stage = <PreviewBody key={item.id} source={{ name: item.name, blob: current.file.blob }} />

  return createPortal(
    <div className="fixed inset-0 z-[70] grid place-items-center p-2 sm:p-6">
    <div className="scrim" onClick={onClose} aria-hidden />
    <div ref={root} tabIndex={-1} role="dialog" aria-modal="true" aria-label={tr('Preview of {{name}}', { name: item.name })}
      className="relative flex h-[min(85dvh,42rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-[#18181B] text-white shadow-2xl outline-none">
      <header className="flex shrink-0 items-center gap-2 px-2 py-2 sm:gap-3 sm:px-3">
        <button type="button" onClick={onClose} aria-label={tr('Close preview')} className={DARK_BTN}><X size={20} /></button>
        <span className="grid h-7 shrink-0 place-items-center rounded-md bg-white/10 px-2 text-[0.65rem] font-semibold uppercase tracking-wide text-white/80">{extOf(item.name) || <Icon size={14} />}</span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-medium" title={item.name}>{item.name}</h2>
          <p className="truncate text-xs text-white/60">
            {current?.file ? fmtBytes(current.file.size) : item.size ? fmtBytes(item.size) : '—'}
            {items.length > 1 && tr(' · {{value}} of {{total}}', { value: index + 1, total: items.length })}
          </p>
        </div>
        {items.length > 1 && (
          <>
            <button type="button" className={cn(DARK_BTN, 'gap-1 px-2 text-sm')} disabled={index === 0} onClick={() => onIndexChange(index - 1)} aria-label={tr('Previous file')}><ChevronLeft size={18} /><span className="hidden md:inline">{tr('Previous')}</span></button>
            <button type="button" className={cn(DARK_BTN, 'gap-1 px-2 text-sm')} disabled={index === last} onClick={() => onIndexChange(index + 1)} aria-label={tr('Next file')}><span className="hidden md:inline">{tr('Next')}</span><ChevronRight size={18} /></button>
          </>
        )}
        <button type="button" className={cn(DARK_BTN, 'gap-1.5 px-2.5 text-sm')} onClick={() => void download()} aria-label={tr('Download')}><Download size={17} /><span className="hidden sm:inline">{tr('Download')}</span></button>
      </header>
      <main className="min-h-0 min-w-0 flex-1 overflow-hidden"
        onClick={(e) => { const t = e.target as HTMLElement; if (t === e.currentTarget || t.dataset.backdrop !== undefined) onClose() }}>{stage}</main>
    </div>
    </div>,
    document.body,
  )
}
