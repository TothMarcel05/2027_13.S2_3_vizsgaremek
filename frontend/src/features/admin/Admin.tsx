import { useDeferredValue, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { BarChart3, ChevronLeft, ChevronRight, MonitorSmartphone, ScrollText, Search, ShieldCheck, Users } from 'lucide-react'
import { ADMIN_AVAILABLE, adminApi } from '../../api/services'
import type { Role, SystemRole, User } from '../../api/types'
import { useAction, useMe } from '../../lib/data'
import { cn, timeAgo } from '../../lib/utils'
import { MOTION } from '../../lib/motion'
import { Avatar, Badge, Button, EmptyState, ErrorState, PageHeader, Segmented, Select, SkeletonGrid, Switch } from '../../components/ui/core'
import { useConfirm } from '../../components/ui/overlay'
import { UserLink } from '../../components/userProfileContext'
import { AdminLogs } from './AdminLogs'
import { AdminSessions } from './AdminSessions'
import { AdminStats } from './AdminStats'

const PAGE_SIZE = 8

function UserTable({ roles }: { roles: Role[] }) {
  const me = useMe()
  const confirm = useConfirm()
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('')
  const [page, setPage] = useState(1)
  const term = useDeferredValue(search)
  const query = useQuery({
    queryKey: ['admin-users', term, role, page],
    queryFn: () => adminApi.users({ search: term, role, page, pageSize: PAGE_SIZE }),
    placeholderData: (prev) => prev,
  })
  const update = useAction((v: { id: string; patch: Partial<User> }) => adminApi.updateUser(v.id, v.patch), { success: 'User updated' })
  const total = query.data?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  useEffect(() => { if (page > pages) setPage(pages) }, [page, pages])

  const toggle = async (u: User) => {
    if (u.active && !(await confirm({ title: `Suspend ${u.name}?`, message: 'They won’t be able to sign in until reactivated.', confirmLabel: 'Suspend user', danger: true }))) return
    update.mutate({ id: u.id, patch: { active: !u.active } })
  }

  if (query.isError) return <ErrorState error={query.error} retry={() => query.refetch()} />
  return (
    <section className="card relative overflow-hidden">
      {query.isFetching && <div className="loading-line" />}
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <label className="search-box flex-1 sm:flex-none"><Search size={15} /><input aria-label="Search users" placeholder="Search name or email" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} /></label>
        <Select aria-label="Filter by role" className="!w-auto" value={role} onChange={(e) => { setRole(e.target.value); setPage(1) }}>
          <option value="">All roles</option>
          {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </Select>
        <span className="ml-auto text-sm text-muted">{total} users</span>
      </div>
      {query.isPending ? <SkeletonGrid count={PAGE_SIZE} className="space-y-2 p-3" item="h-11" /> : (
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead><tr><th>User</th><th>System role</th><th>2FA</th><th>Last seen</th><th>Status</th></tr></thead>
            <tbody>
              {query.data?.items.map((u, i) => (
                <motion.tr key={u.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.025 }}>
                  <td><div className="flex items-center gap-2.5"><UserLink userId={u.id} hint={{ name: u.name, avatarUrl: u.avatarUrl, bio: u.bio, fromAdmin: true }} label={`Open profile of ${u.name}`} className="shrink-0 !rounded-full"><Avatar user={u} size={30} /></UserLink><div className="min-w-0 max-w-64 sm:max-w-80"><p className="truncate font-medium" title={u.name}><UserLink userId={u.id} hint={{ name: u.name, avatarUrl: u.avatarUrl, bio: u.bio, fromAdmin: true }} className="max-w-full truncate !rounded-sm">{u.name}</UserLink>{u.id === me?.id && <span className="text-muted"> (you)</span>}</p><p className="truncate text-xs text-muted" title={u.email}>{u.email}</p></div></div></td>
                  <td>
                    <Select aria-label={`System role for ${u.name}`} className="!w-36" value={u.systemRole} disabled={u.id === me?.id} onChange={(e) => update.mutate({ id: u.id, patch: { systemRole: e.target.value as SystemRole } })}>
                      {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </Select>
                  </td>
                  <td>{u.twoFactor ? <Badge tone="sage">{u.twoFactor === 'totp' ? 'App' : 'Email'}</Badge> : <span className="text-muted">—</span>}</td>
                  <td className="text-muted">{timeAgo(u.lastSeen)}</td>
                  <td><div className="flex items-center gap-2"><Switch label={`${u.name} active`} checked={u.active} disabled={u.id === me?.id} onChange={() => toggle(u)} /><span className={cn('text-xs', !u.active && 'text-danger')}>{u.active ? 'Active' : 'Suspended'}</span></div></td>
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!query.isPending && !total && <EmptyState icon={<Users size={18} />} title="No users match your search" />}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line p-3 text-sm">
        <span className="text-muted">{total ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} of ${total}` : '0 results'}</span>
        <nav className="flex flex-wrap items-center gap-1" aria-label="Pagination">
          <Button size="sm" variant="ghost" icon={<ChevronLeft size={15} />} aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)} />
          {Array.from({ length: pages }, (_, i) => i + 1).map((n) => <Button key={n} size="sm" variant={n === page ? 'soft' : 'ghost'} aria-current={n === page ? 'page' : undefined} onClick={() => setPage(n)}>{n}</Button>)}
          <Button size="sm" variant="ghost" icon={<ChevronRight size={15} />} aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)} />
        </nav>
      </div>
    </section>
  )
}

type Tab = 'users' | 'stats' | 'sessions' | 'logs'

export function Admin() {
  const [tab, setTab] = useState<Tab>('users')
  const systemRoles = adminApi.systemRoles()
  return (
    <>
      <PageHeader eyebrow="System administration" title="Admin" description="Accounts, platform statistics, active sessions and the backend log." />
      {!ADMIN_AVAILABLE ? (
        <div className="card">
          <EmptyState icon={<ShieldCheck size={20} />} title="Admin needs the live backend">
            It has no demo data. Start the API and set VITE_USE_MOCK=false to use it.
          </EmptyState>
        </div>
      ) : (
        <>
          <div className="mb-4">
            <Segmented label="Admin section" value={tab} onChange={setTab} options={[
              { value: 'users', label: <><Users size={14} /> Users</> },
              { value: 'stats', label: <><BarChart3 size={14} /> Statistics</> },
              { value: 'sessions', label: <><MonitorSmartphone size={14} /> Sessions</> },
              { value: 'logs', label: <><ScrollText size={14} /> Backend logs</> },
            ]} />
          </div>
          <AnimatePresence mode="wait">
            <motion.div key={tab} initial="hidden" animate="show" exit="exit" variants={MOTION.page}>
              {tab === 'users' ? <UserTable roles={systemRoles} />
                : tab === 'stats' ? <AdminStats />
                : tab === 'sessions' ? <AdminSessions />
                : <AdminLogs />}
            </motion.div>
          </AnimatePresence>
        </>
      )}
    </>
  )
}
