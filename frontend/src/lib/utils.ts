import { useEffect, useState } from 'react'
import { dateLocale, tr, useLanguage } from '../i18n'

export const cn = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

/** A steady avatar or tile colour for records the backend gives no colour. */
/**
 * A person's given name. Names are stored Hungarian-style, family name first ("Tóth Eszter"),
 * so the given name is the last word; a one-word name is returned as is.
 */
export const extractGivenName = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return parts[parts.length - 1] ?? ''
}
export const hueFrom =(id: string) => [...id].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) % 360, 7)

const DAY = 86_400_000
/** A bare `yyyy-mm-dd` means that calendar day here; `new Date` alone would read it as UTC midnight. */
const parseDate = (iso: string) => new Date(/^\d{4}-\d\d-\d\d$/.test(iso) ? `${iso}T00:00` : iso)
export const fmtDate = (iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) =>
  iso ? parseDate(iso).toLocaleDateString(dateLocale(), opts) : '—'
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes())
export const sameDay = (a: Date, b: Date) => startOfDay(a).getTime() === startOfDay(b).getTime()
export const daysUntil = (iso: string) => Math.round((startOfDay(parseDate(iso)).getTime() - startOfDay(new Date()).getTime()) / DAY)

export function dueLabel(iso: string | null) {
  if (!iso) return tr('No due date')
  const d = daysUntil(iso)
  if (d === 0) return tr('Today')
  if (d === 1) return tr('Tomorrow')
  if (d === -1) return tr('Yesterday')
  if (d < 0) return tr('{{value}} days overdue', { value: -d })
  return d < 7 ? tr('In {{d}} days', { d }) : fmtDate(iso)
}

export function timeAgo(iso: string) {
  const mins = Math.floor((Date.now() - Date.parse(iso)) / 60_000)
  if (mins < 1) return tr('just now')
  if (mins < 60) return tr('{{mins}}m ago', { mins })
  if (mins < 1440) return tr('{{value}}h ago', { value: Math.floor(mins / 60) })
  const days = Math.floor(mins / 1440)
  return days < 30 ? tr('{{days}}d ago', { days }) : fmtDate(iso)
}

export function fmtBytes(n: number) {
  if (!n) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1000)))
  const v = n / 1000 ** i
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`
}

/** yyyy-mm-dd and yyyy-mm-ddThh:mm in local time, for native inputs. */
export const toDateInput = (iso: string | null | undefined) => (iso ? toDateTimeInput(new Date(iso)).slice(0, 10) : '')
export const toDateTimeInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
export const fromDateInput = (v: string) => (v ? new Date(`${v}T17:00`).toISOString() : null)

export function useMediaQuery(query: string) {
  useLanguage()
  const [match, setMatch] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = () => setMatch(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [query])
  return match
}

/** The database stores UTC, but the API sends it without a zone, which browsers read as local time. */
export const utc = (value: string) => (/(Z|[+-]\d\d:\d\d)$/i.test(value) ? value : `${value}Z`)

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Shortens a raw User-Agent to "Browser on OS". Falls back to the raw text. */
export function describeDevice(ua: string | null): string {
  if (!ua) return tr('Unknown device')
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : null
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS'
    : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : null
  return browser && os ? tr('{{browser}} on {{os}}', { browser, os }) : browser ?? os ?? ua
}
