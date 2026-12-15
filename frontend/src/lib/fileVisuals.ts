import { createElement } from 'react'
import { AlignLeft, Braces, Database, File, FileArchive, FileAudio, FileCode, FileImage, FileSpreadsheet, FileText, FileType, FileVideo, Folder, Globe, Palette, Presentation, Terminal, type LucideIcon } from 'lucide-react'

export type FileVisual = {
  Icon: LucideIcon
  /** CSS class (`ft-*` in base.css) that sets the tinted background and accent colour, light and dark. */
  tone: string
  /** Short uppercase badge, e.g. PDF, TXT, DOCX. */
  badge: string
}

const IMAGE = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif', 'fig']
const VIDEO = ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v']
const AUDIO = ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac']
const TEXT = ['txt', 'md', 'log', 'rtf']
const CODE = ['py', 'java', 'sh', 'bash', 'ps1', 'psm1', 'bat', 'cmd', 'cpp', 'cc', 'c', 'h', 'hpp', 'php', 'rb', 'go', 'rs', 'kt', 'swift', 'vue', 'lua', 'pl', 'r', 'dart']

/** Rounded-square emblem with a short glyph (C#, TS, JS), drawn as a Lucide-compatible icon. */
const glyph = (text: string): LucideIcon => {
  const Glyph = ({ size = 24, strokeWidth = 2, className }: { size?: number | string; strokeWidth?: number | string; className?: string }) =>
    createElement('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round', className, 'aria-hidden': true },
      createElement('rect', { x: 2.5, y: 2.5, width: 19, height: 19, rx: 4.5 }),
      createElement('text', { x: 12, y: 15.6, textAnchor: 'middle', fontSize: text.length > 1 ? 9.5 : 11, fontWeight: 800, fontFamily: 'system-ui, sans-serif', fill: 'currentColor', stroke: 'none' }, text))
  return Glyph as unknown as LucideIcon
}
const CsIcon = glyph('C#')
const TsIcon = glyph('TS')
const JsIcon = glyph('JS')

export const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '')

/** Icon, tint and badge for a file, from its extension and MIME type. */
export function fileVisual(name: string, mime = '', isFolder = false): FileVisual {
  if (isFolder) return { Icon: Folder, tone: 'ft-folder', badge: '' }
  const ext = extOf(name)
  const badge = ext ? ext.toUpperCase().slice(0, 5) : ''
  if (ext === 'pdf' || mime === 'application/pdf') return { Icon: FileText, tone: 'ft-pdf', badge: 'PDF' }
  if (IMAGE.includes(ext) || mime.startsWith('image/')) return { Icon: FileImage, tone: 'ft-image', badge: 'IMAGE' }
  if (VIDEO.includes(ext) || mime.startsWith('video/')) return { Icon: FileVideo, tone: 'ft-video', badge: 'VIDEO' }
  if (AUDIO.includes(ext) || mime.startsWith('audio/')) return { Icon: FileAudio, tone: 'ft-audio', badge: 'AUDIO' }
  if (['doc', 'docx', 'odt'].includes(ext)) return { Icon: FileType, tone: 'ft-doc', badge }
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return { Icon: FileSpreadsheet, tone: 'ft-sheet', badge }
  if (['ppt', 'pptx', 'odp'].includes(ext)) return { Icon: Presentation, tone: 'ft-slides', badge }
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return { Icon: FileArchive, tone: 'ft-archive', badge: ext === 'gz' ? 'GZ' : badge }
  if (ext === 'cs') return { Icon: CsIcon, tone: 'ft-cs', badge: 'C#' }
  if (['sql', 'db', 'sqlite', 'sqlite3', 'mdb'].includes(ext)) return { Icon: Database, tone: 'ft-sql', badge: ext === 'sql' ? 'SQL' : badge }
  if (ext === 'ts' || ext === 'tsx') return { Icon: TsIcon, tone: 'ft-ts', badge }
  if (ext === 'js' || ext === 'jsx' || ext === 'mjs' || ext === 'cjs') return { Icon: JsIcon, tone: 'ft-js', badge }
  if (ext === 'html' || ext === 'htm') return { Icon: Globe, tone: 'ft-html', badge }
  if (['css', 'scss', 'sass', 'less'].includes(ext)) return { Icon: Palette, tone: 'ft-css', badge }
  if (['json', 'yaml', 'yml', 'xml', 'toml', 'ini'].includes(ext)) return { Icon: Braces, tone: 'ft-data', badge }
  if (['sh', 'bash', 'ps1', 'psm1', 'bat', 'cmd'].includes(ext)) return { Icon: Terminal, tone: 'ft-shell', badge }
  if (CODE.includes(ext)) return { Icon: FileCode, tone: 'ft-code', badge }
  if (TEXT.includes(ext) || mime.startsWith('text/')) return { Icon: AlignLeft, tone: 'ft-text', badge: badge || 'TXT' }
  return { Icon: File, tone: 'ft-other', badge }
}
