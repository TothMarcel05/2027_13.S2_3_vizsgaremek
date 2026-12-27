import { Children, forwardRef, isValidElement, useId, useState, type ButtonHTMLAttributes, type CSSProperties, type InputHTMLAttributes, type OptionHTMLAttributes, type ReactElement, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { motion, type HTMLMotionProps } from 'framer-motion'
import { Loader2, AlertCircle } from 'lucide-react'
import { cn } from '../../lib/utils'
import { MOTION } from '../../lib/motion'
import { ScrollableTabs } from './ScrollableTabs'
import { Dropdown } from './Dropdown'
import type { Priority, ProjectStatus, TaskStatus, User } from '../../api/types'
import { tr, useLanguage } from '../../i18n'

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onDrag' | 'onDragStart' | 'onDragEnd' | 'onAnimationStart'> & {
  variant?: 'primary' | 'soft' | 'ghost' | 'danger' | 'outline'
  size?: 'sm' | 'md' | 'lg'
  icon?: ReactNode
  loading?: boolean
}

/** Steady button: hover/press only shift colour and shadow, never position or size. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'soft', size = 'md', icon, loading, className, children, disabled, type = 'button', ...rest }, ref,
) {
  useLanguage()
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn('btn', `btn-${variant}`, `btn-${size}`, !children && 'btn-icon', className)}
      {...rest}
    >
      {loading ? <Loader2 size={15} className="animate-spin" /> : icon}
      {typeof children === 'string' ? <span className="min-w-0 truncate" title={children}>{children}</span> : children}
    </button>
  )
})

/** The asterisk beside a required field's label. Assistive technology hears `required` from the control. */
export const RequiredMark = () => <span className="text-danger ms-0.5" aria-hidden="true">*</span>

export interface ControlProps { required?: boolean; 'aria-invalid'?: true; 'aria-describedby'?: string }

/** `error` takes the hint's place while it is set. */
export function Field({ label, hint, error, required, children, className }: {
  label: string; hint?: string; error?: string | null; required?: boolean; className?: string
  children: (id: string, control: ControlProps) => ReactNode
}) {
  useLanguage()
  const id = useId()
  const note = error || hint
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="label">{label}{required && <RequiredMark />}</label>
      {children(id, { required, 'aria-invalid': error ? true : undefined, 'aria-describedby': note ? `${id}-note` : undefined })}
      {note && <p id={`${id}-note`} role={error ? 'alert' : undefined} className={cn('text-xs', error ? 'text-danger' : 'text-muted')}>{note}</p>}
    </div>
  )
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string; error?: string | null }
export function Input({ label, hint, error, required, className, ...rest }: InputProps) {
  useLanguage()
  if (!label) return <input className={cn('input', className)} required={required} {...rest} />
  return <Field label={label} hint={hint} error={error} required={required}>{(id, control) => <input id={id} className={cn('input', className)} {...control} {...rest} />}</Field>
}

