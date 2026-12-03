import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, LogOut, MonitorSmartphone } from 'lucide-react'
import { adminApi } from '../../api/services'
import type { AdminSession } from '../../api/types'
import { useAction } from '../../lib/data'
import { fmtDate, timeAgo, utc } from '../../lib/utils'
import { Badge, Button, EmptyState, ErrorState, SkeletonGrid, Switch } from '../../components/ui/core'
import { useConfirm } from '../../components/ui/overlay'
import { tr, useLanguage } from '../../i18n'

const PAGE_SIZE = 15

/** Shortens a raw User-Agent to "Browser on OS". Falls back to the raw text. */
function describeDevice(ua: string | null): string {
  if (!ua) return tr('Unknown device')
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : null
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS'
    : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : null
  return browser && os ? tr('{{browser}} on {{os}}', { browser, os }) : browser ?? os ?? ua
}

function statusOf(s: AdminSession) {
  if (s.isRevoked) return <Badge tone="red">{tr('Revoked')}</Badge>
  if (s.isExpired) return <Badge tone="neutral">{tr('Expired')}</Badge>
  return <Badge tone="sage" dot>{tr('Active')}</Badge>
}

export function AdminSessions() {
  useLanguage()
  const confirm = useConfirm()
  const [page, setPage] = useState(1)
  const [activeOnly, setActiveOnly] = useState(true)
  const query = useQuery({
    queryKey: ['admin-sessions', page, activeOnly],
    queryFn: () => adminApi.sessions({ page, limit: PAGE_SIZE, activeOnly }),
    placeholderData: (prev) => prev,
  })
  const revoke = useAction((id: string) => adminApi.revokeSession(id), { success: tr('Session revoked') })
  const revokeUser = useAction((id: string) => adminApi.revokeUserSessions(id), { success: tr('All sessions of the user revoked') })

  const total = query.data?.totalCount ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  useEffect(() => { if (page > pages) setPage(pages) }, [page, pages])

  const onRevoke = async (s: AdminSession) => {
    if (await confirm({ title: tr('Revoke this session?'), message: tr('{{userName}} will have to sign in again on {{value}}. An access token already issued stays valid until it expires.', { userName: s.userName, value: describeDevice(s.deviceInfo) }), confirmLabel: tr('Revoke session'), danger: true })) revoke.mutate(s.sessionId)
  }
  const onRevokeUser = async (s: AdminSession) => {
    if (await confirm({ title: tr('Revoke every session of {{userName}}?', { userName: s.userName }), message: tr('They will be signed out everywhere once their current access token expires.'), confirmLabel: tr('Revoke all'), danger: true })) revokeUser.mutate(s.userId)
  }

  if (query.isError) return <ErrorState error={query.error} retry={() => query.refetch()} />
  return (
    <section className="card relative overflow-hidden">
      {query.isFetching && <div className="loading-line" />}
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
        <label className="flex items-center gap-2 text-sm"><Switch label={tr('Only active sessions')} checked={activeOnly} onChange={(v) => { setActiveOnly(v); setPage(1) }} />{tr('Only active')}</label>
        <span className="ms-auto text-sm text-muted">{tr('{{count}} sessions', { count: total })}</span>
      </div>
      {query.isPending ? <SkeletonGrid count={6} className="space-y-2 p-3" item="h-11" /> : (
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead><tr><th>{tr('User')}</th><th>{tr('Device')}</th><th>{tr('IP address')}</th><th>{tr('Started')}</th><th>{tr('Last active')}</th><th>{tr('Expires')}</th><th>{tr('Status')}</th><th><span className="sr-only">{tr('Actions')}</span></th></tr></thead>
            <tbody>
              {query.data?.items.map((s) => {
                const live = !s.isRevoked && !s.isExpired
                const lastActive = s.updatedAt ?? s.createdAt
                return (
                  <tr key={s.sessionId}>
                    <td><div className="min-w-0 max-w-56"><p className="truncate font-medium" title={s.userName}>{s.userName}</p><p className="truncate text-xs text-muted" title={s.userEmail}>{s.userEmail}</p></div></td>
                    <td><div className="max-w-56"><p className="truncate" title={s.deviceInfo ?? undefined}>{describeDevice(s.deviceInfo)}</p>{s.isCurrent && <Badge tone="accent">{tr('This session')}</Badge>}</div></td>
                    <td className="text-muted">{s.ipAddress || '—'}</td>
                    <td className="whitespace-nowrap text-muted">{s.createdAt ? fmtDate(utc(s.createdAt)) : '—'}</td>
                    <td className="whitespace-nowrap text-muted">{lastActive ? timeAgo(utc(lastActive)) : '—'}</td>
                    <td className="whitespace-nowrap text-muted">{fmtDate(utc(s.expiresAt))}</td>
                    <td>{statusOf(s)}</td>
                    <td>
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" icon={<LogOut size={14} />} disabled={!live || s.isCurrent} title={s.isCurrent ? tr('You can’t revoke the session you’re using') : tr('Revoke this session')} onClick={() => onRevoke(s)}>{tr('Revoke')}</Button>
                        <Button size="sm" variant="ghost" disabled={!live || s.isCurrent} title={tr('Revoke every session of this user')} onClick={() => onRevokeUser(s)}>{tr('All')}</Button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {!query.isPending && !total && <EmptyState icon={<MonitorSmartphone size={18} />} title={activeOnly ? tr('No active sessions') : tr('No sessions yet')} />}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line p-3 text-sm">
        <span className="text-muted">{total ? tr('{{value}}–{{value2}} of {{total}}', { value: (page - 1) * PAGE_SIZE + 1, value2: Math.min(page * PAGE_SIZE, total), total }) : '0 results'}</span>
        <nav className="flex items-center gap-1" aria-label={tr('Pagination')}>
          <Button size="sm" variant="ghost" icon={<ChevronLeft size={15} />} aria-label={tr('Previous page')} disabled={page <= 1} onClick={() => setPage(page - 1)} />
          <span className="px-2 tabular-nums text-muted">{page} / {pages}</span>
          <Button size="sm" variant="ghost" icon={<ChevronRight size={15} />} aria-label={tr('Next page')} disabled={page >= pages} onClick={() => setPage(page + 1)} />
        </nav>
      </div>
    </section>
  )
}
