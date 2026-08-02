import { useState, useEffect, useMemo, useRef } from 'react'
import { useParams, useNavigate, Link, useSearch } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowLeft,
  Loader2,
  Trash2,
  Save,
  ExternalLink,
  MessageSquare,
  Link as LinkIcon,
  Paperclip,
  Download,
  // Aliased: the bare name would shadow the DOM `File` type used for upload handlers.
  File as FileIcon,
  FileText,
  FileCode,
  FileArchive,
  FileAudio,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { RichTextEditor } from '@/components/ui/RichTextEditor'
import { ConfirmModal } from '@/components/ui/ConfirmModal'
import { HtmlContent } from '@/components/ui/HtmlContent'
import { useCurrentUser } from '@/hooks/useCurrentUser'
import { useSelectedProject } from '@/hooks/useSelectedProject'
import { usePermissions } from '@/hooks/usePermissions'
import {
  useKanbanBoard,
  useKanbanCardDetail,
  useUpdateKanbanCard,
  useDeleteKanbanCard,
  useAddKanbanComment,
  useDeleteKanbanComment,
  useUploadKanbanAttachment,
  useDeleteKanbanAttachment,
  useLinkTicket,
  useUnlinkTicket,
  useLinkStory,
  useUnlinkStory,
  useAddExternalSource,
  useRemoveExternalSource,
} from '@/hooks/useKanbanBoard'
import { api } from '@/lib/api'
import type {
  KanbanCardType,
  KanbanPriority,
  KanbanStoryStatus,
  UserResponse,
  KanbanAttachmentResponse,
  KanbanCardCommentResponse,
  ExternalSourceType,
} from '@/types/api'
import { KANBAN_STATUS_ORDER } from '@/types/api'
import type { ImageUploadResult } from '@/components/ui/RichTextEditor'
import { getCardTypeBadge, cardTypeOptions, priorityColors, formatStoryId, statusColors, statusLabels } from '@/components/Kanban/kanbanStyles'
import { useKanbanStore } from '@/store/kanbanStore'
import { LinkTicketPicker } from '@/components/Kanban/LinkTicketPicker'
import { LinkStoryPicker } from '@/components/Kanban/LinkStoryPicker'
import { ExternalSourcesPicker } from '@/components/Kanban/ExternalSourcesPicker'
import { MaxStoryInlinePanel } from '@/components/Max/MaxStoryInlinePanel'

const priorities: KanbanPriority[] = ['Low', 'Normal', 'High', 'Urgent']

// Mirror the server's AttachmentPolicy so oversized files fail before the upload round-trip.
// The type allow-list is deliberately not mirrored — the server owns it, and it accepts
// application/octet-stream, so a client-side accept filter would reject more than the API does.
const MAX_VIDEO_SIZE = 100 * 1024 * 1024
const MAX_FILE_SIZE = 10 * 1024 * 1024

const isVideo = (contentType: string) => contentType.startsWith('video/')
const isImage = (contentType: string) => contentType.startsWith('image/')

function maxSizeFor(file: File): number {
  return isVideo(file.type) ? MAX_VIDEO_SIZE : MAX_FILE_SIZE
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function externalSourceMeta(type: ExternalSourceType): { label: string; icon: LucideIcon; className: string } {
  switch (type) {
    case 'Discord':
      return {
        label: 'Discord',
        icon: MessageSquare,
        className: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-400',
      }
    default:
      return {
        label: 'Link',
        icon: LinkIcon,
        className: 'bg-muted text-muted-foreground',
      }
  }
}

// For a generic link chip, prefer the hostname (e.g. "x.com") over the bare word "Link".
function externalSourceLabel(type: ExternalSourceType, url: string): string {
  if (type === 'Discord') return 'Discord'
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return 'Link'
  }
}

