import { useState, type DragEvent, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'framer-motion'
import { ImagePlus, Moon, ShieldCheck, Sun, UserRound } from 'lucide-react'
import { GLOBAL_ROLE, type UserResponseDto } from '../../api/authTypes'
import { AVATAR_MAX_BYTES, AVATAR_TYPES, isUploadedAvatar, profileQueryKey, userApi } from '../../api/users'
import { useMe, useProfile } from '../../lib/data'
import { cn, fmtDate } from '../../lib/utils'
import { MOTION } from '../../lib/motion'
import { Avatar, Badge, Button, ErrorState, FormError, Input, PageHeader, ProfileBio, SectionTitle, Segmented, Skeleton, Textarea } from '../../components/ui/core'
import { useConfirm, useToast } from '../../components/ui/overlay'
import { PasswordMeter } from '../auth/components'
import * as check from '../auth/validation'
import { useFieldValidation } from '../../components/ui/useFieldValidation'
import { LanguageSelect } from '../../components/LanguagePicker'
import { useTheme } from '../../lib/theme'
import { TwoFactorSettings } from './TwoFactorSettings'
import { ActiveDevices, DeleteAccount } from './AccountSecurity'
import { tr, useLanguage } from '../../i18n'

/** Shows the profile picture, falling back to initials when there is none or it fails to load. */
function Picture({ url, name, hue }: { url: string | null; name: string; hue: number }) {
  useLanguage()
  const [failed, setFailed] = useState<string | null>(null)
  if (!url || failed === url) return <Avatar user={{ name: name || '?', hue }} size={60} />
  return <img src={url} alt="" width={60} height={60} className="size-15 shrink-0 rounded-full object-cover" referrerPolicy="no-referrer" onError={() => setFailed(url)} />
}

const BIO_MAX = 500

/** Uploads a profile picture (PNG, JPEG, WebP or GIF up to 2 MB) and shows it right away. */
function AvatarUpload({ profile }: { profile: UserResponseDto }) {
  useLanguage()
  const client = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const setAvatar = (avatarUrl: string | null) =>
    client.setQueryData<UserResponseDto>(profileQueryKey, (old) => old && { ...old, avatarUrl })
  const upload = useMutation({
    mutationFn: (file: File) => userApi.uploadAvatar(file),
    onSuccess: ({ avatarUrl }) => { setAvatar(avatarUrl); toast(tr('Profile picture updated')); void client.invalidateQueries() },
    onError: (e: Error) => setError(e.message),
  })
  const remove = useMutation({
    mutationFn: () => userApi.deleteAvatar(),
    onSuccess: () => { setAvatar(null); toast(tr('Profile picture removed')); void client.invalidateQueries() },
    onError: (e: Error) => toast(e.message, 'error'),
  })

  const pick = (picked: File | undefined) => {
    if (!picked || upload.isPending) return
    if (!AVATAR_TYPES.includes(picked.type)) { setError(tr('Choose a PNG, JPEG, WebP or GIF image.')); return }
    if (picked.size > AVATAR_MAX_BYTES) { setError(tr('The picture can be at most 2 MB.')); return }
    setError('')
    upload.mutate(picked)
  }
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files[0]) }
  const uploaded = isUploadedAvatar(profile.avatarUrl)

  return (
    <div>
      <p className="label mb-1.5">{tr('Profile picture')}</p>
      <label
        className={cn('flex cursor-pointer items-center gap-4 rounded-[var(--r-ctl)] border border-dashed border-line bg-bg p-4 transition focus-within:ring-2 focus-within:ring-accent hover:bg-sand', over && 'bg-sand', upload.isPending && 'pointer-events-none opacity-70')}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}
      >
        <span className="flex size-16 shrink-0 items-center justify-center rounded-full border border-line bg-sand text-muted"><ImagePlus size={20} /></span>
        <span className="min-w-0 text-sm">
          <span className="block font-medium">{upload.isPending ? tr('Uploading…') : tr('Drop an image here or click to choose')}</span>
          <span className="block text-xs text-muted">{tr('PNG, JPEG, WebP or GIF, up to 2 MB. It doesn’t count towards any workspace’s storage.')}</span>
        </span>
        <input type="file" accept={AVATAR_TYPES.join(',')} className="sr-only" disabled={upload.isPending} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
      </label>
      {uploaded && (
        <button type="button" className="link mt-1.5 text-xs" disabled={remove.isPending} onClick={async () => {
          if (await confirm({ title: tr('Remove profile picture?'), message: tr('Your initials are shown instead.'), confirmLabel: tr('Remove'), danger: true })) remove.mutate()
        }}>{tr('Remove uploaded picture')}</button>
      )}
      {error && <p className="mt-1.5 text-xs text-danger" role="alert">{error}</p>}
    </div>
  )
}

