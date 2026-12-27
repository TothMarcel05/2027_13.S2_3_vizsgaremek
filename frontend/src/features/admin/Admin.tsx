import { useDeferredValue, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { BarChart3, ChevronLeft, ChevronRight, KeyRound, MonitorSmartphone, ScrollText, Search, ShieldCheck, Users } from 'lucide-react'
import { ADMIN_AVAILABLE, adminApi } from '../../api/services'
import type { Role, SystemRole, User } from '../../api/types'
import { useAction, useMe } from '../../lib/data'
import { cn, timeAgo } from '../../lib/utils'
import { MOTION } from '../../lib/motion'
import { Avatar, Badge, Button, EmptyState, ErrorState, PageHeader, Segmented, Select, SkeletonGrid, Switch } from '../../components/ui/core'
import { useConfirm } from '../../components/ui/overlay'
import { UserLink } from '../../components/userProfileContext'
import { RoleMatrix } from '../../components/RoleMatrix'
import { AdminLogs } from './AdminLogs'
import { AdminSessions } from './AdminSessions'
import { AdminStats } from './AdminStats'
import { tr, useLanguage } from '../../i18n'

const PAGE_SIZE = 8

function UserTable({ roles }: { roles: Role[] }) {
  useLanguage()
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
  const update = useAction((v: { id: string; patch: Partial<User> }) => adminApi.updateUser(v.id, v.patch), { success: tr('User updated') })
  const total = query.data?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  // The last page can disappear, for example when its only row is filtered out.
  if (page > pages) setPage(pages)

  const toggle = async (u: User) => {
    if (u.active && !(await confirm({ title: tr('Suspend {{name}}?', { name: u.name }), message: tr('They won’t be able to sign in until reactivated.'), confirmLabel: tr('Suspend user'), danger: true }))) return
    update.mutate({ id: u.id, patch: { active: !u.active } })
  }

  if (query.isError) return <ErrorState error={query.error} retry={() => query.refetch()} />
  return (
    <section className="card relative min-w-0 overflow-hidden">
      {query.isFetching && <div className="loading-line" />}
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <label className="search-box flex-1 sm:flex-none"><Search size={15} /><input aria-label={tr('Search users')} placeholder={tr('Search name or email')} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} /></label>
        <Select aria-label={tr('Filter by role')} className="!w-auto" value={role} onChange={(e) => { setRole(e.target.value); setPage(1) }}>
          <option value="">{tr('All roles')}</option>
          {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </Select>
        <span className="ms-auto text-sm text-muted">{tr('{{total}} users', { total })}</span>
      </div>
      {query.isPending ? <SkeletonGrid count={PAGE_SIZE} className="space-y-2 p-3" item="h-11" /> : (
        <div className="w-full overflow-x-auto">
          <table className="data-table">
            <thead><tr><th>{tr('User')}</th><th>{tr('System role')}</th><th>{tr('2FA')}</th><th>{tr('Last seen')}</th><th>{tr('Status')}</th></tr></thead>
            <tbody>
              {query.data?.items.map((u, i) => (
                <motion.tr key={u.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.025 }}>
                  <td><div className="flex items-center gap-2.5"><UserLink userId={u.id} hint={{ name: u.name, avatarUrl: u.avatarUrl, bio: u.bio, fromAdmin: true }} label={tr('Open profile of {{name}}', { name: u.name })} className="shrink-0 !rounded-full"><Avatar user={u} size={30} /></UserLink><div className="min-w-0 max-w-64 sm:max-w-80"><p className="truncate font-medium" title={u.name}><UserLink userId={u.id} hint={{ name: u.name, avatarUrl: u.avatarUrl, bio: u.bio, fromAdmin: true }} className="max-w-full truncate !rounded-sm">{u.name}</UserLink>{u.id === me?.id && <span className="text-muted">{' '}{tr('(you)')}</span>}</p><p className="truncate text-xs text-muted" title={u.email}>{u.email}</p></div></div></td>
                  <td>
                    <Select aria-label={tr('System role for {{name}}', { name: u.name })} className="!w-36" value={u.systemRole} disabled={u.id === me?.id} onChange={(e) => update.mutate({ id: u.id, patch: { systemRole: e.target.value as SystemRole } })}>
                      {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </Select>
                  </td>
                  <td>{u.twoFactor ? <Badge tone="sage">{u.twoFactor === 'totp' ? tr('App') : tr('Email')}</Badge> : <span className="text-muted">—</span>}</td>
                  <td className="text-muted">{timeAgo(u.lastSeen)}</td>
                  <td><div className="flex items-center gap-2"><Switch label={tr('{{name}} active', { name: u.name })} checked={u.active} disabled={u.id === me?.id} onChange={() => toggle(u)} /><span className={cn('text-xs', !u.active && 'text-danger')}>{u.active ? tr('Active') : tr('Suspended')}</span></div></td>
                </motion.tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!query.isPending && !total && <EmptyState icon={<Users size={18} />} title={tr('No users match your search')} />}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line p-3 text-sm">
        <span className="text-muted">{total ? tr('{{value}}–{{value2}} of {{total}}', { value: (page - 1) * PAGE_SIZE + 1, value2: Math.min(page * PAGE_SIZE, total), total }) : '0 results'}</span>
        <nav className="flex flex-wrap items-center gap-1" aria-label={tr('Pagination')}>
          <Button size="sm" variant="ghost" icon={<ChevronLeft size={15} />} aria-label={tr('Previous page')} disabled={page <= 1} onClick={() => setPage(page - 1)} />
          {Array.from({ length: pages }, (_, i) => i + 1).map((n) => <Button key={n} size="sm" variant={n === page ? 'soft' : 'ghost'} aria-current={n === page ? 'page' : undefined} onClick={() => setPage(n)}>{n}</Button>)}
          <Button size="sm" variant="ghost" icon={<ChevronRight size={15} />} aria-label={tr('Next page')} disabled={page >= pages} onClick={() => setPage(page + 1)} />
        </nav>
      </div>
    </section>
  )
}

/** Global roles: every role here is a default role that all workspaces share. */
function AdminRoles() {
  const language = useLanguage()
  const query = useQuery({ queryKey: ['admin-roles'], queryFn: adminApi.roles })
  // A stable reference, so the editor keeps unsaved toggles across unrelated re-renders.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const roles = useMemo(() => query.data?.roles.map((r) => ({ ...r, isDefault: true })), [query.data, language])
  if (query.isError) return <ErrorState error={query.error} retry={() => query.refetch()} />
  if (!query.data || !roles) return <SkeletonGrid count={6} className="space-y-2" item="h-12" />
  return (
    <RoleMatrix roles={roles} permissions={query.data.permissions} withDescription={false}
      onSave={(draft) => adminApi.saveRoles(draft)}
      onCreate={(name) => adminApi.createRole(name)} />
  )
}

type Tab = 'users' | 'roles' | 'stats' | 'sessions' | 'logs'

export function Admin() {
  useLanguage()
  const [tab, setTab] = useState<Tab>('users')
  const systemRoles = adminApi.systemRoles()
  return (
    <>
      <PageHeader eyebrow={tr('System administration')} title={tr('Admin')} description={tr('Accounts, platform statistics, active sessions and the backend log.')} />
      {!ADMIN_AVAILABLE ? (
        <div className="card">
          <EmptyState icon={<ShieldCheck size={20} />} title={tr('Admin needs the live backend')}>{tr('It has no demo data. Start the API and set VITE_USE_MOCK=false to use it.')}</EmptyState>
        </div>
      ) : (
        <>
          <div className="mb-4">
            <Segmented label={tr('Admin section')} value={tab} onChange={setTab} options={[
              { value: 'users', label: <><Users size={14} />{' '}{tr('Users')}</> },
              { value: 'roles', label: <><KeyRound size={14} />{' '}{tr('Roles & permissions')}</> },
              { value: 'stats', label: <><BarChart3 size={14} />{' '}{tr('Statistics')}</> },
              { value: 'sessions', label: <><MonitorSmartphone size={14} />{' '}{tr('Sessions')}</> },
              { value: 'logs', label: <><ScrollText size={14} />{' '}{tr('Backend logs')}</> },
            ]} />
          </div>
          <AnimatePresence mode="wait">
            <motion.div key={tab} initial="hidden" animate="show" exit="exit" variants={MOTION.page}>
              {tab === 'users' ? <UserTable roles={systemRoles} />
                : tab === 'roles' ? <AdminRoles />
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