export function Textarea({ label, className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  useLanguage()
  return <Field label={label}>{(id) => <textarea id={id} rows={3} className={cn('input resize-none', className)} {...rest} />}</Field>
}

type SelectProps = {
  value: string | number
  /** Shaped like a change event, so handlers read `e.target.value`. */
  onChange: (e: { target: { value: string } }) => void
  onBlur?: () => void
  /** `<option>` elements, or arrays of them. */
  children: ReactNode
  label?: string
  error?: string | null
  required?: boolean
  disabled?: boolean
  className?: string
  'aria-label'?: string
  'data-autofocus'?: boolean
}

export function Select({ value, onChange, children, label, error, required, ...rest }: SelectProps) {
  useLanguage()
  const options = Children.toArray(children)
    .filter((child): child is ReactElement<OptionHTMLAttributes<HTMLOptionElement>> => isValidElement(child) && child.type === 'option')
    .map(({ props }) => ({ value: String(props.value ?? ''), label: Children.toArray(props.children).join(''), disabled: props.disabled }))
  // As a native select does, show the first choice when the value matches none.
  const shown = options.some((o) => o.value === String(value)) ? String(value) : options.find((o) => !o.disabled)?.value ?? ''
  const props = { value: shown, options, required, onChange: (next: string) => onChange({ target: { value: next } }) }
  if (!label) return <Dropdown {...rest} {...props} />
  return <Field label={label} error={error} required={required}>{(id, control) => <Dropdown id={id} {...control} {...rest} {...props} />}</Field>
}

export function Card({ hover, className, children, ...rest }: HTMLMotionProps<'div'> & { hover?: boolean }) {
  useLanguage()
  return <motion.div className={cn('card', hover && 'card-hover', className)} {...rest}>{children}</motion.div>
}

export function Stagger({ className, children }: { className?: string; children: ReactNode }) {
  useLanguage()
  return (
    <motion.div className={className} initial="hidden" animate="show" variants={{ hidden: {}, show: { transition: { staggerChildren: MOTION.stagger } } }}>
      {children}
    </motion.div>
  )
}
export function Item({ className, children, ...rest }: HTMLMotionProps<'div'>) {
  useLanguage()
  return <motion.div variants={MOTION.item} className={className} {...rest}>{children}</motion.div>
}

export const hueStyle = (hue: number) => ({ '--h': hue }) as CSSProperties

export const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()

/** Shows the picture when there is one and it loads; otherwise the initials badge. */
export function Avatar({ user, size = 28, className }: { user?: Pick<User, 'name' | 'hue'> & { avatarUrl?: string | null }; size?: number; className?: string }) {
  useLanguage()
  const [failed, setFailed] = useState<string | null>(null)
  const url = user?.avatarUrl?.trim() || null
  const showImage = !!url && failed !== url
  return (
    <span
      className={cn('avatar shrink-0 aspect-square overflow-hidden rounded-full', className)}
      style={{ ...hueStyle(user?.hue ?? 30), width: size, height: size, minWidth: size, fontSize: size * 0.37 }}
      title={user?.name ?? tr('Unassigned')}
      aria-label={user?.name ?? tr('Unassigned')}
    >
      {showImage
        ? <img src={url} alt="" width={size} height={size} className="h-full w-full rounded-full object-cover" referrerPolicy="no-referrer" onError={() => setFailed(url)} />
        : user ? initials(user.name) : '?'}
    </span>
  )
}

/** The "about me" block shown wherever a profile is viewed. Renders nothing for an empty bio. */
export function ProfileBio({ bio, className }: { bio: string | null | undefined; className?: string }) {
  useLanguage()
  const text = bio?.trim()
  if (!text) return null
  return <p aria-label={tr('Bio')} className={cn('whitespace-pre-wrap break-words rounded-[var(--r-ctl)] border border-line bg-sand px-3 py-2 text-start text-sm', className)}>{text}</p>
}

export type Tone = 'neutral' | 'accent' | 'sage' | 'amber' | 'red' | 'blue'
export function Badge({ tone = 'neutral', dot, children }: { tone?: Tone; dot?: boolean; children: ReactNode }) {
  useLanguage()
  return <span className={cn('badge', `tone-${tone}`)}>{dot && <span className="size-1.5 rounded-full bg-current" />}{children}</span>
}

export const PRIORITY: Record<Priority, { label: string; tone: Tone }> = {
  low: { get label() { return tr('Low') }, tone: 'neutral' }, medium: { get label() { return tr('Medium') }, tone: 'blue' },
  high: { get label() { return tr('High') }, tone: 'amber' }, urgent: { get label() { return tr('Urgent') }, tone: 'red' },
}
export const TASK_STATUS: Record<TaskStatus, { label: string; tone: Tone }> = {
  planning: { get label() { return tr('Planning') }, tone: 'neutral' }, in_progress: { get label() { return tr('In progress') }, tone: 'accent' },
  ready: { get label() { return tr('Ready') }, tone: 'sage' },
}
export const PROJECT_STATUS: Record<ProjectStatus, { label: string; tone: Tone }> = {
  planned: { get label() { return tr('Planned') }, tone: 'blue' }, active: { get label() { return tr('Active') }, tone: 'accent' },
  on_hold: { get label() { return tr('On hold') }, tone: 'amber' }, completed: { get label() { return tr('Completed') }, tone: 'sage' },
  archived: { get label() { return tr('Archived') }, tone: 'neutral' },
}
export const PriorityBadge = ({ value }: { value: Priority }) => <Badge tone={PRIORITY[value].tone} dot>{PRIORITY[value].label}</Badge>

export function Segmented<V extends string>({ value, onChange, options, label, className }: {
  value: V; onChange: (v: V) => void; label: string
  options: { value: V; label: ReactNode; count?: number }[]
  /** Sizes the outer container; pass `!w-fit` when it shares a toolbar row. */
  className?: string
}) {
  useLanguage()
  const id = useId()
  const tabs = options.map((o) => (
    <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={cn('tab !max-w-none shrink-0 snap-start whitespace-nowrap aria-pressed:snap-center', value === o.value && 'tab-active')}>
      {value === o.value && <motion.span layoutId={id} className="tab-pill" transition={MOTION.spring} />}
      <span className="relative z-10 flex items-center gap-1.5">
        {o.label}
        {o.count !== undefined && <span className="text-[0.7rem] opacity-60">{o.count}</span>}
      </span>
    </button>
  ))
  return <ScrollableTabs activeKey={value} label={label} className={className} stripClassName="tabs w-full min-[40rem]:w-fit">{tabs}</ScrollableTabs>
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  useLanguage()
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} className={cn('switch', checked && 'switch-on')}>
      <motion.span layout transition={MOTION.spring} className="switch-knob" />
    </button>
  )
}