function Details({ profile }: { profile: UserResponseDto }) {
  useLanguage()
  const client = useQueryClient()
  const toast = useToast()
  const hue = useMe()?.hue ?? 30
  // An uploaded picture isn't an address to edit: the field stays empty and saving keeps the picture.
  const linked = (url: string | null) => (isUploadedAvatar(url) ? '' : url ?? '')
  const [form, setForm] = useState({ name: profile.name, avatarUrl: linked(profile.avatarUrl), bio: profile.bio ?? '' })
  const dirty = form.name.trim() !== profile.name || form.avatarUrl.trim() !== linked(profile.avatarUrl) || form.bio.trim() !== (profile.bio ?? '')
  const validation = useFieldValidation({
    name: check.filled(form.name) ?? check.displayName(form.name.trim()),
    avatarUrl: check.avatarUrl(form.avatarUrl.trim()),
  })
  const save = useMutation({
    mutationFn: async () => {
      const name = form.name.trim()
      const avatarUrl = form.avatarUrl.trim()
      check.assertValid(check.displayName(name), check.avatarUrl(avatarUrl))
      // The backend rejects an empty string as a URL; null removes a linked picture.
      const kept = isUploadedAvatar(profile.avatarUrl) ? profile.avatarUrl : null
      return userApi.updateMe({ name, avatarURL: avatarUrl || kept, bio: form.bio.trim() })
    },
    onSuccess: ({ name, avatarUrl, bio, updatedAt }) => {
      client.setQueryData<UserResponseDto>(profileQueryKey, (old) => old && { ...old, name, avatarUrl, bio, updatedAt })
      setForm({ name, avatarUrl: linked(avatarUrl), bio: bio ?? '' })
      toast(tr('Profile saved'))
    },
  })
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate() }
  return (
    <form className="card p-5" onSubmit={submit} noValidate>
      <SectionTitle title={tr('Personal information')} action={profile.globalRole === GLOBAL_ROLE.systemAdmin ? <Badge tone="accent">{tr('System admin')}</Badge> : undefined} />
      <div className="mb-4 flex items-center gap-4">
        <Picture url={profile.avatarUrl} name={profile.name} hue={hue} />
        <div className="min-w-0"><p className="truncate font-semibold">{profile.name}</p><p className="text-sm text-muted">{tr('Member since {{value}}', { value: fmtDate(profile.createdAt, { day: 'numeric', month: 'long', year: 'numeric' }) })}</p></div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label={tr('Name')} autoComplete="name" maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required {...validation.field('name')} />
        <Input label={tr('Email')} type="email" hint={tr('Your sign-in email can’t be changed here.')} value={profile.email} readOnly />
      </div>
      <div className="mt-4">
        <Textarea label={tr('Bio')} rows={4} maxLength={BIO_MAX} placeholder={tr('A few words about you')} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
        <p className="mt-1 text-end text-xs text-muted">{form.bio.length}/{BIO_MAX}</p>
      </div>
      <div className="mt-4"><AvatarUpload profile={profile} /></div>
      <div className="mt-4"><Input label={tr('Picture address (optional)')} type="url" placeholder="https://…" value={form.avatarUrl} onChange={(e) => setForm({ ...form, avatarUrl: e.target.value })} {...validation.field('avatarUrl')} /></div>
      <div className="mt-4"><FormError error={save.error} /></div>
      <div className="mt-4 flex justify-end"><Button type="submit" variant="primary" disabled={!dirty || !validation.valid} loading={save.isPending}>{tr('Save changes')}</Button></div>
    </form>
  )
}

