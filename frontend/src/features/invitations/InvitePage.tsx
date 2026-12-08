/**
 * `/invite/:token`, the link in an invitation email. It works signed out (preview, then sign in or
 * register and come back here) and signed in (accept or decline as the invited account).
 */
import { useEffect } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { CheckCircle2, Mail, XCircle } from 'lucide-react'
import { invitationLink } from '../../api/planner'
import { ApiError } from '../../api/errors'
import { workspaceKeys } from '../../api/workspaces'
import { Button, ErrorState, FormError, Skeleton } from '../../components/ui/core'
import { useToast } from '../../components/ui/overlay'
import { AuthFrame } from '../auth/AuthFrame'
import { Head } from '../auth/components'
import { useSession } from '../auth/useSession'
import { fmtDate } from '../../lib/utils'
import { tr, useLanguage } from '../../i18n'

const PENDING_KEY = 'okligon.pendingInvite'

/** Remembers the link while the visitor signs in or registers, so the app can bring them back. */
export const pendingInvite = {
  get: () => { try { return sessionStorage.getItem(PENDING_KEY) } catch { return null } },
  set: (token: string) => { try { sessionStorage.setItem(PENDING_KEY, token) } catch { /* storage unavailable */ } },
  clear: () => { try { sessionStorage.removeItem(PENDING_KEY) } catch { /* storage unavailable */ } },
}

function Done({ accepted }: { accepted: boolean }) {
  useLanguage()
  const navigate = useNavigate()
  return (
    <div className="flex flex-col items-center gap-3 py-4 text-center" role="status">
      <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 14 }} className="empty-icon">
        {accepted ? <CheckCircle2 size={22} /> : <XCircle size={22} />}
      </motion.span>
      <Head title={accepted ? tr('You’re in') : tr('Invitation declined')} sub={accepted ? tr('You can find it in your workspaces now.') : tr('Nothing changed in your account.')} />
      <Button variant="primary" size="lg" className="w-full" onClick={() => navigate('/', { replace: true })}>{tr('Go to Okligon')}</Button>
    </div>
  )
}

export function InvitePage() {
  useLanguage()
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const session = useSession()
  const client = useQueryClient()
  const toast = useToast()
  const preview = useQuery({ queryKey: ['invitation-preview', token], queryFn: () => invitationLink.preview(token), retry: false })
  const respond = useMutation({
    mutationFn: (accept: boolean) => invitationLink.respond(token, accept),
    onSuccess: async (_, accept) => {
      pendingInvite.clear()
      if (accept) toast(tr('Invitation accepted'))
      await client.invalidateQueries({ queryKey: workspaceKeys.list })
      void client.invalidateQueries()
    },
  })

  // Signed in now, so the app no longer needs to bring the visitor back here.
  useEffect(() => { if (session) pendingInvite.clear() }, [session])
  const goAuth = (path: '/login' | '/register') => { pendingInvite.set(token); navigate(path) }

  const body = () => {
    if (respond.isSuccess) return <Done accepted={respond.variables} />
    if (preview.isPending) return <div className="space-y-3" role="status" aria-label={tr('Loading invitation')}><Skeleton className="h-8 w-3/4" /><Skeleton className="h-20" /></div>
    if (preview.isError) {
      const missing = preview.error instanceof ApiError && preview.error.status === 404
      return missing
        ? <><Head title={tr('This invitation doesn’t exist')} sub={tr('It may have been withdrawn. Ask the sender for a new one.')} /><Button variant="primary" size="lg" className="w-full" onClick={() => navigate('/', { replace: true })}>{tr('Go to Okligon')}</Button></>
        : <ErrorState error={preview.error} retry={() => void preview.refetch()} />
    }

    const inv = preview.data
    const where = inv.kind === 'workspace' ? tr('the “{{name}}” workspace', { name: inv.targetName }) : tr('the “{{name}}” project', { name: inv.targetName })
    const head = <Head title={tr('You’re invited')} sub={tr('{{sender}} invited {{email}} to {{where}}.', { sender: inv.invitedBy, email: inv.invitedEmail, where })} />

    if (inv.state !== 'pending') {
      const why = inv.state === 'accepted' ? tr('This invitation has already been accepted.')
        : inv.state === 'refused' ? tr('This invitation was declined.')
        : tr('This invitation has expired. Ask the sender for a new one.')
      return <>{head}<p className="row-card mb-4 p-3 text-sm" role="status">{why}</p><Button variant="primary" size="lg" className="w-full" onClick={() => navigate('/', { replace: true })}>{tr('Go to Okligon')}</Button></>
    }

    if (!session) return (<>
      {head}
      <p className="mb-4 text-sm text-muted">{tr('Sign in with {{email}} to answer. If you don’t have an account yet, register with this address.', { email: inv.invitedEmail })}</p>
      <div className="flex flex-col gap-2">
        <Button variant="primary" size="lg" onClick={() => goAuth('/login')}>{tr('Sign in to answer')}</Button>
        <Button variant="outline" size="lg" onClick={() => goAuth('/register')}>{tr('Create an account')}</Button>
      </div>
    </>)

    const wrongAccount = session.user.email.trim().toLowerCase() !== inv.invitedEmail.trim().toLowerCase()
    if (wrongAccount) return (<>
      {head}
      <p className="row-card mb-4 break-words p-3 text-sm" role="alert">{tr('You’re signed in as {{current}}, but this invitation is for {{email}}. Sign in with that account to answer.', { current: session.user.email, email: inv.invitedEmail })}</p>
      <Button variant="ghost" size="lg" className="w-full" onClick={() => { pendingInvite.clear(); navigate('/', { replace: true }) }}>{tr('Not now')}</Button>
    </>)

    return (<>
      {head}
      <p className="mb-4 text-xs text-muted">{tr('The invitation is valid until {{date}}.', { date: fmtDate(inv.expiresAt) })}</p>
      <FormError error={respond.error} />
      <div className="mt-2 flex flex-col gap-2">
        <Button variant="primary" size="lg" loading={respond.isPending && respond.variables} disabled={respond.isPending} onClick={() => respond.mutate(true)}>{tr('Accept invitation')}</Button>
        <Button variant="ghost" size="lg" loading={respond.isPending && !respond.variables} disabled={respond.isPending} onClick={() => respond.mutate(false)}>{tr('Decline')}</Button>
      </div>
    </>)
  }

  return (
    <AuthFrame>
      <span className="empty-icon mb-4" aria-hidden><Mail size={20} /></span>
      {body()}
    </AuthFrame>
  )
}
