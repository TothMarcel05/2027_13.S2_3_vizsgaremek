/** The comment thread at the bottom of the task drawer. Anyone who can see the task can comment. */
import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageSquare, Send, Trash2 } from 'lucide-react'
import { collaborationApi, collaborationKeys } from '../../api/collaboration'
import type { Task } from '../../api/types'
import { useMe, useWorkspace } from '../../lib/data'
import { timeAgo } from '../../lib/utils'
import { UserLink } from '../../components/userProfileContext'
import { Avatar, Button, ErrorState, FormError, SectionTitle, Skeleton } from '../../components/ui/core'
import { useConfirm, useToast } from '../../components/ui/overlay'
import { projectKeys, useProjectAccess, useProjectArchived } from './hooks'
import { tr, useLanguage } from '../../i18n'

const MAX_COMMENT = 4000

export function TaskComments({ task }: { task: Task }) {
  useLanguage()
  const me = useMe()
  const { workspace } = useWorkspace()
  const client = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const access = useProjectAccess()
  const [text, setText] = useState('')
  const key = collaborationKeys.comments(task.id)
  const comments = useQuery({ queryKey: key, queryFn: () => collaborationApi.comments(task.id) })
  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: key }),
    client.invalidateQueries({ queryKey: collaborationKeys.activity(task.projectId) }),
  ])

  const add = useMutation({
    mutationFn: (content: string) => collaborationApi.addComment(task.id, content),
    onSuccess: () => { setText(''); return refresh() },
  })
  const remove = useMutation({
    mutationFn: (id: string) => collaborationApi.deleteComment(workspace.id, id),
    onSuccess: () => { toast(tr('Comment deleted')); return refresh() },
    onError: (e: Error) => toast(e.message, 'error'),
  })
  // A task deleted meanwhile answers 404; the task list then drops it and the drawer explains.
  const lost = () => void client.invalidateQueries({ queryKey: projectKeys.tasks(task.projectId) })

  const archived = useProjectArchived(task.projectId)
  const canModerate = access.can('task.edit', task.projectId)
  const trimmed = text.trim()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (trimmed && trimmed.length <= MAX_COMMENT && !add.isPending) add.mutate(trimmed, { onError: lost })
  }

  return (
    <section aria-labelledby={`comments-${task.id}`} className="border-t border-line pt-4">
      <SectionTitle title={<span id={`comments-${task.id}`} className="inline-flex items-center gap-1.5"><MessageSquare size={15} aria-hidden />{tr('Comments')}{comments.data ? ` (${comments.data.length})` : ''}</span>} />

      {comments.isPending ? <div className="space-y-2" role="status" aria-label={tr('Loading comments')}><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
        : comments.isError ? <ErrorState error={comments.error} retry={() => void comments.refetch()} />
        : !comments.data.length ? <p className="text-sm text-muted">{tr('No comments yet. Start the conversation.')}</p>
        : (
          <ul className="flex flex-col gap-3">
            {comments.data.map((c) => {
              const mine = c.userId === me?.id
              return (
                <li key={c.id} className="flex min-w-0 gap-2.5">
                  <UserLink userId={c.userId} label={tr('Open profile of {{name}}', { name: c.authorName })} className="!rounded-full shrink-0">
                    <Avatar user={{ name: c.authorName, hue: c.authorHue, avatarUrl: c.authorAvatarUrl }} size={28} />
                  </UserLink>
                  <div className="min-w-0 flex-1 rounded-lg bg-sand px-3 py-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0 truncate text-sm font-semibold" title={c.authorName}>{c.authorName}</span>
                      <time className="shrink-0 text-xs text-muted" dateTime={c.createdAt} title={new Date(c.createdAt).toLocaleString()}>{timeAgo(c.createdAt)}</time>
                      {!archived && (mine || canModerate) && (
                        <Button size="sm" variant="ghost" className="ms-auto !h-7 !w-7 !p-0" icon={<Trash2 size={13} />}
                          aria-label={tr('Delete comment by {{name}}', { name: c.authorName })} title={tr('Delete comment')}
                          loading={remove.isPending && remove.variables === c.id}
                          onClick={async () => {
                            if (await confirm({ title: tr('Delete comment?'), message: tr('The comment is removed for everyone.'), confirmLabel: tr('Delete comment'), danger: true })) remove.mutate(c.id)
                          }} />
                      )}
                    </div>
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-sm">{c.content}</p>
                  </div>
                </li>
              )
            })}
          </ul>
        )}

      {!archived && <form className="mt-3 flex flex-col gap-2" onSubmit={submit} noValidate>
        <label className="sr-only" htmlFor={`comment-input-${task.id}`}>{tr('Write a comment')}</label>
        <textarea id={`comment-input-${task.id}`} className="input min-h-[4.5rem] resize-y" rows={3} value={text} maxLength={MAX_COMMENT}
          placeholder={tr('Write a comment…')} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(e) }} />
        <FormError error={add.error} />
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted">{tr('Ctrl + Enter to send')}</span>
          {text.length > MAX_COMMENT - 200 && <span className="text-xs text-muted">{text.length}/{MAX_COMMENT}</span>}
          <Button type="submit" size="sm" variant="primary" className="ms-auto" icon={<Send size={14} />} loading={add.isPending} disabled={!trimmed}>{tr('Comment')}</Button>
        </div>
      </form>}
    </section>
  )
}