export function Progress({ value, className, hue }: { value: number; className?: string; hue?: number }) {
  useLanguage()
  return (
    <div className={cn('progress', className)} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <motion.div
        className={cn('progress-bar', hue !== undefined && 'progress-hue')}
        style={hue !== undefined ? hueStyle(hue) : undefined}
        initial={{ width: 0 }}
        animate={{ width: `${Math.min(100, value)}%` }}
        transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
      />
    </div>
  )
}

export const Skeleton = ({ className }: { className?: string }) => <div className={cn('skeleton', className)} aria-hidden />

export function SkeletonGrid({ count = 6, className = 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3', item = 'h-36' }) {
  useLanguage()
  return (
    <div className={className} role="status" aria-label={tr('Loading')}>
      {Array.from({ length: count }, (_, i) => <Skeleton key={i} className={item} />)}
    </div>
  )
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  useLanguage()
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <span className="empty-icon">{icon}</span>
      <p className="font-medium">{title}</p>
      {children && <p className="max-w-sm text-sm text-muted">{children}</p>}
      {action && <div className="mt-2">{action}</div>}
    </motion.div>
  )
}

export function ErrorState({ error, retry }: { error: Error; retry: () => void }) {
  useLanguage()
  return (
    <EmptyState icon={<AlertCircle size={20} />} title={tr('Something didn’t load')} action={<Button onClick={retry}>{tr('Try again')}</Button>}>
      {error.message}
    </EmptyState>
  )
}

export function FormError({ error }: { error: Error | null }) {
  useLanguage()
  if (!error) return null
  return (
    <motion.p role="alert" initial={{ opacity: 0, x: 0 }} animate={{ opacity: 1, x: [0, -6, 6, -3, 3, 0] }} className="form-error">
      <AlertCircle size={15} className="shrink-0" /> {error.message}
    </motion.p>
  )
}

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  useLanguage()
  return (
    <header className="page-header">
      <div className="min-w-0 max-w-full flex-1 basis-72">
        {eyebrow && <div className={cn('eyebrow', typeof eyebrow === 'string' && 'truncate')} title={typeof eyebrow === 'string' ? eyebrow : undefined}>{eyebrow}</div>}
        <h1 className="page-title line-clamp-3 break-words" title={typeof title === 'string' ? title : undefined}>{title}</h1>
        {description && <p className="page-desc line-clamp-3 break-words" title={typeof description === 'string' ? description : undefined}>{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

export function SectionTitle({ title, action }: { title: ReactNode; action?: ReactNode }) {
  useLanguage()
  return (
    <div className="section-head">
      <h2 className="section-title">{title}</h2>
      {action}
    </div>
  )
}
