import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Activity, Briefcase, CheckSquare, Database, FolderKanban, MessageSquare, UserCheck, Users } from 'lucide-react'
import { adminApi, PROJECT_STATUS_CODE, TASK_STATUS_CODE } from '../../api/services'
import { fmtBytes } from '../../lib/utils'
import { ErrorState, PROJECT_STATUS, SkeletonGrid, TASK_STATUS, type Tone } from '../../components/ui/core'

function StatCard({ icon, label, value, hint }: { icon: ReactNode; label: string; value: string; hint?: string }) {
  return (
    <div className="card p-4">
      <div className="flex items-center gap-2 text-sm text-muted"><span className="text-accent">{icon}</span>{label}</div>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </div>
  )
}

interface Row { label: string; count: number; tone: Tone }

function Breakdown({ title, rows }: { title: string; rows: Row[] }) {
  const total = rows.reduce((sum, r) => sum + r.count, 0)
  return (
    <section className="card p-4">
      <h3 className="card-title">{title}</h3>
      {!total ? <p className="mt-3 text-sm text-muted">Nothing here yet.</p> : (
        <ul className="mt-3 space-y-3">
          {rows.map((r) => (
            <li key={r.label}>
              <div className="mb-1 flex items-center justify-between text-sm"><span>{r.label}</span><span className="tabular-nums text-muted">{r.count} · {Math.round((r.count / total) * 100)}%</span></div>
              <div className={`tone-${r.tone} h-2 overflow-hidden rounded-full bg-sand`} role="presentation">
                <div className="h-full rounded-full" style={{ width: `${(r.count / total) * 100}%`, background: 'var(--fg-tone)' }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const fmtNum = (n: number) => n.toLocaleString()

export function AdminStats() {
  const query = useQuery({ queryKey: ['admin-stats'], queryFn: adminApi.stats })
  if (query.isError) return <ErrorState error={query.error} retry={() => query.refetch()} />
  if (!query.data) return <SkeletonGrid count={8} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" item="h-28" />
  const s = query.data

  const taskRows: Row[] = (Object.keys(TASK_STATUS_CODE) as (keyof typeof TASK_STATUS_CODE)[]).map((key) => ({
    label: TASK_STATUS[key].label, tone: TASK_STATUS[key].tone,
    count: s.tasksByStatus.find((t) => t.status === TASK_STATUS_CODE[key])?.count ?? 0,
  }))
  const projectRows: Row[] = (Object.keys(PROJECT_STATUS_CODE) as (keyof typeof PROJECT_STATUS_CODE)[]).map((key) => ({
    label: PROJECT_STATUS[key].label, tone: PROJECT_STATUS[key].tone,
    count: s.projectsByStatus.find((p) => p.status === PROJECT_STATUS_CODE[key])?.count ?? 0,
  }))

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={<Users size={16} />} label="Users" value={fmtNum(s.totalUsers)} hint={`${s.newUsersLast7Days} new this week · ${s.newUsersLast30Days} this month`} />
        <StatCard icon={<UserCheck size={16} />} label="Active users" value={fmtNum(s.activeUsers)} hint={`${s.suspendedUsers} suspended · ${s.systemAdmins} system admin${s.systemAdmins === 1 ? '' : 's'}`} />
        <StatCard icon={<Activity size={16} />} label="Active sessions" value={fmtNum(s.activeSessions)} />
        <StatCard icon={<Briefcase size={16} />} label="Workspaces" value={fmtNum(s.totalWorkspaces)} />
        <StatCard icon={<FolderKanban size={16} />} label="Projects" value={fmtNum(s.totalProjects)} />
        <StatCard icon={<CheckSquare size={16} />} label="Tasks" value={fmtNum(s.totalTasks)} />
        <StatCard icon={<MessageSquare size={16} />} label="Chat messages" value={fmtNum(s.totalChatMessages)} />
        <StatCard icon={<Database size={16} />} label="Storage" value={fmtBytes(s.totalStorageBytes)} hint={`${fmtNum(s.totalFiles)} file${s.totalFiles === 1 ? '' : 's'}`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Breakdown title="Tasks by status" rows={taskRows} />
        <Breakdown title="Projects by status" rows={projectRows} />
      </div>
    </div>
  )
}
