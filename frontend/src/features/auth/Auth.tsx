import { Trans } from 'react-i18next'
import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { ArrowLeft, CheckCircle2, KeyRound, Mail, Smartphone } from 'lucide-react'
import { authApi } from '../../api/auth'
import { TWO_FACTOR, type LoginResultDto } from '../../api/authTypes'
import { USE_MOCK, sessionStore } from '../../api/client'
import { Button, FormError, Input, RequiredMark } from '../../components/ui/core'
import { useFieldValidation } from '../../components/ui/useFieldValidation'
import { MOTION } from '../../lib/motion'
import { AuthFrame } from './AuthFrame'
import { CodeInput, Head, Hint, Notice, PasswordMeter, ResendEmail } from './components'
import * as check from './validation'
import { Modal } from '../../components/ui/overlay'
import { TERMS_VERSION } from '../legal/terms'
import { TermsContent, termsTitle, useTermsLang } from '../legal/TermsContent'
import { tr, useLanguage } from '../../i18n'

const submit = (fn: () => void) => (e: FormEvent) => { e.preventDefault(); fn() }

/** Router state handed from one auth screen to the next. */
interface LoginState { registeredEmail?: string }
interface TwoFactorState { twoFactorToken: string; twoFactorType: number }

function readTwoFactorState(state: unknown): TwoFactorState | null {
  if (typeof state !== 'object' || state === null) return null
  const { twoFactorToken, twoFactorType } = state as Partial<TwoFactorState>
  return typeof twoFactorToken === 'string' && typeof twoFactorType === 'number' ? { twoFactorToken, twoFactorType } : null
}

const BackToSignIn = () => (
  <Link to="/login" className="link mt-5 flex items-center justify-center gap-1.5 text-sm"><ArrowLeft size={14} />{' '}{tr('Back to sign in')}</Link>
)

export function Login() {
  useLanguage()
  const navigate = useNavigate()
  const registered = (useLocation().state as LoginState | null)?.registeredEmail
  const [email, setEmail] = useState(registered ?? (USE_MOCK ? 'demo@example.com' : ''))
  const [password, setPassword] = useState(USE_MOCK && !registered ? 'demo-password' : '')
  const [expired] = useState(() => sessionStore.endReason() === 'expired')

  const next = (result: LoginResultDto) => {
    // Storing the session switches the app to its signed-in routes.
    if (result.auth) { sessionStore.set(result.auth); return }
    navigate('/two-factor', { state: { twoFactorToken: result.twoFactorToken, twoFactorType: result.twoFactorType } })
  }
  const validation = useFieldValidation({
    email: check.filled(email) ?? check.email(email.trim()),
    password: check.filled(password),
  })
  const login = useMutation({
    mutationFn: async () => {
      const address = email.trim()
      check.assertValid(check.email(address), check.required(password, tr('Enter your password.')))
      const result = await authApi.login({ email: address, password })
      if (!result.auth && !(result.requiresTwoFactor && result.twoFactorToken)) {
        throw new Error(tr('The server sent an unexpected sign-in response.'))
      }
      return result
    },
    onSuccess: next,
  })

  return (
    <AuthFrame>
      <Head title={tr('Welcome back')} sub={tr('Sign in to pick up where your team left off.')} />
      {registered && <Notice>{tr('Your account is ready. Sign in to continue.')}</Notice>}
      {expired && !registered && <p role="status" className="row-card mb-4 p-3 text-sm">{tr('Your session expired. Please sign in again.')}</p>}
      <form className="flex flex-col gap-4" onSubmit={submit(() => login.mutate())} noValidate>
        <Input label={tr('Email')} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required {...validation.field('email')} />
        <Input label={tr('Password')} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required {...validation.field('password')} />
        <Link to="/reset" className="link -mt-2 self-end text-sm">{tr('Forgot password?')}</Link>
        <FormError error={login.error} />
        <Button type="submit" variant="primary" size="lg" loading={login.isPending} disabled={!validation.valid}>{tr('Sign in')}</Button>
      </form>
      <p className="mt-5 text-center text-sm text-muted">{tr('New here?')}{' '}<Link to="/register" className="link">{tr('Create an account')}</Link></p>
      <Hint>{tr('Demo mode: the fields are pre-filled. Any email and 5+ character password works.')}</Hint>
    </AuthFrame>
  )
}

