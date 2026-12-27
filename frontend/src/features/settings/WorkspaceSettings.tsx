import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { Crown, Lock, Mail, Send, UserMinus, Users } from 'lucide-react'
import { DirectMessageButton, UserLink } from '../../components/userProfileContext'
import { RoleMatrix } from '../../components/RoleMatrix'
import { workspaceKeys, workspaceService, type MemberRow, type RoleOption, type SentInvitation } from '../../api/workspaces'
import type { ID } from '../../api/types'
import { useAction, useMe, useWorkspace } from '../../lib/data'
import { fmtDate, timeAgo } from '../../lib/utils'
import { MOTION } from '../../lib/motion'
import { Avatar, Badge, Button, EmptyState, ErrorState, FormError, Input, PageHeader, SectionTitle, Segmented, Select, SkeletonGrid } from '../../components/ui/core'
import { useConfirm } from '../../components/ui/overlay'
import { Dropdown } from '../../components/ui/Dropdown'
import * as check from '../auth/validation'
import { useFieldValidation } from '../../components/ui/useFieldValidation'
import { GeneralSettings } from './GeneralSettings'
import { useWorkspaceAdmin } from './useWorkspaceAdmin'
import { tr, useLanguage } from '../../i18n'

type Admin = ReturnType<typeof useWorkspaceAdmin>
type Tab = 'members' | 'invitations' | 'roles' | 'general'

const roleName = (roles: RoleOption[] | undefined, id: ID | null) => roles?.find((r) => r.id === id)?.name

/** The assignable roles, plus the member's current one so the list never misstates it. */
const offered = (roles: RoleOption[], current?: ID) => roles.filter((r) => r.assignable || r.id === current)

