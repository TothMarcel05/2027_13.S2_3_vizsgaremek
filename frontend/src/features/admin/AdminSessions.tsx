import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, LogOut, MonitorSmartphone } from 'lucide-react'
import { adminApi } from '../../api/services'
import type { AdminSession } from '../../api/types'
import { useAction } from '../../lib/data'
import { fmtDate, timeAgo, utc } from '../../lib/utils'
import { Badge, Button, EmptyState, ErrorState, SkeletonGrid, Switch } from '../../components/ui/core'
import { useConfirm } from '../../components/ui/overlay'

const PAGE_SIZE = 15

/** Shortens a raw User-Agent to "Browser on OS". Falls back to the raw text. */
function describeDevice(ua: string | null): string {
  if (!ua) return 'Unknown device'
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : null
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS'
    : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : null
  return browser && os ? `${browser} on ${os}` : browser ?? os ?? ua
}

function statusOf(s: AdminSession) {
  if (s.isRevoked) return <Badge tone="red">Revoked</Badge>
  if (s.isExpired) return <Badge tone="neutral">Expired</Badge>
  return <Badge tone="sage" dot>Active</Badge>
}

export function AdminSessions() {
  const confirm = useConfirm()
  const [page, setPage] = useState(1)
  const [activeOnly, setActiveOnly] = useState(true)
  const query = useQuery({
    queryKey: ['admin-sessions', page, activeOnly],
    queryFn: () => adminApi.sessions({ page, limit: PAGE_SIZE, activeOnly }),
    placeholderData: (prev) => prev,
  })
  const revoke = useAction((id: string) => adminApi.revokeSession(id), { success: 'Session revoked' })
  const revokeUser = useAction((id: string) => adminApi.revokeUserSessions(id), { success: 'All sessions of the user revoked' })

  const total = query.data?.totalCount ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  useEffect(() => { if (page > pages) setPage(pages) }, [page, pages])

  const onRevoke = async (s: AdminSession) => {
    if (await confirm({ title: 'Revoke this session?', message: `${s.userName} will have to sign in again on ${describeDevice(s.deviceInfo)}. An access token already issued stays valid until it expires.`, confirmLabel: 'Revoke session', danger: true })) revoke.mutate(s.sessionId)
  }
  const onRevokeUser = async (s: AdminSession) => {
    if (await confirm({ title: `Revoke every session of ${s.userName}?`, message: 'They will be signed out everywhere once their current access token expires.', confirmLabel: 'Revoke all', danger: true })) revokeUser.mutate(s.userId)
  }

  if (query.isError) return <ErrorState error={query.error} retry={() => query.refetch()} />
  return (
    <section className="card relative overflow-hidden">
      {query.isFetching && <div className="loading-line" />}
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
        <label className="flex items-center gap-2 text-sm"><Switch label="Only active sessions" checked={activeOnly} onChange={(v) => { setActiveOnly(v); setPage(1) }} />Only active</label>
        <span className="ml-auto text-sm text-muted">{total} session{total === 1 ? '' : 's'}</span>
      </div>
      {query.isPending ? <SkeletonGrid count={6} className="space-y-2 p-3" item="h-11" /> : (
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead><tr><th>User</th><th>Device</th><th>IP address</th><th>Started</th><th>Last active</th><th>Expires</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {query.data?.items.map((s) => {
                const live = !s.isRevoked && !s.isExpired
                const lastActive = s.updatedAt ?? s.createdAt
                return (
                  <tr key={s.sessionId}>
                    <td><div className="min-w-0 max-w-56"><p className="truncate font-medium" title={s.userName}>{s.userName}</p><p className="truncate text-xs text-muted" title={s.userEmail}>{s.userEmail}</p></div></td>
                    <td><div className="max-w-56"><p className="truncate" title={s.deviceInfo ?? undefined}>{describeDevice(s.deviceInfo)}</p>{s.isCurrent && <Badge tone="accent">This session</Badge>}</div></td>
                    <td className="text-muted">{s.ipAddress || '—'}</td>
                    <td className="whitespace-nowrap text-muted">{s.createdAt ? fmtDate(utc(s.createdAt)) : '—'}</td>
                    <td className="whitespace-nowrap text-muted">{lastActive ? timeAgo(utc(lastActive)) : '—'}</td>
                    <td className="whitespace-nowrap text-muted">{fmtDate(utc(s.expiresAt))}</td>
                    <td>{statusOf(s)}</td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" icon={<LogOut size={14} />} disabled={!live || s.isCurrent} title={s.isCurrent ? 'You can’t revoke the session you’re using' : 'Revoke this session'} onClick={() => onRevoke(s)}>Revoke</Button>
                        <Button size="sm" variant="ghost" disabled={!live || s.isCurrent} title="Revoke every session of this user" onClick={() => onRevokeUser(s)}>All</Button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {!query.isPending && !total && <EmptyState icon={<MonitorSmartphone size={18} />} title={activeOnly ? 'No active sessions' : 'No sessions yet'} />}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line p-3 text-sm">
        <span className="text-muted">{total ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} of ${total}` : '0 results'}</span>
        <nav className="flex items-center gap-1" aria-label="Pagination">
          <Button size="sm" variant="ghost" icon={<ChevronLeft size={15} />} aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)} />
          <span className="px-2 tabular-nums text-muted">{page} / {pages}</span>
          <Button size="sm" variant="ghost" icon={<ChevronRight size={15} />} aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)} />
        </nav>
      </div>
    </section>
  )
}