export function Register() {
  useLanguage()
  const navigate = useNavigate()
  const [form, setForm] = useState({ username: '', email: '', password: '', confirm: '' })
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })
  const [accepted, setAccepted] = useState(false)
  const [showTerms, setShowTerms] = useState(false)
  const termsLang = useTermsLang()
  const validation = useFieldValidation({
    username: check.filled(form.username) ?? check.username(form.username.trim()),
    email: check.filled(form.email) ?? check.registerEmail(form.email.trim()),
    password: check.filled(form.password) ?? check.registerPassword(form.password),
    confirm: check.filled(form.confirm) ?? check.matches(form.password, form.confirm),
  })
  const register = useMutation({
    mutationFn: async () => {
      const dto = { username: form.username.trim(), email: form.email.trim(), password: form.password, acceptTerms: accepted, termsVersion: TERMS_VERSION }
      check.assertValid(
        check.username(dto.username), check.registerEmail(dto.email),
        check.registerPassword(dto.password), check.matches(dto.password, form.confirm),
      )
      return authApi.register(dto)
    },
    // Registration returns the new user without tokens, so the next step is signing in.
    onSuccess: (user) => navigate('/login', { replace: true, state: { registeredEmail: user.email } satisfies LoginState }),
  })
  return (
    <AuthFrame>
      <Head title={tr('Create your account')} />
      <form className="auth-compact flex flex-col gap-3" onSubmit={submit(() => register.mutate())} noValidate>
        <Input label={tr('Username')} hint={tr('5–30 characters: letters, numbers, dots, hyphens, or underscores.')} autoComplete="username" maxLength={30} value={form.username} onChange={set('username')} required {...validation.field('username')} error={check.usernameChars(form.username) ?? validation.field('username').error} />
        <Input label={tr('Email')} type="email" autoComplete="email" maxLength={100} value={form.email} onChange={set('email')} required {...validation.field('email')} />
        <Input label={tr('Password')} hint={tr('5–30 characters.')} type="password" autoComplete="new-password" maxLength={30} value={form.password} onChange={set('password')} required {...validation.field('password')} />
        <PasswordMeter value={form.password} />
        <Input label={tr('Confirm password')} type="password" autoComplete="new-password" maxLength={30} value={form.confirm} onChange={set('confirm')} required {...validation.field('confirm')} />
        <div className="flex items-start gap-2.5 text-[0.8125rem] leading-snug">
          <input id="accept-terms" type="checkbox" className="check mt-0.5" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} required />
          <span>
            <label htmlFor="accept-terms" className="inline">{tr('I have read and accept the Terms of Service.')}<RequiredMark /></label>{' '}
            <button type="button" className="link inline" onClick={() => setShowTerms(true)}>{tr('Read the Terms of Service')}</button>
          </span>
        </div>
        <FormError error={register.error} />
        <Button type="submit" variant="primary" size="lg" loading={register.isPending} disabled={!validation.valid || !accepted}>{tr('Create account')}</Button>
      </form>
      {/* Outside the form: events from a portal still bubble through React, and closing the dialog must not register. */}
      <Modal wide open={showTerms} onClose={() => setShowTerms(false)} title={termsTitle(termsLang)}
        footer={<Button variant="primary" onClick={() => { setAccepted(true); setShowTerms(false) }}>{tr('Accept')}</Button>}>
        <TermsContent lang={termsLang} />
      </Modal>
      <p className="mt-3 text-center text-sm text-muted">{tr('Already have an account?')}{' '}<Link to="/login" className="link">{tr('Sign in')}</Link></p>
    </AuthFrame>
  )
}

