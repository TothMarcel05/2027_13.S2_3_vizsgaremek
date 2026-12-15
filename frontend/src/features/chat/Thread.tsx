/** One open conversation: its history and the composer. */
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { motion } from 'framer-motion'
import { ArrowLeft, CornerUpLeft, FileText, MessagesSquare, Paperclip, SendHorizontal, Trash2, Users, X, Bell, BellOff } from 'lucide-react'
import { ApiError } from '../../api/client'
import { chatApi } from '../../api/services'
import type { ChatMessage, ChatRoom, FileNode, ID } from '../../api/types'
import { useMe } from '../../lib/data'
import { cn, fmtDate, fmtTime, hueFrom, sameDay } from '../../lib/utils'
import { MOTION } from '../../lib/motion'
import { Avatar, Button, EmptyState, ErrorState, Skeleton } from '../../components/ui/core'
import { useConfirm, useToast } from '../../components/ui/overlay'
import { UserLink } from '../../components/userProfileContext'
import { AttachmentCard, StoragePicker, useStorageAccess } from './attachments'
import { RoomMembers } from './RoomMembers'
import { useViewedRoom } from './useChatHub'
import { RoomIcon, roomTitle, RoomProjectBadge } from './room'
import type { RoomMessages } from './useRoomMessages'
import { tr, useLanguage } from '../../i18n'

const MAX_LENGTH = 4000
/** Messages by one person within this time share a name and avatar. */
const GROUP_MS = 3_600_000
/** Closer to the end than this counts as reading the latest messages. */
const NEAR_BOTTOM = 120

const senderOf = (m: ChatMessage) => m.senderName ?? tr('Former member')
const snippet = (m: ChatMessage) => m.text || m.attachments[0]?.fileName || tr('Message')

interface Props {
  room: ChatRoom
  history: RoomMessages
  onBack: () => void
  /** The room list shows each room's latest message. */
  onChanged: () => void
}