function Appearance() {
  useLanguage()
  const { theme, setTheme } = useTheme()
  return (
    <section className="card p-5">
      <SectionTitle title={tr('Appearance')} />
      <p className="mb-3 text-sm text-muted">{tr('Choose a light or a warm dark theme. Your choice is remembered on this device.')}</p>
      <Segmented label={tr('Theme')} value={theme} onChange={setTheme} options={[
        { value: 'light', label: <><Sun size={14} />{' '}{tr('Light')}</> }, { value: 'dark', label: <><Moon size={14} />{' '}{tr('Dark')}</> },
      ]} />
      <div className="mt-5 border-t border-line pt-4">
        <p className="label">{tr('Language')}</p>
        <p className="mb-3 mt-1 text-sm text-muted">{tr('Choose the interface language. Your choice is remembered on this device.')}</p>
        <LanguageSelect />
      </div>
    </section>
  )
}

function Password() {
  useLanguage()
  const toast = useToast()
  const empty = { current: '', next: '', confirm: '' }
  const [form, setForm] = useState(empty)
  const validation = useFieldValidation({
    current: check.filled(form.current),
    next: check.filled(form.next) ?? check.newPassword(form.next) ?? (form.next === form.current ? tr('The new password must differ from the current one.') : null),
    confirm: check.filled(form.confirm) ?? check.matches(form.next, form.confirm),
  })
  const change = useMutation({
    mutationFn: async () => {
      check.assertValid(
        check.required(form.current, tr('Enter your current password.')),
        check.newPassword(form.next),
        form.next === form.current ? tr('The new password must differ from the current one.') : null,
        check.matches(form.next, form.confirm),
      )
      await userApi.changePassword({ currentPassword: form.current, newPassword: form.next })
    },
    onSuccess: () => { setForm(empty); validation.reset(); toast(tr('Password changed')) },
  })
  const field = (k: keyof typeof form) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) })
  return (
    <form className="card flex flex-col gap-4 p-5" onSubmit={(e) => { e.preventDefault(); change.mutate() }} noValidate>
      <SectionTitle title={tr('Change password')} />
      <Input label={tr('Current password')} type="password" autoComplete="current-password" required {...field('current')} {...validation.field('current')} />
      <Input label={tr('New password')} hint={tr('8–100 characters.')} type="password" autoComplete="new-password" maxLength={100} required {...field('next')} {...validation.field('next')} />
      <PasswordMeter value={form.next} />
      <Input label={tr('Confirm new password')} type="password" autoComplete="new-password" maxLength={100} required {...field('confirm')} {...validation.field('confirm')} />
      <FormError error={change.error} />
      <Button type="submit" variant="primary" className="self-end" loading={change.isPending} disabled={!validation.valid}>{tr('Update password')}</Button>
    </form>
  )
}

export function Profile() {
  useLanguage()
  const query = useProfile()
  const [tab, setTab] = useState<'profile' | 'security'>('profile')
  return (
    <div className="max-w-3xl">
      <PageHeader title={tr('Profile settings')} description={tr('Your details and sign-in security.')} />
      <div className="mb-5">
        <Segmented label={tr('Settings section')} value={tab} onChange={setTab} options={[
          { value: 'profile', label: <><UserRound size={14} />{' '}{tr('Profile')}</> }, { value: 'security', label: <><ShieldCheck size={14} />{' '}{tr('Security')}</> },
        ]} />
      </div>
      {query.data ? (
        <AnimatePresence mode="wait">
          <motion.div key={tab} initial="hidden" animate="show" exit="exit" variants={MOTION.page} className="space-y-4">
            {/* A new uploaded picture resets the form, so a stale picture address can't overwrite it. */}
            {tab === 'profile' && <><Details key={query.data.avatarUrl ?? ''} profile={query.data} /><Appearance /></>}
            {tab === 'security' && <><TwoFactorSettings profile={query.data} /><Password /><ActiveDevices /><DeleteAccount profile={query.data} /></>}
          </motion.div>
        </AnimatePresence>
      ) : query.isError ? <ErrorState error={query.error} retry={() => void query.refetch()} />
        : <div role="status" aria-label={tr('Loading profile')}><Skeleton className="h-80" /></div>}
    </div>
  )
}