export function ForgotPassword() {
  useLanguage()
  const [email, setEmail] = useState('')
  const validation = useFieldValidation({ email: check.filled(email) ?? check.email(email.trim()) })
  const request = useMutation({
    mutationFn: async (address: string) => {
      check.assertValid(check.email(address))
      await authApi.requestPasswordReset(address)
      return address
    },
  })
  return (
    <AuthFrame>
      {request.isSuccess ? (<>
        <Head title={tr('Check your inbox')} sub={<Trans i18nKey="If an account exists for <1>{{email}}</1>, we’ve sent it a reset link. The link works for 10 minutes." values={{ email: request.data }} components={{ 1: <strong className="text-ink" /> }} />} />
        <Button variant="ghost" className="w-full" onClick={() => request.reset()}>{tr('Use a different email')}</Button>
        <Hint>{tr('Demo mode sends no email.')}{' '}<Link className="link" to={`/reset-password?token=demo&email=${encodeURIComponent(request.data)}`}>{tr('Open the reset link')}</Link></Hint>
      </>) : (<>
        <Head title={tr('Reset your password')} sub={tr('We’ll email you a link to choose a new one.')} />
        <form className="flex flex-col gap-4" onSubmit={submit(() => request.mutate(email.trim()))} noValidate>
          <Input label={tr('Email')} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required {...validation.field('email')} />
          <FormError error={request.error} />
          <Button type="submit" variant="primary" size="lg" loading={request.isPending} disabled={!validation.valid}>{tr('Send reset link')}</Button>
        </form>
      </>)}
      <BackToSignIn />
    </AuthFrame>
  )
}

/** Opened from the emailed link, which carries `token` and `email` in its query string. */
export function ResetPassword() {
  useLanguage()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const email = params.get('email') ?? ''
  const token = params.get('token') ?? ''
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const validation = useFieldValidation({
    password: check.filled(password) ?? check.newPassword(password),
    confirm: check.filled(confirm) ?? check.matches(password, confirm),
  })
  const reset = useMutation({
    mutationFn: async () => {
      check.assertValid(check.newPassword(password), check.matches(password, confirm))
      await authApi.resetPassword(email, token, password)
    },
    onSuccess: () => {
      // If this browser is signed in to the same account, make it use the new password.
      if (sessionStore.get()?.user.email.toLowerCase() === email.toLowerCase()) {
        authApi.logout().catch(() => { /* the local session is already cleared */ })
      }
    },
  })

  if (!email || !token) return (
    <AuthFrame>
      <Head title={tr('This link is incomplete')} sub={tr('Open the link from your email again, or ask for a new one.')} />
      <Button variant="primary" size="lg" className="w-full" onClick={() => navigate('/reset')}>{tr('Request a new link')}</Button>
      <BackToSignIn />
    </AuthFrame>
  )

  return (
    <AuthFrame>
      {reset.isSuccess ? (
        <div className="flex flex-col items-center gap-3 py-4 text-center" role="status">
          <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 14 }} className="empty-icon"><CheckCircle2 size={22} /></motion.span>
          <Head title={tr('Password updated')} sub={tr('You can sign in with your new password now.')} />
        </div>
      ) : (<>
        <Head title={tr('Choose a new password')} sub={<Trans i18nKey="For <1>{{email}}</1>" values={{ email }} components={{ 1: <strong className="text-ink" /> }} />} />
        <form className="flex flex-col gap-4" onSubmit={submit(() => reset.mutate())} noValidate>
          <Input label={tr('New password')} hint={tr('8–100 characters.')} type="password" autoComplete="new-password" maxLength={100} value={password} onChange={(e) => setPassword(e.target.value)} required {...validation.field('password')} />
          <PasswordMeter value={password} />
          <Input label={tr('Confirm new password')} type="password" autoComplete="new-password" maxLength={100} value={confirm} onChange={(e) => setConfirm(e.target.value)} required {...validation.field('confirm')} />
          <FormError error={reset.error} />
          <Button type="submit" variant="primary" size="lg" loading={reset.isPending} disabled={!validation.valid}>{tr('Set new password')}</Button>
          <Button variant="ghost" onClick={() => navigate('/reset')}>{tr('Request a new link')}</Button>
        </form>
      </>)}
      <BackToSignIn />
    </AuthFrame>
  )
}