export function Thread({ room, history, onBack, onChanged }: Props) {
  useLanguage()
  const me = useMe()
  const toast = useToast()
  const confirm = useConfirm()
  const access = useStorageAccess(room.workspaceId)
  const { messages } = history
  const [text, setText] = useState('')
  const [files, setFiles] = useState<FileNode[]>([])
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null)
  const [picking, setPicking] = useState(false)
  const [sending, setSending] = useState(false)
  const [showMembers, setShowMembers] = useState(false)
  const [flash, setFlash] = useState<ID | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const atBottom = useRef(true)
  /** Distance from the end, kept while older messages are added above. */
  const anchor = useRef<{ fromEnd: number; firstId: ID | undefined } | null>(null)

  const byId = new Map(messages.map((m) => [m.id, m]))
  // The message being answered may be deleted while the reply is still being written.
  const replying = replyTo && byId.has(replyTo.id) ? replyTo : null
  const title = roomTitle(room, me?.id)
  const partnerId = room.members.find((m) => m.userId !== me?.id)?.userId

  const lastId = messages.at(-1)?.id
  const firstId = messages[0]?.id
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    if (anchor.current && anchor.current.firstId !== firstId) {
      el.scrollTop = el.scrollHeight - anchor.current.fromEnd
      anchor.current = null
    } else if (atBottom.current) el.scrollTop = el.scrollHeight
  }, [firstId, lastId])

  useEffect(() => {
    if (!flash) return
    const timer = window.setTimeout(() => setFlash(null), 1600)
    return () => window.clearTimeout(timer)
  }, [flash])

  const loadOlder = () => {
    const el = scroller.current
    if (el) anchor.current = { fromEnd: el.scrollHeight - el.scrollTop, firstId }
    atBottom.current = false
    void history.loadOlder()
  }

  const jumpTo = (id: ID) => {
    scroller.current?.querySelector(`[data-message="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    setFlash(id)
  }

  const reply = (m: ChatMessage) => {
    setReplyTo(m)
    input.current?.focus()
  }

  const canSend = !sending && (!!text.trim() || files.length > 0)
  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!canSend) return
    setSending(true)
    try {
      const sent = await chatApi.send(room.id, {
        text: text.trim(), parentId: replying?.id ?? null,
        attachments: files.map((f) => ({ storageNodeId: f.id, fileName: f.name })),
      })
      atBottom.current = true
      history.add(sent)
      setText('')
      setFiles([])
      setReplyTo(null)
      onChanged()
    } catch (error) {
      // The draft stays, so it can be corrected or sent again.
      toast(error instanceof Error ? error.message : tr('The message couldn’t be sent.'), 'error')
    } finally {
      setSending(false)
    }
  }

  useViewedRoom(room.id)

  const toggleMute = async () => {
    try {
      await chatApi.setMuted(room.id, !room.isMuted)
      onChanged()
    } catch (error) {
      toast(error instanceof Error ? error.message : tr('The notification setting couldn’t be changed.'), 'error')
    }
  }

  const remove = async (m: ChatMessage) => {
    if (!await confirm({ title: tr('Delete message?'), message: tr('It disappears for everyone in this conversation. Replies to it stay.'), confirmLabel: tr('Delete'), danger: true })) return
    try {
      await chatApi.remove(m.id)
    } catch (error) {
      // 404: it was already deleted, for example in another tab.
      if (!(error instanceof ApiError) || error.status !== 404) {
        toast(error instanceof Error ? error.message : tr('The message couldn’t be deleted.'), 'error')
        return
      }
    }
    history.remove(m.id)
    onChanged()
  }

  return (
    <section className="relative flex min-w-0 flex-1 flex-col" aria-label={title}>
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        <button type="button" className="icon-btn md:hidden" onClick={onBack} aria-label={tr('Back to conversations')}><ArrowLeft size={18} /></button>
        <RoomIcon room={room} meId={me?.id} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {room.kind === 'direct' && partnerId
              ? <h2 className="section-title min-w-0 truncate"><UserLink userId={partnerId} hint={{ name: title }} className="max-w-full truncate !rounded-sm">{title}</UserLink></h2>
              : <h2 className="section-title min-w-0 truncate">{title}</h2>}
            <RoomProjectBadge room={room} />
          </div>
          <p className="truncate text-xs text-muted" title={room.members.map((m) => m.name).join(', ')}>
            <button type="button" className="rounded-sm hover:text-ink hover:underline" onClick={() => setShowMembers(true)}>
              {tr('{{count}} members', { count: room.members.length })}
            </button>
            {room.isPrivate && room.kind !== 'direct' && ` · ${tr('Private')}`}
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={() => void toggleMute()} aria-pressed={room.isMuted}
          aria-label={room.isMuted ? tr('Turn on notifications for this conversation') : tr('Mute notifications for this conversation')}
          title={room.isMuted ? tr('Turn on notifications for this conversation') : tr('Mute notifications for this conversation')}>
          {room.isMuted ? <BellOff size={18} /> : <Bell size={18} />}
        </button>
        <button type="button" className="icon-btn" onClick={() => setShowMembers(true)} aria-label={tr('Show members')} title={tr('Members')}><Users size={18} /></button>
      </header>
      <RoomMembers room={room} open={showMembers} onClose={() => setShowMembers(false)} onChanged={onChanged} />

      <div ref={scroller} className={cn('flex-1 overflow-y-auto px-4 pt-4', files.length ? 'pb-56' : replying ? 'pb-40' : 'pb-28')} role="log"
        onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM }}>
        {history.status === 'pending' ? <div className="space-y-4" aria-label={tr('Loading messages')}>{[60, 45, 70, 40].map((w) => <div key={w} className="flex gap-3"><Skeleton className="size-8 !rounded-full" /><div style={{ width: `${w}%` }}><Skeleton className="h-12" /></div></div>)}</div>
          : history.status === 'error' && history.error ? <ErrorState error={history.error} retry={history.retry} />
          : <>
            {history.hasOlder && (
              <div className="flex flex-col items-center gap-1">
                <Button size="sm" variant="ghost" loading={history.loadingOlder} onClick={loadOlder}>{tr('Load earlier messages')}</Button>
                {history.olderError && <p className="text-xs text-danger" role="alert">{history.olderError.message}</p>}
              </div>
            )}
            {history.error && <p className="text-center text-xs text-danger" role="alert">{tr('Couldn’t check for new messages: {{message}}', { message: history.error.message })}</p>}
            {!messages.length ? <EmptyState icon={<MessagesSquare size={20} />} title={tr('Say hello')}>{tr('There are no messages here yet.')}</EmptyState>
              : messages.map((m, i) => {
                const previous = messages[i - 1]
                const newDay = !previous || !sameDay(new Date(previous.createdAt), new Date(m.createdAt))
                const grouped = !newDay && !m.parentId && previous?.senderId === m.senderId
                  && Date.parse(m.createdAt) - Date.parse(previous?.createdAt ?? m.createdAt) < GROUP_MS
                const mine = !!m.senderId && m.senderId === me?.id
                const parent = m.parentId ? byId.get(m.parentId) : undefined
                return (
                  <div key={m.id} data-message={m.id}>
                    {newDay && <div className="day-sep"><span>{sameDay(new Date(m.createdAt), new Date()) ? tr('Today') : fmtDate(m.createdAt, { weekday: 'long', day: 'numeric', month: 'short' })}</span></div>}
                    <motion.div className={cn('msg', mine && 'msg-mine', flash === m.id && 'msg-flash', grouped ? 'mt-1' : 'mt-4')} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={MOTION.spring}>
                      <span className="msg-avatar">{!grouped && <UserLink userId={m.senderId} hint={{ name: m.senderName, avatarUrl: m.senderAvatarUrl }} label={mine ? tr('Open your profile') : tr('Open profile of {{name}}', { name: senderOf(m) })} className="!rounded-full"><Avatar user={{ name: senderOf(m), hue: hueFrom(m.senderId ?? ''), avatarUrl: mine ? me?.avatarUrl ?? m.senderAvatarUrl : m.senderAvatarUrl }} size={32} /></UserLink>}</span>
                      <div className="msg-body">
                        {!grouped && <p className="msg-meta"><UserLink userId={m.senderId} hint={{ name: m.senderName, avatarUrl: m.senderAvatarUrl }} className="!rounded-sm"><strong>{mine ? tr('You') : senderOf(m)}</strong></UserLink>{m.isSystemAdmin && <span className="rounded-full border border-line bg-sand px-2 text-[0.68rem] font-medium leading-4 text-muted">{tr('System administrator')}</span>}<span>{fmtTime(m.createdAt)}</span></p>}
                        {m.parentId && (parent
                          ? <button type="button" className="reply-quote" onClick={() => jumpTo(parent.id)}><strong>{senderOf(parent)}:</strong> {snippet(parent)}</button>
                          : <span className="reply-quote">{history.hasOlder ? tr('Reply to an earlier message') : tr('Reply to a deleted message')}</span>)}
                        {m.text && <p className="bubble" title={fmtTime(m.createdAt)}>{m.text}</p>}
                        {m.attachments.length > 0 && <div className="mt-1.5 flex flex-wrap items-start gap-2">{m.attachments.map((a) => <AttachmentCard key={a.id} workspaceId={room.workspaceId} attachment={a} />)}</div>}
                      </div>
                      <div className="msg-actions">
                        <button type="button" className="icon-btn !size-7" onClick={() => reply(m)} aria-label={tr('Reply to {{value}}', { value: senderOf(m) })} title={tr('Reply')}><CornerUpLeft size={14} /></button>
                        {mine && <button type="button" className="icon-btn !size-7" onClick={() => void remove(m)} aria-label={tr('Delete your message')} title={tr('Delete')}><Trash2 size={14} /></button>}
                      </div>
                    </motion.div>
                  </div>
                )
              })}
          </>}
      </div>

      <motion.form className="composer" onSubmit={(e: FormEvent) => void submit(e)} layout="position">
        {replying && (
          <div className="flex items-center gap-2 px-3 pt-2">
            <CornerUpLeft size={14} className="shrink-0 text-accent" />
            <p className="min-w-0 flex-1 truncate text-xs text-muted">{tr('Replying to')}{' '}<strong>{senderOf(replying)}</strong>: {snippet(replying)}</p>
            <button type="button" className="icon-btn !size-6" onClick={() => setReplyTo(null)} aria-label={tr('Cancel reply')}><X size={13} /></button>
          </div>
        )}
        {files.length > 0 && (
          <ul className="flex max-h-24 flex-wrap gap-2 overflow-y-auto px-2 pt-2">
            {files.map((f) => (
              <li key={f.id} className="attachment flex items-center gap-2 px-2.5 py-1.5">
                <FileText size={15} className="shrink-0 text-accent" /><span className="min-w-0 flex-1 truncate text-xs font-medium">{f.name}</span>
                <button type="button" className="icon-btn !size-6" disabled={sending} onClick={() => setFiles(files.filter((x) => x.id !== f.id))} aria-label={tr('Remove {{name}}', { name: f.name })}><X size={13} /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-1.5 p-1.5">
          <Button variant="ghost" icon={<Paperclip size={17} />} aria-label={tr('Attach files from Files')} disabled={!access.data?.read || sending}
            title={access.isError || (access.data && !access.data.read) ? tr('You don’t have access to this workspace’s files') : tr('Attach from Files')} onClick={() => setPicking(true)} />
          <textarea ref={input} rows={1} aria-label={tr('Message {{title}}', { title })} placeholder={tr('Message {{title}}', { title })} className="composer-input" maxLength={MAX_LENGTH}
            value={text} readOnly={sending} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit() }
              if (e.key === 'Escape' && replying) setReplyTo(null)
            }} />
          <Button type="submit" variant="primary" icon={<SendHorizontal size={16} />} aria-label={tr('Send message')} loading={sending} disabled={!canSend} />
        </div>
      </motion.form>
      {picking && <StoragePicker workspaceId={room.workspaceId} selected={files} onClose={() => setPicking(false)} onPick={(next) => { setFiles(next); setPicking(false) }} />}
    </section>
  )
}