export function KanbanCardDetailPage() {
  const params = useParams({ from: '/kanban/stories/$storyNumber' })
  const search = useSearch({ from: '/kanban/stories/$storyNumber' })
  const navigate = useNavigate()
  const cardNumber = Number(params.storyNumber)
  const fromTicket = search.fromTicket
  const cameFromBacklog = useKanbanStore((s) => s.kanbanTab) === 'backlog'
  const backLabel = cameFromBacklog ? 'Back to backlog' : 'Back to board'

  const { companyId } = useCurrentUser()
  const { selectedProjectId } = useSelectedProject()
  const { hasPermission } = usePermissions()
  const canEdit = hasPermission('Kanban.Edit')
  const canDelete = hasPermission('Kanban.Delete')

  const { data: board } = useKanbanBoard(companyId, selectedProjectId)
  const { data: detail, isLoading } = useKanbanCardDetail(companyId, selectedProjectId, isNaN(cardNumber) ? null : cardNumber)

  const { data: members } = useQuery({
    queryKey: ['companyMembers', companyId],
    queryFn: () => api.get<UserResponse[]>(`/api/v1/users/company/${companyId}`),
    enabled: !!companyId,
  })

  const updateCard = useUpdateKanbanCard(companyId, selectedProjectId)
  const deleteComment = useDeleteKanbanComment(companyId, selectedProjectId)

  const uploadImage = useMemo(
    () =>
      companyId && selectedProjectId
        ? (file: File) =>
            api.upload<ImageUploadResult>(
              `/api/v1/companies/${companyId}/projects/${selectedProjectId}/board/images`,
              file,
            )
        : undefined,
    [companyId, selectedProjectId],
  )
  const deleteCard = useDeleteKanbanCard(companyId, selectedProjectId)
  const uploadAttachment = useUploadKanbanAttachment(companyId, selectedProjectId)
  const deleteAttachment = useDeleteKanbanAttachment(companyId, selectedProjectId)
  const addComment = useAddKanbanComment(companyId, selectedProjectId)
  const linkTicket = useLinkTicket(companyId, selectedProjectId)
  const unlinkTicket = useUnlinkTicket(companyId, selectedProjectId)
  const linkStory = useLinkStory(companyId, selectedProjectId)
  const unlinkStory = useUnlinkStory(companyId, selectedProjectId)
  const addExternalSource = useAddExternalSource(companyId, selectedProjectId)
  const removeExternalSource = useRemoveExternalSource(companyId, selectedProjectId)

  const [title, setTitle] = useState('')
  const [descriptionHtml, setDescriptionHtml] = useState('')
  const [type, setType] = useState<KanbanCardType>('Feature')
  const [priority, setPriority] = useState<KanbanPriority>('Normal')
  const [assignee, setAssignee] = useState('')
  const [columnId, setColumnId] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [tagInput, setTagInput] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [commentHtml, setCommentHtml] = useState('')
  const [commentKey, setCommentKey] = useState(0)
  const [uploadProgress, setUploadProgress] = useState<number | null>(null)
  const [attachmentError, setAttachmentError] = useState<string | null>(null)
  const attachmentInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (detail?.card) {
      setTitle(detail.card.title)
      setDescriptionHtml(detail.card.descriptionHtml ?? '')
      setType(detail.card.type)
      setPriority(detail.card.priority)
      setAssignee(detail.card.assignedToUserId ?? '')
      setColumnId(detail.card.columnId)
      setTags([...detail.card.tags])
    }
  }, [detail?.card?.id])  // eslint-disable-line react-hooks/exhaustive-deps

  const userNamesById = useMemo(() => {
    const map = new Map<string, string>()
    members?.forEach((m) => map.set(m.id, m.displayName || m.email))
    return map
  }, [members])

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (!detail) {
    return (
      <div className="text-center py-16">
        <p className="text-muted-foreground">Story not found.</p>
        {fromTicket ? (
          <Link
            to="/tickets/$ticketId"
            params={{ ticketId: fromTicket }}
            className="mt-4 inline-block text-sm text-primary hover:underline"
          >
            Back to ticket
          </Link>
        ) : (
          <Link to="/kanban" className="mt-4 inline-block text-sm text-primary hover:underline">
            {backLabel}
          </Link>
        )}
      </div>
    )
  }

  const card = detail.card

  const saveField = (patch: Record<string, unknown>) => {
    if (!canEdit) return
    updateCard.mutate({ cardId: card.id, data: patch })
  }

  const addTagFromInput = () => {
    const t = tagInput.trim()
    if (!t || tags.includes(t)) {
      setTagInput('')
      return
    }
    const next = [...tags, t]
    setTags(next)
    setTagInput('')
    saveField({ tags: next })
  }

  const removeTag = (t: string) => {
    const next = tags.filter((x) => x !== t)
    setTags(next)
    saveField({ tags: next })
  }

  const handleSaveDescription = () => {
    saveField({ descriptionHtml })
  }

  const handleSubmitComment = async () => {
    const trimmed = commentHtml.replace(/<p>\s*<\/p>/g, '').trim()
    if (!trimmed) return
    await addComment.mutateAsync({ cardId: card.id, bodyHtml: commentHtml })
    setCommentHtml('')
    setCommentKey((k) => k + 1)
  }

  const handleDelete = async () => {
    await deleteCard.mutateAsync(card.id)
    navigate({ to: '/kanban' })
  }

  const handleAttachmentFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setAttachmentError(null)
    for (const file of Array.from(files)) {
      const limit = maxSizeFor(file)
      if (file.size > limit) {
        setAttachmentError(`${file.name} exceeds the ${limit / (1024 * 1024)}MB limit.`)
        continue
      }
      try {
        await uploadAttachment.mutateAsync({ cardId: card.id, file, onProgress: setUploadProgress })
      } catch (e) {
        setAttachmentError(e instanceof Error ? e.message : 'Upload failed')
      } finally {
        setUploadProgress(null)
      }
    }
    if (attachmentInputRef.current) attachmentInputRef.current.value = ''
  }

  const isResolved = board?.resolvedColumnId === card.columnId

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-4 flex items-center justify-between gap-3">
        {fromTicket ? (
          <Link
            to="/tickets/$ticketId"
            params={{ ticketId: fromTicket }}
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to ticket
          </Link>
        ) : (
          <Link to="/kanban" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4" />
            {backLabel}
          </Link>
        )}
        <span className="font-mono text-sm text-muted-foreground">{formatStoryId(card.cardNumber)}</span>
      </div>

      <div className="space-y-6">
        <div className="flex items-center gap-2 flex-wrap">
          {(() => {
            const badge = getCardTypeBadge(card.type, board?.customCardTypes)
            return (
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${badge.className}`}
                style={badge.style}
              >
                {badge.label}
              </span>
            )
          })()}
          <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${priorityColors[card.priority]}`}>
            {card.priority}
          </span>
          {isResolved && (
            <span className="inline-flex items-center rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800 dark:bg-green-900/30 dark:text-green-400">
              Resolved
            </span>
          )}
          {card.externalSources.map((src, i) => {
            const meta = externalSourceMeta(src.type)
            const Icon = meta.icon
            const label = externalSourceLabel(src.type, src.url)
            const tooltip = src.authorName ? `Posted by ${src.authorName} in ${label}` : `Open in ${label}`
            return (
              <a
                key={`${src.type}-${src.messageId ?? src.url}-${i}`}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                title={tooltip}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium hover:opacity-80 transition-opacity ${meta.className}`}
              >
                <Icon className="h-3 w-3" />
                From {label}
                <ExternalLink className="h-3 w-3 opacity-60" />
              </a>
            )
          })}
        </div>

        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title !== card.title && saveField({ title })}
          disabled={!canEdit}
          className="!h-auto !text-2xl !font-bold !px-2 !py-1"
        />

        {hasPermission('Max.View') && companyId && selectedProjectId && (
          <MaxStoryInlinePanel
            companyId={companyId}
            projectId={selectedProjectId}
            cardId={card.id}
          />
        )}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="min-w-0 space-y-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium">Description</label>
                {canEdit && descriptionHtml !== (card.descriptionHtml ?? '') && (
                  <Button size="sm" variant="outline" onClick={handleSaveDescription}>
                    <Save className="mr-1.5 h-3.5 w-3.5" /> Save
                  </Button>
                )}
              </div>
              <RichTextEditor
                content={descriptionHtml}
                onChange={(html) => setDescriptionHtml(html)}
                onSubmit={handleSaveDescription}
                placeholder="Add a description..."
                onImageUpload={uploadImage}
              />
            </div>

            {(canEdit || (card.attachments?.length ?? 0) > 0) && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium">Attachments</h3>
                  {canEdit && (
                    <>
                      <input
                        ref={attachmentInputRef}
                        type="file"
                        multiple
                        className="hidden"
                        onChange={(e) => handleAttachmentFiles(e.target.files)}
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => attachmentInputRef.current?.click()}
                        disabled={uploadProgress != null}
                      >
                        <Paperclip className="mr-1.5 h-3.5 w-3.5" />
                        {uploadProgress != null ? `Uploading... ${uploadProgress}%` : 'Add file'}
                      </Button>
                    </>
                  )}
                </div>
                {attachmentError && <p className="text-xs text-destructive">{attachmentError}</p>}
                {(card.attachments?.length ?? 0) === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No files attached. Documents, images and archives up to 10MB; video up to 100MB.
                  </p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {card.attachments!.map((att) => (
                      <AttachmentItem
                        key={att.id}
                        attachment={att}
                        downloadPath={`/api/v1/companies/${companyId}/projects/${selectedProjectId}/board/cards/${card.id}/attachments/${att.id}`}
                        canDelete={canEdit}
                        onDelete={() => deleteAttachment.mutate({ cardId: card.id, attachmentId: att.id })}
                        isDeleting={deleteAttachment.isPending}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-3">
              <h3 className="text-sm font-medium">Activity</h3>
              <div className="space-y-3">
                {detail.comments.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No comments yet.</p>
                ) : (
                  detail.comments.map((c) => (
                    <CommentItem
                      key={c.id}
                      comment={c}
                      authorName={c.authorUserId ? userNamesById.get(c.authorUserId) : undefined}
                      canDelete={canEdit && c.type !== 'System'}
                      onDelete={() => deleteComment.mutate({ cardId: card.id, commentId: c.id })}
                      isDeleting={deleteComment.isPending}
                    />
                  ))
                )}
              </div>

              {canEdit && (
                <div className="space-y-2 border-t pt-3">
                  <RichTextEditor
                    key={commentKey}
                    content=""
                    onChange={(html) => setCommentHtml(html)}
                    onSubmit={handleSubmitComment}
                    placeholder="Write a comment... (Ctrl+Enter to send)"
                    onImageUpload={uploadImage}
                  />
                  <div className="flex justify-end">
                    <Button size="sm" onClick={handleSubmitComment} disabled={addComment.isPending}>
                      {addComment.isPending ? 'Posting...' : 'Comment'}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <aside className="space-y-5 rounded-lg border bg-muted/30 p-4">
            <Field label="Status">
              {canEdit ? (
                <select
                  value={card.status}
                  onChange={(e) => saveField({ status: e.target.value as KanbanStoryStatus })}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                >
                  {KANBAN_STATUS_ORDER.map((s) => (
                    <option key={s} value={s}>{statusLabels[s]}</option>
                  ))}
                </select>
              ) : (
                <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${statusColors[card.status]}`}>
                  {statusLabels[card.status]}
                </span>
              )}
            </Field>

            {/* Column only applies to on-board work (Committed/Resolved). Off-board cards
                (Unreviewed/Accepted/Archived/Obsolete) don't belong to a column. */}
            {(card.status === 'Committed' || card.status === 'Resolved') && (
              <Field label="Column">
                <select
                  value={columnId}
                  onChange={(e) => {
                    const v = e.target.value
                    setColumnId(v)
                    saveField({ columnId: v })
                  }}
                  disabled={!canEdit}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                >
                  {board?.columns.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </Field>
            )}

            <Field label="Type">
              <select
                value={type}
                onChange={(e) => {
                  const v = e.target.value as KanbanCardType
                  setType(v)
                  saveField({ type: v })
                }}
                disabled={!canEdit}
                className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
              >
                {cardTypeOptions(board?.customCardTypes).map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </Field>

            <Field label="Priority">
              <select
                value={priority}
                onChange={(e) => {
                  const v = e.target.value as KanbanPriority
                  setPriority(v)
                  saveField({ priority: v })
                }}
                disabled={!canEdit}
                className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
              >
                {priorities.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </Field>

            <Field label="Assignee">
              <select
                value={assignee}
                onChange={(e) => {
                  const v = e.target.value
                  setAssignee(v)
                  if (v === '') saveField({ clearAssignee: true })
                  else saveField({ assignedToUserId: v })
                }}
                disabled={!canEdit}
                className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value="">Unassigned</option>
                {members?.map((m) => (
                  <option key={m.id} value={m.id}>{m.displayName || m.email}</option>
                ))}
              </select>
            </Field>

            <Field label="Tags">
              <div className="space-y-1.5">
                <div className="flex flex-wrap gap-1">
                  {tags.map((t) => (
                    <span key={t} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">
                      {t}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => removeTag(t)}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                {canEdit && (
                  <Input
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault()
                        addTagFromInput()
                      }
                    }}
                    onBlur={addTagFromInput}
                    placeholder="Add tag and press Enter"
                    className="text-xs"
                  />
                )}
              </div>
            </Field>

            <LinkTicketPicker
              linkedTickets={detail.linkedTickets}
              onAdd={async (v) => {
                await linkTicket.mutateAsync({ cardId: card.id, ticketIdOrNumber: v })
              }}
              onRemove={async (ticketId) => {
                await unlinkTicket.mutateAsync({ cardId: card.id, ticketId })
              }}
              disabled={!canEdit}
            />

            <LinkStoryPicker
              linkedStories={detail.linkedStories}
              onAdd={async (v) => {
                await linkStory.mutateAsync({ cardId: card.id, cardIdOrNumber: v })
              }}
              onRemove={async (otherCardId) => {
                await unlinkStory.mutateAsync({ cardId: card.id, otherCardId })
              }}
              disabled={!canEdit}
            />

            <ExternalSourcesPicker
              externalSources={card.externalSources}
              onAdd={async (url) => {
                await addExternalSource.mutateAsync({ cardId: card.id, url })
              }}
              onRemove={async (url) => {
                await removeExternalSource.mutateAsync({ cardId: card.id, url })
              }}
              disabled={!canEdit}
            />

            {canDelete && (
              <div className="border-t pt-4">
                <Button
                  variant="destructive"
                  size="sm"
                  className="w-full"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="mr-1.5 h-4 w-4" /> Delete story
                </Button>
              </div>
            )}
          </aside>
        </div>
      </div>

      {confirmDelete && (
        <ConfirmModal
          title="Delete story?"
          message={`${formatStoryId(card.cardNumber)} will be removed. This cannot be undone.`}
          confirmLabel="Delete"
          onConfirm={handleDelete}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label className="text-xs font-medium text-muted-foreground">{label}</label>
      {children}
    </div>
  )
}

/** Icon for a file we can't preview. Broad buckets only — enough to tell a zip from a doc. */
function fileIconFor(contentType: string, fileName: string): LucideIcon {
  if (contentType.startsWith('audio/')) return FileAudio
  if (contentType === 'application/zip' || contentType === 'application/x-zip-compressed') return FileArchive
  if (contentType === 'application/json' || contentType.endsWith('/xml') || /\.(json|xml|ya?ml)$/i.test(fileName)) return FileCode
  if (contentType.startsWith('text/') || contentType === 'application/pdf') return FileText
  return FileIcon
}

function AttachmentItem({
  attachment,
  downloadPath,
  canDelete,
  onDelete,
  isDeleting,
}: {
  attachment: KanbanAttachmentResponse
  downloadPath: string
  canDelete?: boolean
  onDelete?: () => void
  isDeleting?: boolean
}) {
  const [confirming, setConfirming] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState(false)

  const video = isVideo(attachment.contentType)
  const image = isImage(attachment.contentType)
  const Icon = fileIconFor(attachment.contentType, attachment.fileName)

  // Always pull through the API rather than the presigned URL — it stamps the real filename
  // via Content-Disposition, so documents save as "notes.json" instead of their storage key.
  const handleDownload = async () => {
    setDownloading(true)
    setDownloadError(false)
    try {
      const blob = await api.downloadBlob(downloadPath)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = attachment.fileName
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      setDownloadError(true)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="group min-w-0 overflow-hidden rounded-md border bg-background">
      {video && attachment.url ? (
        <video controls preload="metadata" src={attachment.url} className="aspect-video w-full bg-black" />
      ) : image && attachment.url ? (
        <img src={attachment.url} alt={attachment.fileName} className="aspect-video w-full bg-muted object-contain" />
      ) : (
        <div className="flex aspect-video w-full items-center justify-center bg-muted">
          <Icon className="h-8 w-8 text-muted-foreground" />
        </div>
      )}
      <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
        <span className="min-w-0 truncate font-medium text-foreground" title={attachment.fileName}>
          {attachment.fileName}
        </span>
        <span className="shrink-0">{formatFileSize(attachment.sizeBytes)}</span>
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={handleDownload}
            disabled={downloading}
            className="rounded p-1 hover:bg-accent disabled:opacity-50"
            title={downloadError ? 'Download failed — try again' : `Download ${attachment.fileName}`}
          >
            {downloading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className={`h-3.5 w-3.5 ${downloadError ? 'text-destructive' : ''}`} />
            )}
          </button>
          {canDelete && (
            !confirming ? (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="rounded p-1 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive"
                title="Delete attachment"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            ) : (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => { onDelete?.(); setConfirming(false) }}
                  disabled={isDeleting}
                  className="rounded px-2 py-0.5 text-xs text-destructive hover:bg-destructive/10 disabled:opacity-50"
                >
                  {isDeleting ? 'Deleting...' : 'Delete'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="rounded px-2 py-0.5 text-xs hover:bg-accent"
                >
                  Cancel
                </button>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  )
}

function CommentItem({
  comment,
  authorName,
  canDelete,
  onDelete,
  isDeleting,
}: {
  comment: KanbanCardCommentResponse
  authorName?: string
  canDelete?: boolean
  onDelete?: () => void
  isDeleting?: boolean
}) {
  const [confirming, setConfirming] = useState(false)
  const isSystem = comment.type === 'System'
  const date = new Date(comment.createdOnDateTime).toLocaleString()

  return (
    <div className={`group min-w-0 overflow-hidden rounded-md border px-3 py-2 text-sm ${isSystem ? 'bg-muted/30 italic' : 'bg-background'}`}>
      <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
        <span className="font-medium">
          {isSystem ? 'System' : authorName ?? 'Someone'}
        </span>
        <span>{date}</span>
        {canDelete && (
          <div className="ml-auto">
            {!confirming ? (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="rounded p-1 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive"
                title="Delete comment"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            ) : (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => { onDelete?.(); setConfirming(false) }}
                  disabled={isDeleting}
                  className="rounded px-2 py-0.5 text-xs text-destructive hover:bg-destructive/10 disabled:opacity-50"
                >
                  {isDeleting ? 'Deleting...' : 'Delete'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="rounded px-2 py-0.5 text-xs hover:bg-accent"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <HtmlContent
        className="prose prose-sm max-w-none dark:prose-invert break-words [overflow-wrap:anywhere]"
        html={comment.bodyHtml}
      />
    </div>
  )
}