function Members({ admin, myId, onInvite }: { admin: Admin; myId: ID | undefined; onInvite: () => void }) {
  useLanguage()
  const { workspace } = useWorkspace()
  const confirm = useConfirm()
  const { members, roles, access } = admin
  const canManage = access.data?.manageMembers === true
  const setRole = useAction((v: { userId: ID; roleId: ID }) => workspaceService.setRole(workspace.id, v.userId, v.roleId), { success: tr('Role updated') })
  const remove = useAction((userId: ID) => workspaceService.removeMember(workspace.id, userId), { success: tr('Member removed') })

  if (members.isPending) return <SkeletonGrid count={5} className="space-y-2" item="h-14" />
  if (members.isError) return <ErrorState error={members.error} retry={() => members.refetch()} />

  // Owner first, then the signed-in user, then everyone else by name.
  const rank = (m: MemberRow) => (m.userId === workspace.ownerId ? 0 : m.userId === myId ? 1 : 2)
  const sorted = [...members.data].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'hu'))

  const roleControl = (m: MemberRow) => {
    // The server refuses to demote or remove the owner (409); the screen shows the owner without controls.
    if (m.userId === workspace.ownerId) return <Badge tone="accent"><Crown size={11} />{' '}{tr('Owner')}</Badge>
    if (access.isPending || (roles.isFetching && !roles.data)) return <span className="text-xs text-muted">{tr('Loading role…')}</span>
    if (!roles.data) return <Badge>{tr('Role hidden')}</Badge>
    if (!canManage) return <Badge>{roleName(roles.data, m.roleId) ?? tr('Role hidden')}</Badge>
    return (
      <Dropdown aria-label={tr('Role of {{name}}', { name: m.name })} value={m.roleId} disabled={m.userId === myId || setRole.isPending}
        options={offered(roles.data, m.roleId).map((r) => ({ value: r.id, label: r.name, disabled: !r.assignable }))}
        onChange={(roleId) => setRole.mutate({ userId: m.userId, roleId })} />
    )
  }

  return (
    <section className="card p-5">
      <SectionTitle title={tr('Members')} action={access.data?.manageInvitations ? <Button size="sm" variant="outline" icon={<Mail size={14} />} onClick={onInvite}>{tr('Invite people')}</Button> : undefined} />
      {roles.isError && <div className="mb-3"><FormError error={roles.error} /></div>}
      <ul className="divide-y divide-line">
        <AnimatePresence initial={false}>
          {sorted.map((m) => (
            <motion.li key={m.userId} layout exit={{ opacity: 0, x: 40 }} className="flex flex-wrap items-center gap-3 py-3">
              <UserLink userId={m.userId} label={tr('Open profile of {{name}}', { name: m.name })} className="!rounded-full"><Avatar user={m} size={36} /></UserLink>
              <div className="min-w-0 flex-1 basis-40">
                <p className="truncate text-sm font-medium" title={m.name}><UserLink userId={m.userId} className="max-w-full truncate !rounded-sm">{m.name}</UserLink>{m.userId === myId && <span className="text-muted">{' '}{tr('(you)')}</span>}</p>
                <p className="truncate text-xs text-muted" title={m.email ?? undefined}>{m.email && `${m.email} · `}{tr('joined {{value}}', { value: fmtDate(m.joinedAt, { month: 'short', year: 'numeric' }) })}</p>
              </div>
              {/* Fixed widths keep the role column on one edge, whichever actions a row has. On phones this is a row of its own: role at the start, actions at the end. */}
              <div className="flex w-full items-center justify-between gap-3 sm:ms-auto sm:w-auto sm:shrink-0 sm:gap-2">
                <div className="flex h-[2.45rem] w-40 min-w-0 items-center justify-start [&>.badge]:h-full [&>.badge]:w-full [&>.badge]:justify-center">{roleControl(m)}</div>
                <div className="ms-auto flex shrink-0 items-center gap-2">
                  <div className="grid size-8 place-items-center"><DirectMessageButton userId={m.userId} name={m.name} /></div>
                  <div className="grid size-8 place-items-center">
                    {canManage && m.userId !== workspace.ownerId && m.userId !== myId && (
                      <Button size="sm" variant="ghost" icon={<UserMinus size={15} />} aria-label={tr('Remove {{name}}', { name: m.name })}
                        disabled={remove.isPending}
                        onClick={async () => {
                          if (await confirm({ title: tr('Remove {{name}}?', { name: m.name }), message: tr('They lose access to this workspace.'), confirmLabel: tr('Remove member'), danger: true })) remove.mutate(m.userId)
                        }} />
                    )}
                  </div>
                </div>
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {members.data.length === 1 && access.data?.manageInvitations && <EmptyState icon={<Users size={18} />} title={tr('It’s just you so far')} action={<Button onClick={onInvite}>{tr('Invite your team')}</Button>} />}
    </section>
  )
}

function Invitations({ admin, myId }: { admin: Admin; myId: ID | undefined }) {
  useLanguage()
  const { workspace } = useWorkspace()
  const confirm = useConfirm()
  const { invitations, members, roles, access } = admin
  const [email, setEmail] = useState('')
  const [picked, setPicked] = useState('')
  const choices = roles.data?.filter((r) => r.assignable) ?? []
  // A role is required: accepting an invitation without one adds no membership.
  const roleId = choices.find((r) => r.id === picked)?.id ?? (choices.find((r) => r.name === 'Member') ?? choices[0])?.id

  const validation = useFieldValidation({ email: check.filled(email) ?? check.email(email.trim()) })
  const invite = useAction(async () => {
    const address = email.trim()
    check.assertValid(check.email(address))
    if (invitations.data?.some((i) => i.email.toLowerCase() === address.toLowerCase())) throw new Error(tr('That address already has a pending invitation.'))
    if (!roleId) throw new Error(tr('Choose a role for the invitation.'))
    await workspaceService.invite(workspace.id, address, roleId)
  }, { success: tr('Invitation created'), silentError: true, onSuccess: () => { setEmail(''); validation.reset() } })
  const cancel = useAction((id: ID) => workspaceService.cancelInvitation(workspace.id, id), { success: tr('Invitation cancelled') })

  if (access.isPending) return <SkeletonGrid count={3} className="space-y-2" item="h-14" />
  if (!access.data?.manageInvitations) return <section className="card p-5"><EmptyState icon={<Lock size={18} />} title={tr('You can’t manage invitations')}>{tr('Your role doesn’t allow seeing or sending them.')}</EmptyState></section>

  const inviter = (i: SentInvitation) =>
    i.invitedByName ?? (i.invitedById === myId ? tr('you') : members.data?.find((m) => m.userId === i.invitedById)?.name ?? tr('a former member'))

  return (<>
    <form className="card p-5" onSubmit={(e) => { e.preventDefault(); if (validation.valid && !invite.isPending) invite.mutate() }} noValidate>
      <SectionTitle title={tr('Send an invitation')} />
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-52 flex-1"><Input label={tr('Email address')} type="email" placeholder="teammate@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required {...validation.field('email')} /></div>
        <Select aria-label={tr('Invite role')} className="!w-auto mt-[1.55rem]" value={roleId ?? ''} onChange={(e) => setPicked(e.target.value)} disabled={!choices.length}>
          {!choices.length && <option value="">{tr('No roles available')}</option>}
          {offered(choices).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </Select>
        <Button type="submit" variant="primary" className="mt-[1.6rem]" icon={<Send size={14} />} loading={invite.isPending} disabled={!roleId || !validation.valid}>{tr('Send invite')}</Button>
      </div>
      <div className="mt-3 space-y-2"><FormError error={invite.error} /><FormError error={roles.error} /></div>
    </form>
    <section className="card p-5">
      <SectionTitle title={tr('Pending invitations')} />
      {invitations.isPending ? <SkeletonGrid count={2} className="space-y-2" item="h-14" />
        : invitations.isError ? <ErrorState error={invitations.error} retry={() => invitations.refetch()} />
        : !invitations.data.length && <EmptyState icon={<Mail size={18} />} title={tr('No pending invitations')} />}
      <ul className="divide-y divide-line">
        <AnimatePresence initial={false}>
          {invitations.data?.map((i) => (
            <motion.li key={i.id} layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 40 }} className="flex flex-wrap items-center gap-3 py-3">
              <span className="empty-icon !size-9"><Mail size={15} /></span>
              <div className="min-w-0 flex-1 basis-40"><p className="truncate text-sm font-medium" title={i.email}>{i.email}</p><p className="break-words text-xs text-muted">{tr('Invited by {{value}} · {{value2}}', { value: inviter(i), value2: timeAgo(i.sentAt) })}</p></div>
              {roleName(roles.data, i.roleId) && <Badge>{roleName(roles.data, i.roleId)}</Badge>}
              <Button size="sm" variant="ghost" disabled={cancel.isPending} onClick={async () => {
                if (await confirm({ title: tr('Cancel this invitation?'), message: tr('{{email}} will no longer be able to accept it.', { email: i.email }), confirmLabel: tr('Cancel invitation'), danger: true })) cancel.mutate(i.id)
              }}>{tr('Cancel invite')}</Button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </section>
  </>)
}

const defaultRoleHint = () => tr('Default roles can only be edited by global administrators')

/** Default roles are locked; custom roles of this workspace are fully editable. */
function Roles({ admin }: { admin: Admin }) {
  const language = useLanguage()
  const { workspace } = useWorkspace()
  const canManage = admin.access.data?.manageRoles === true
  const matrix = useQuery({
    queryKey: workspaceKeys.rolePermissions(workspace.id), queryFn: () => workspaceService.rolePermissions(workspace.id),
    enabled: canManage,
  })
  // A stable reference, so the matrix keeps unsaved toggles across unrelated re-renders.
  // `language` is a dependency because the locked hint is translated inside.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const roles = useMemo(() => matrix.data?.roles.map((r) => ({ ...r, locked: r.isDefault, lockedHint: r.isDefault ? defaultRoleHint() : undefined, deletable: !r.isDefault })), [matrix.data, language])

  if (admin.access.isPending) return <SkeletonGrid count={3} className="space-y-2" item="h-14" />
  if (!canManage) return <section className="card p-5"><EmptyState icon={<Lock size={18} />} title={tr('You can’t manage roles')}>{tr('Your role doesn’t allow editing roles and permissions.')}</EmptyState></section>
  if (matrix.isError) return <ErrorState error={matrix.error} retry={() => matrix.refetch()} />
  if (!matrix.data || !roles) return <SkeletonGrid count={6} className="space-y-2" item="h-12" />

  return (
    <RoleMatrix roles={roles} permissions={matrix.data.permissions}
      onSave={(draft) => workspaceService.saveRolePermissions(workspace.id, draft)}
      onCreate={(name) => workspaceService.createRole(workspace.id, name)}
      onDelete={(role) => workspaceService.deleteRole(workspace.id, role.id)} />
  )
}

export function WorkspaceSettings() {
  useLanguage()
  const { workspace } = useWorkspace()
  const myId = useMe()?.id
  const admin = useWorkspaceAdmin(workspace.id)
  const { access, members, invitations } = admin
  const [tab, setTab] = useState<Tab>('members')
  const readOnly = access.data && !access.data.rename && !access.data.remove && !access.data.manageMembers && !access.data.manageInvitations && !access.data.manageRoles
  // The tab appears only for people who may manage roles; a stale selection falls back to Members.
  const canManageRoles = access.data?.manageRoles === true
  const active: Tab = tab === 'roles' && !canManageRoles ? 'members' : tab

  return (
    <div>
      <PageHeader eyebrow={workspace.name} title={tr('Workspace settings')} description={tr('People, roles, permissions and invitations.')} />
      {readOnly && <p className="row-card mb-4 p-3 text-sm">{tr('You have view-only access to these settings.')}</p>}
      {access.isError && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <FormError error={access.error} /><Button size="sm" variant="outline" onClick={() => access.refetch()}>{tr('Check permissions again')}</Button>
        </div>
      )}
      <div className="mb-5">
        <Segmented label={tr('Settings section')} value={active} onChange={setTab} options={[
          { value: 'members', label: tr('Members'), count: members.data?.length }, { value: 'invitations', label: tr('Invitations'), count: invitations.data?.length },
          ...(canManageRoles ? [{ value: 'roles' as const, label: tr('Roles & permissions') }] : []),
          { value: 'general', label: tr('General') },
        ]} />
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={active} initial="hidden" animate="show" exit="exit" variants={MOTION.page} className="space-y-4">
          {active === 'members' && <Members admin={admin} myId={myId} onInvite={() => setTab('invitations')} />}
          {active === 'invitations' && <Invitations admin={admin} myId={myId} />}
          {active === 'roles' && <Roles admin={admin} />}
          {active === 'general' && <GeneralSettings access={access.data} members={members.data ?? []} myId={myId} />}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}