export function TwoFactor() {
  useLanguage()
  const state = readTwoFactorState(useLocation().state)
  return state ? <TwoFactorForm {...state} /> : <Navigate to="/login" replace />
}

/** The account's own method decides which code is asked for; it can't be switched here. */
function TwoFactorForm({ twoFactorToken, twoFactorType }: TwoFactorState) {
  useLanguage()
  const byEmail = twoFactorType === TWO_FACTOR.email
  const [recovery, setRecovery] = useState(false)
  const [code, setCode] = useState('')
  const verify = useMutation({
    mutationFn: async (value: string) => {
      const normalized = recovery ? check.normalizeRecoveryCode(value) : /^\d{6}$/.test(value) ? value : null
      if (!normalized) throw new Error(recovery ? tr('Recovery codes look like ABCD-2345.') : tr('Enter the 6-digit code.'))
      return authApi.verifyTwoFactor({ twoFactorToken, code: normalized })
    },
    onSuccess: (auth) => sessionStore.set(auth),
  })
  const validation = useFieldValidation({
    recovery: check.filled(code) ?? (check.normalizeRecoveryCode(code) ? null : tr('Recovery codes look like ABCD-2345.')),
  }, recovery)
  const ready = recovery ? validation.valid : /^\d{6}$/.test(code)
  const send = (value: string) => { if (!verify.isPending) verify.mutate(value) }
  const toggle = () => { setRecovery(!recovery); setCode(''); verify.reset() }
  const Icon = recovery ? KeyRound : byEmail ? Mail : Smartphone
  return (
    <AuthFrame>
      <motion.span key={String(recovery)} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={MOTION.spring} className="empty-icon mb-4"><Icon size={20} /></motion.span>
      <Head
        title={tr('Two-factor check')}
        sub={recovery ? tr('Enter one of the recovery codes you saved.') : byEmail ? tr('Enter the code we sent to your email.') : tr('Enter the code from your authenticator app.')}
      />
      <form className="flex flex-col gap-4" onSubmit={submit(() => send(code))} noValidate>
        {recovery
          ? <Input label={tr('Recovery code')} placeholder="ABCD-2345" autoCapitalize="characters" value={code} onChange={(e) => setCode(e.target.value)} autoFocus required {...validation.field('recovery')} />
          : <CodeInput value={code} onChange={setCode} onComplete={send} />}
        {byEmail && !recovery && <ResendEmail send={() => authApi.resendTwoFactorEmail(twoFactorToken)} />}
        <FormError error={verify.error} />
        <Button type="submit" variant="primary" size="lg" loading={verify.isPending} disabled={!ready}>{tr('Verify and continue')}</Button>
        <p className="text-center text-xs text-muted">{tr('This step expires after 5 minutes. After that, go back and sign in again.')}</p>
      </form>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <Link to="/login" className="link flex items-center gap-1.5 text-sm"><ArrowLeft size={14} />{' '}{tr('Back')}</Link>
        <button type="button" className="link text-sm" onClick={toggle}>
          {recovery ? tr('Use a 6-digit code instead') : tr('Use a recovery code')}
        </button>
      </div>
      <Hint>{recovery ? tr('Demo mode: try ABCD-2345.') : tr('Demo mode: any 6 digits except 000000.')}</Hint>
    </AuthFrame>
  )
}
