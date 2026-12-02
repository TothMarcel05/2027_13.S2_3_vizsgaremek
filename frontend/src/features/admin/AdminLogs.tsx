import { useDeferredValue, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw, ScrollText, Search } from 'lucide-react'
import { adminApi } from '../../api/services'
import type { LogEntry } from '../../api/types'
import { cn, fmtBytes } from '../../lib/utils'
import { Button, EmptyState, ErrorState, Select, Skeleton, Switch } from '../../components/ui/core'

/** Level badge colour comes from the shared tone variables; verbose levels stay muted. */
const LEVELS: Record<string, { tone: string | null }> = {
  VRB: { tone: null }, DBG: { tone: null },
  INF: { tone: 'blue' }, WRN: { tone: 'amber' }, ERR: { tone: 'red' }, FTL: { tone: 'red' },
}

const LIMITS = [100, 200, 500, 1000]
const TAIL_MS = 5000

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour12: false }) : '--:--:--')

function Line({ e }: { e: LogEntry }) {
  const tone = LEVELS[e.level]?.tone ?? null
  const severe = e.level === 'ERR' || e.level === 'FTL'
  return (
    <div className={cn('flex gap-2 px-3 py-0.5 leading-relaxed', severe && 'bg-[var(--tone-red-bg)]', e.level === 'WRN' && 'bg-[var(--tone-amber-bg)]')}>
      <span className="shrink-0 tabular-nums text-muted" title={e.timestamp ?? undefined}>{time(e.timestamp)}</span>
      <span className={cn('w-8 shrink-0 font-semibold', tone ? `tone-${tone}` : 'text-muted')} style={tone ? { color: 'var(--fg-tone)' } : undefined}>{e.level}</span>
      <span className="min-w-0 whitespace-pre-wrap break-words">
        {e.category && <span className="text-muted">{e.category.split('.').pop()}: </span>}{e.message}
      </span>
    </div>
  )
}

export function AdminLogs() {
  const [level, setLevel] = useState('')
  const [search, setSearch] = useState('')
  const [file, setFile] = useState('')
  const [limit, setLimit] = useState(200)
  const [tail, setTail] = useState(false)
  const term = useDeferredValue(search)
  const box = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  const query = useQuery({
    queryKey: ['admin-logs', file, level, term, limit],
    queryFn: () => adminApi.logs({ file, level, search: term, limit }),
    placeholderData: (prev) => prev,
    refetchInterval: tail ? TAIL_MS : false,
  })

  // Follow the newest line unless the reader scrolled up.
  useEffect(() => {
    const el = box.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [query.data])

  const onScroll = () => {
    const el = box.current
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32
  }

  if (query.isError) return <ErrorState error={query.error} retry={() => query.refetch()} />
  const data = query.data
  return (
    <section className="card relative overflow-hidden">
      {query.isFetching && <div className="loading-line" />}
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <label className="search-box flex-1 sm:flex-none"><Search size={15} /><input aria-label="Search logs" placeholder="Search messages" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
        <Select aria-label="Log level" className="!w-auto" value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="">All levels</option>
          <option value="INF">Information</option>
          <option value="WRN">Warning</option>
          <option value="ERR">Error</option>
          <option value="FTL">Critical</option>
          <option value="DBG">Debug</option>
        </Select>
        <Select aria-label="Log file" className="!w-auto" value={file} onChange={(e) => { setFile(e.target.value); stick.current = true }}>
          <option value="">{data?.files[0] ? `Latest (${data.files[0].name})` : 'Latest file'}</option>
          {data?.files.map((f) => <option key={f.name} value={f.name}>{f.name} · {fmtBytes(f.sizeBytes)}</option>)}
        </Select>
        <Select aria-label="Entries to show" className="!w-auto" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
          {LIMITS.map((n) => <option key={n} value={n}>Last {n}</option>)}
        </Select>
        <label className="flex items-center gap-2 text-sm"><Switch label="Follow new entries" checked={tail} onChange={setTail} />Live</label>
        <Button size="sm" icon={<RefreshCw size={14} className={cn(query.isFetching && 'animate-spin')} />} onClick={() => { stick.current = true; void query.refetch() }}>Refresh</Button>
      </div>
      {!data ? <div className="p-3"><Skeleton className="h-72" /></div> : !data.entries.length ? (
        <EmptyState icon={<ScrollText size={18} />} title={data.totalEntries ? 'No entries match your filters' : 'No log entries yet'}>
          {data.totalEntries ? 'Try another level or search term.' : 'The backend writes to its logs folder as soon as something happens.'}
        </EmptyState>
      ) : (
        <div ref={box} onScroll={onScroll} role="log" aria-label="Backend log" tabIndex={0}
          className="max-h-[32rem] min-h-72 overflow-auto bg-bg py-2 font-mono text-xs">
          {data.entries.map((e, i) => <Line key={`${e.timestamp}-${i}`} e={e} />)}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line p-3 text-sm text-muted">
        <span>{data ? `${data.entries.length} of ${data.matchedEntries} matching entries${data.truncated ? ' (older ones hidden)' : ''} · ${data.totalEntries} in file` : 'Loading…'}</span>
        {data?.file && <span className="font-mono text-xs">{data.file}</span>}
      </div>
    </section>
  )
}
