import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { LogOut, MonitorSmartphone, Trash2 } from 'lucide-react'
import { TWO_FACTOR, type UserResponseDto } from '../../api/authTypes'
import { authApi } from '../../api/auth'
import { sessionsQueryKey, userApi } from '../../api/users'
import { describeDevice, timeAgo, utc } from '../../lib/utils'
import { Badge, Button, EmptyState, ErrorState, FormError, Input, SectionTitle, Skeleton } from '../../components/ui/core'
import { Modal, useConfirm, useToast } from '../../components/ui/overlay'
import * as check from '../auth/validation'
import { tr, useLanguage } from '../../i18n'

/** The devices signed in to this account, with sign-out per device and for all the others. */
export function ActiveDevices() {
  useLanguage()
  const client = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const query = useQuery({ queryKey: sessionsQueryKey, queryFn: userApi.sessions })
  const refresh = () => client.invalidateQueries({ queryKey: sessionsQueryKey })
  const revoke = useMutation({
    mutationFn: userApi.revokeSession,
    onSuccess: () => { void refresh(); toast(tr('Device signed out')) },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const revokeOthers = useMutation({
    mutationFn: userApi.revokeOtherSessions,
    onSuccess: ({ revoked }) => { void refresh(); toast(tr('{{count}} other devices signed out', { count: revoked })) },
    onError: (e: Error) => toast(e.message, 'error'),
  })

  const sessions = query.data ?? []
  const others = sessions.filter((s) => !s.isCurrent).length
  const askRevoke = async (id: string, label: string) => {
    if (await confirm({ title: tr('Sign out this device?'), message: tr('{{device}} will have to sign in again.', { device: label }), confirmLabel: tr('Sign out'), danger: true }))
      revoke.mutate(id)
  }
  const askRevokeOthers = async () => {
    if (await confirm({ title: tr('Sign out all other devices?'), message: tr('Every device except this one will have to sign in again.'), confirmLabel: tr('Sign out others'), danger: true }))
      revokeOthers.mutate()
  }

  return (
    <section className="card p-5">
      <SectionTitle
        title={tr('Active devices')}
        action={others > 0 ? <Button size="sm" variant="outline" icon={<LogOut size={14} />} loading={revokeOthers.isPending} onClick={() => void askRevokeOthers()}>{tr('Sign out others')}</Button> : undefined}
      />
      <p className="mb-3 text-sm text-muted">{tr('Devices that are signed in to your account. Sign out any you don’t recognise, then change your password.')}</p>
      {query.isError ? <ErrorState error={query.error} retry={() => void query.refetch()} />
        : query.isPending ? <div role="status" aria-label={tr('Loading devices')} className="space-y-2"><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
          : sessions.length === 0 ? <EmptyState icon={<MonitorSmartphone size={20} />} title={tr('No active devices')} />
            : (
              <ul className="divide-y divide-line">
                {sessions.map((s) => {
                  const label = describeDevice(s.deviceInfo)
                  const lastActive = s.lastActiveAt ?? s.createdAt
                  return (
                    <li key={s.sessionId} className="flex items-center gap-3 py-3">
                      <MonitorSmartphone size={18} className="shrink-0 text-muted" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <p className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-medium">
                          <span className="truncate" title={s.deviceInfo ?? undefined}>{label}</span>
                          {s.isCurrent && <Badge tone="sage" dot>{tr('This device')}</Badge>}
                        </p>
                        <p className="truncate text-xs text-muted">
                          {[s.ipAddress, lastActive && tr('Active {{when}}', { when: timeAgo(utc(lastActive)) })].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      {!s.isCurrent && (
                        <Button size="sm" variant="ghost" aria-label={tr('Sign out {{device}}', { device: label })} loading={revoke.isPending && revoke.variables === s.sessionId}
                          onClick={() => void askRevoke(s.sessionId, label)}>{tr('Sign out')}</Button>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
    </section>
  )
}

/** Deletes the account after the password (and the second factor when 2FA is on). Owners must hand over their workspaces first. */
export function DeleteAccount({ profile }: { profile: UserResponseDto }) {
  useLanguage()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [typed, setTyped] = useState('')
  const confirmWord = tr('DELETE')
  const emailCode = profile.is2faEnabled && profile.twoFactorType === TWO_FACTOR.email

  const close = () => { setOpen(false); setPassword(''); setCode(''); setTyped(''); remove.reset() }
  const sendCode = useMutation({
    mutationFn: userApi.sendSecondFactorCode,
    onSuccess: () => toast(tr('We emailed you a confirmation code')),
    onError: (e: Error) => toast(e.message, 'error'),
  })
  const remove = useMutation({
    mutationFn: async () => {
      check.assertValid(
        check.required(password, tr('Enter your password.')),
        profile.is2faEnabled ? check.required(code.trim(), tr('Enter the code from your authenticator, email or a recovery code.')) : null,
      )
      return userApi.deleteMe({ password, code: profile.is2faEnabled ? code.trim() : undefined })
    },
    onSuccess: () => {
      toast(tr('Your account was deleted'))
      void authApi.logout()
    },
  })

  return (
    <section className="card danger-zone p-5">
      <SectionTitle title={tr('Delete account')} />
      <p className="mb-3 text-sm text-muted">
        {tr('Your account is removed and you are signed out everywhere. If you own a workspace, transfer it or delete it first.')}
      </p>
      <Button variant="outline" icon={<Trash2 size={15} />} onClick={() => setOpen(true)}>{tr('Delete account')}</Button>
      <Modal
        open={open} onClose={close} onSubmit={() => typed === confirmWord && remove.mutate()}
        title={tr('Delete your account?')} description={tr('This can’t be undone from the app.')}
        footer={<>
          <Button variant="ghost" onClick={close}>{tr('Cancel')}</Button>
          <Button type="submit" variant="danger" disabled={typed !== confirmWord} loading={remove.isPending}>{tr('Delete account')}</Button>
        </>}
      >
        <div className="flex flex-col gap-4">
          <Input label={tr('Password')} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          {profile.is2faEnabled && (
            <div>
              <Input label={tr('Confirmation code')} inputMode="text" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)}
                hint={emailCode ? tr('Use the code we email you, or a recovery code.') : tr('Use your authenticator app, or a recovery code.')} />
              {emailCode && <button type="button" className="link mt-1.5 text-xs" disabled={sendCode.isPending} onClick={() => sendCode.mutate()}>{tr('Email me a code')}</button>}
            </div>
          )}
          <Input label={tr('Type {{word}} to confirm', { word: confirmWord })} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          <FormError error={remove.error} />
        </div>
      </Modal>
    </section>
  )
}
