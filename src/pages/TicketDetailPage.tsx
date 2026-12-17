import { useState, useEffect, useRef, useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useParams, Link } from '@tanstack/react-router'
import { ArrowLeft, Loader2, Send, StickyNote, CheckCircle, RotateCcw, XCircle, MessageSquare, AlertCircle, RefreshCw, Check, Clock, UserCircle, Link2, GitMerge, Plus, Tag, X, Paperclip, FileIcon, Pin, PinOff, Sparkles, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { ConfirmModal } from '@/components/ui/ConfirmModal'
import { RichTextEditor } from '@/components/ui/RichTextEditor'
import { HtmlContent } from '@/components/ui/HtmlContent'
import { ViaTokenLabel } from '@/components/ui/ViaTokenLabel'
import { useCurrentUser } from '@/hooks/useCurrentUser'
import { usePermissions } from '@/hooks/usePermissions'
import { useTranslation } from 'react-i18next'
import { api } from '@/lib/api'
import { maxSizeFor, SIZE_LIMIT_SUMMARY } from '@/lib/attachments'
import { copyToClipboard } from '@/lib/utils'
import type { UserResponse, TicketSummaryResponse } from '@/types/api'
import { LinkedStoriesSection } from '@/components/Kanban/LinkedStoriesSection'
import { MaxInlinePanel } from '@/components/Max/MaxInlinePanel'
import { useTicketMax, useReenrichTicket } from '@/hooks/useMax'

interface TicketResponse {
  id: string
  companyId: string
  projectId: string
  ticketNumber: number
  subject: string
  status: 'Open' | 'Pending' | 'Resolved' | 'Closed' | 'Merged' | 'Abandoned'
  priority: 'Low' | 'Normal' | 'High' | 'Urgent'
  assignedToUserId?: string
  customerName?: string
  customerEmail?: string
  tags: string[]
  linkedTicketIds: string[]
  mergedIntoTicketId?: string
  creationSource?: 'Manual' | 'IntakeManual' | 'IntakeAutoRule' | 'DirectApi'
  isPreserved?: boolean
  createdOnDateTime: number
  updatedOnDateTime: number
}

interface TicketMessageResponse {
  id: string
  ticketId: string
  body: string
  bodyHtml?: string
  isInternalNote: boolean
  authorUserId?: string
  authorName?: string
  authorEmail?: string
  viaTokenName?: string
  source: 'Customer' | 'Agent' | 'System'
  sendStatus: 'NotApplicable' | 'Pending' | 'Sent' | 'Failed'
  sendError?: string
  sentOnDateTime: number
  createdOnDateTime: number
  attachments?: { id: string; fileName: string; contentType: string; sizeBytes: number; url?: string }[]
}

interface TicketDetailData {
  ticket: TicketResponse
  messages: TicketMessageResponse[]
  linkedTickets: TicketSummaryResponse[]
}

/** Split HTML content into new content and quoted reply content */
function splitQuotedHtml(html: string): { newContent: string; quotedContent: string | null } {
  // Strategy 0: Samsung/Android Mail — a "Sent from my ..." composer signature followed by
  // the previous message inlined with NO quote wrapper. Everything after the signature is
  // quoted history; only split when real quote markers follow so a bare signature doesn't fold.
  const sigMatch = html.match(/^([\s\S]*?)(<div[^>]*id="composer_signature"[\s\S]*)$/i)
  if (
    sigMatch &&
    sigMatch[1].length > 0 &&
    /<blockquote|gmail_quote|divRplyFwdMsg|-{3,}\s*Original message|On\s[^<]{10,300}\swrote:|From:\s/i.test(sigMatch[2])
  ) {
    return { newContent: sigMatch[1], quotedContent: sigMatch[2] }
  }

  // Strategy 1: Known wrapper classes/IDs — try all patterns, pick earliest split
  const wrapperPatterns = [
    /^([\s\S]*?)(<div\s+id="appendonsend"[\s\S]*)$/i,           // Outlook appendonsend
    /^([\s\S]*?)(<hr[^>]*style="[^"]*display:\s*inline-block[\s\S]*)$/i, // Outlook horizontal rule
    /^([\s\S]*?)(<div\s+id="divRplyFwdMsg"[\s\S]*)$/i,          // Outlook divRplyFwdMsg
    /^([\s\S]*?)(<div\s+class="[^"]*(?:gmail_quote|x_gmail_quote)[^"]*"[\s\S]*)$/i, // Gmail
    /^([\s\S]*?)(<div\s+class="[^"]*yahoo_quoted[^"]*"[\s\S]*)$/i, // Yahoo
  ]
  let bestMatch: { newContent: string; quotedContent: string } | null = null
  for (const pattern of wrapperPatterns) {
    const match = html.match(pattern)
    if (match && match[1].length > 0 && (!bestMatch || match[1].length < bestMatch.newContent.length)) {
      bestMatch = { newContent: match[1], quotedContent: match[2] }
    }
  }
  if (bestMatch) return bestMatch

  // Strategy 2: Find "On ... wrote:" in the raw HTML text and split there
  // Search for the pattern, allowing HTML tags before "On"
  const onWroteIdx = html.search(/(?:>|^)\s*On\s[^<]{10,300}\swrote:/i)
  if (onWroteIdx > 0) {
    // Find the start of the containing element (back up to the nearest < before this point)
    let splitIdx = onWroteIdx
    const tagStart = html.lastIndexOf('<', onWroteIdx)
    if (tagStart >= 0 && tagStart > onWroteIdx - 50) splitIdx = tagStart
    return { newContent: html.slice(0, splitIdx), quotedContent: html.slice(splitIdx) }
  }

  // Strategy 2.5: "-------- Original message --------" separator (Samsung/Android)
  const origMsgIdx = html.search(/-{3,}\s*Original message\s*-{3,}/i)
  if (origMsgIdx > 0) {
    let splitIdx = origMsgIdx
    const tagStart = html.lastIndexOf('<', origMsgIdx)
    if (tagStart >= 0 && tagStart > origMsgIdx - 50) splitIdx = tagStart
    return { newContent: html.slice(0, splitIdx), quotedContent: html.slice(splitIdx) }
  }

  // Strategy 3: Blockquote (last resort — very common)
  const blockquoteIdx = html.search(/<blockquote/i)
  if (blockquoteIdx > 0) {
    // Back up to include any "On ... wrote:" text before the blockquote
    const beforeBlockquote = html.slice(0, blockquoteIdx)
    const onWroteBefore = beforeBlockquote.search(/On\s[^<]{10,300}\swrote:\s*$/i)
    const splitAt = onWroteBefore > 0 ? onWroteBefore : blockquoteIdx
    return { newContent: html.slice(0, splitAt), quotedContent: html.slice(splitAt) }
  }

  return { newContent: html, quotedContent: null }
}

/** Split plain text content into new content and quoted reply content */
function splitQuotedText(text: string): { newContent: string; quotedContent: string | null } {
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim()

    // "On <date> <name> wrote:" — single line
    if (/^On .+ wrote:\s*$/i.test(trimmed))
      return { newContent: lines.slice(0, i).join('\n').trimEnd(), quotedContent: lines.slice(i).join('\n') }

    // Multi-line: "On <date> <name>" on one line, "wrote:" on the next
    if (/^On .+/i.test(trimmed) && i + 1 < lines.length && /^\s*wrote:\s*$/i.test(lines[i + 1]))
      return { newContent: lines.slice(0, i).join('\n').trimEnd(), quotedContent: lines.slice(i).join('\n') }

    // Forwarded / Original message — dash count varies by client (Gmail 10, Samsung 8)
    if (/^-{3,}\s*(Forwarded message|Original message)/i.test(trimmed))
      return { newContent: lines.slice(0, i).join('\n').trimEnd(), quotedContent: lines.slice(i).join('\n') }

    // "From: user@example.com" (Outlook forwards) — not on first line
    if (/^From:\s+.+@.+/i.test(trimmed) && i > 0)
      return { newContent: lines.slice(0, i).join('\n').trimEnd(), quotedContent: lines.slice(i).join('\n') }
  }
  // Lines starting with > (quoted text)
  const firstQuoteLine = lines.findIndex(l => l.trimStart().startsWith('>'))
  if (firstQuoteLine > 0) {
    return {
      newContent: lines.slice(0, firstQuoteLine).join('\n').trimEnd(),
      quotedContent: lines.slice(firstQuoteLine).join('\n'),
    }
  }
  return { newContent: text, quotedContent: null }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// Convert plain-text from Max into TipTap-friendly HTML. Paragraph breaks come
// from blank lines (\n\n+); single newlines within a paragraph become <br>.
// Between content paragraphs we insert a real empty paragraph — that's the
// blank line, both in the editor structure and in the resulting plain text.
function plainTextToHtml(text: string): string {
  if (!text.trim()) return ''
  const paragraphs = text.split(/\n\s*\n+/).filter((p) => p.length > 0)
  return paragraphs
    .map((p) => `<p>${p.split('\n').map(escapeHtml).join('<br>')}</p>`)
    .join('<p></p>')
}

const statusColors: Record<string, string> = {
  Open: 'bg-blue-100 text-blue-800',
  Pending: 'bg-yellow-100 text-yellow-800',
  Resolved: 'bg-green-100 text-green-800',
  Closed: 'bg-gray-100 text-gray-800',
  Merged: 'bg-purple-100 text-purple-800',
  Abandoned: 'bg-slate-100 text-slate-800',
}

const statusDescKeys: Record<string, string> = {
  Open: 'ticketDetail.statusDescOpen',
  Pending: 'ticketDetail.statusDescPending',
  Resolved: 'ticketDetail.statusDescResolved',
  Closed: 'ticketDetail.statusDescClosed',
  Merged: 'ticketDetail.statusDescMerged',
  Abandoned: 'ticketDetail.statusDescAbandoned',
}

const priorityColors: Record<string, string> = {
  Low: 'bg-gray-100 text-gray-700',
  Normal: 'bg-blue-50 text-blue-700',
  High: 'bg-orange-100 text-orange-800',
  Urgent: 'bg-red-100 text-red-800',
}

interface CannedResponseItem {
  id: string
  title: string
  bodyHtml: string
  shortcut?: string
}

export function TicketDetailPage() {
  const { ticketId } = useParams({ from: '/tickets/$ticketId' })
  const { companyId } = useCurrentUser()
  const { hasPermission } = usePermissions()
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  const [activeViewers, setActiveViewers] = useState<{ userId: string; userDisplayName: string; avatarUrl?: string }[]>([])
  const [replyBody, setReplyBody] = useState('')
  const [replyHtml, setReplyHtml] = useState('')
  const [isInternalNote, setIsInternalNote] = useState(false)
  const [showCannedPicker, setShowCannedPicker] = useState(false)
  const [ticketIdCopied, setTicketIdCopied] = useState(false)
  const [expandedQuotes, setExpandedQuotes] = useState<Set<string>>(new Set())
  const [editorKey, setEditorKey] = useState(0)
  const [showLinkInput, setShowLinkInput] = useState(false)
  const [linkTargetId, setLinkTargetId] = useState('')
  const [showMergeInput, setShowMergeInput] = useState(false)
  const [mergeTargetId, setMergeTargetId] = useState('')
  const [showMergeConfirm, setShowMergeConfirm] = useState(false)
  const [tagInput, setTagInput] = useState('')
  const [draftStatus, setDraftStatus] = useState<'idle' | 'restored' | 'saved'>('idle')
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>({})
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const lastSavedBodyRef = useRef('')
  const draftStatusTimerRef = useRef<ReturnType<typeof setTimeout>>()
  const sendingRef = useRef(false)
  const draftSaveInFlightRef = useRef<Promise<unknown>>(Promise.resolve())
  const draftSaveAbortRef = useRef<AbortController | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['ticket', companyId, ticketId],
    queryFn: () => api.get<TicketDetailData>(`/api/v1/companies/${companyId}/tickets/${ticketId}`),
    enabled: !!companyId && !!ticketId,
    refetchOnMount: 'always',
  })

  const projectId = data?.ticket?.projectId

  // Canned responses — must be before any early returns (React hooks rules)
  const { data: cannedResponses } = useQuery({
    queryKey: ['cannedResponses', companyId, projectId],
    queryFn: () =>
      api.get<CannedResponseItem[]>(`/api/v1/companies/${companyId}/projects/${projectId}/canned-responses`),
    enabled: !!companyId && !!projectId,
  })

  // Customer lookup for linking
  const customerEmail = data?.ticket?.customerEmail
  const { data: customerData } = useQuery({
    queryKey: ['customerByEmail', companyId, customerEmail],
    queryFn: () =>
      api.get<{ totalResultCount: number; results: { id: string; externalUserId?: string }[] }>(
        `/api/v1/companies/${companyId}/customers?email=${encodeURIComponent(customerEmail!)}&page=1&resultsPerPage=1`
      ),
    enabled: !!companyId && !!customerEmail,
  })
  const customerId = customerData?.results?.[0]?.id
  const customerExternalUserId = customerData?.results?.[0]?.externalUserId

  // Draft: fetch on load
  const { data: draftData } = useQuery({
    queryKey: ['ticketDraft', companyId, ticketId],
    queryFn: () =>
      api.get<{ exists: boolean; body?: string; bodyHtml?: string; isInternalNote?: boolean; isAiDraft?: boolean }>(
        `/api/v1/companies/${companyId}/tickets/${ticketId}/draft`
      ),
    enabled: !!companyId && !!ticketId,
    staleTime: Infinity,
  })

  // Draft: restore once on load
  const draftRestoredRef = useRef(false)
  useEffect(() => {
    if (draftData?.exists && !draftRestoredRef.current) {
      draftRestoredRef.current = true
      setReplyBody(draftData.body ?? '')
      setReplyHtml(draftData.bodyHtml ?? '')
      setIsInternalNote(draftData.isInternalNote ?? false)
      setIsAiDraft(draftData.isAiDraft ?? false)
      // If the restored draft was last saved as an AI draft, snapshot the body
      // so the next edit can detect divergence and clear the pill.
      if (draftData.isAiDraft && draftData.body) {
        setAiDraftSnapshot(draftData.body)
      }
      lastSavedBodyRef.current = draftData.body ?? ''
      setEditorKey((k) => k + 1)
      setDraftStatus('restored')
      draftStatusTimerRef.current = setTimeout(() => setDraftStatus('idle'), 3000)
    }
  }, [draftData])

  // Max draft: prefill the reply composer with Max's drafted reply when there is
  // no saved user draft. The pill stays only while the composer holds the
  // unedited AI text; any divergence clears it. We snapshot the original Max
  // text so we can detect divergence even after the editor remounts.
  const { data: maxData } = useTicketMax(companyId, ticketId)
  const reenrich = useReenrichTicket(companyId, ticketId)
  const aiPrefillRef = useRef(false)
  const [isAiDraft, setIsAiDraft] = useState(false)
  const [aiDraftSnapshot, setAiDraftSnapshot] = useState<string | null>(null)

  const draftToEditor = (draftText: string) => {
    setReplyBody(draftText)
    setReplyHtml(plainTextToHtml(draftText))
    setEditorKey((k) => k + 1)
    setIsAiDraft(true)
    setAiDraftSnapshot(draftText)
  }

  const handleRegenerateWithMax = () => {
    reenrich.mutate(undefined, {
      onSuccess: (enrichment) => {
        if (enrichment.suggestedDraft) {
          draftToEditor(enrichment.suggestedDraft)
        }
      },
    })
  }

  useEffect(() => {
    if (aiPrefillRef.current) return
    if (!draftData || !maxData) return
    if (draftData.exists) {
      // User has a saved draft — respect it.
      aiPrefillRef.current = true
      return
    }
    // If Max is still processing, wait — the polling in useTicketMax will fire
    // this effect again once enrichment completes and tasks land.
    if (maxData.enrichment?.status === 'processing') return
    const draftReplyTask = maxData.tasks.find((t) => t.type === 'draft_reply' && t.status === 'pending')
    const draftText = draftReplyTask?.details.draft
    if (!draftText) return
    if (replyBody.trim() !== '') {
      // User started typing before Max's draft arrived — don't overwrite.
      aiPrefillRef.current = true
      return
    }
    aiPrefillRef.current = true
    draftToEditor(draftText)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftData, maxData])

  // Clear the AI badge when the composer diverges from Max's original text,
  // or when the user empties the composer entirely. If they touched it, it's
  // theirs now — the pill should go away without requiring a manual dismiss.
  useEffect(() => {
    if (!isAiDraft) return
    if (replyBody.trim() === '') {
      setIsAiDraft(false)
      setAiDraftSnapshot(null)
      return
    }
    if (aiDraftSnapshot != null && replyBody !== aiDraftSnapshot) {
      setIsAiDraft(false)
      setAiDraftSnapshot(null)
    }
  }, [replyBody, isAiDraft, aiDraftSnapshot])

  // Draft: auto-save every 5 seconds
  const showDraftSaved = useCallback(() => {
    setDraftStatus('saved')
    clearTimeout(draftStatusTimerRef.current)
    draftStatusTimerRef.current = setTimeout(() => setDraftStatus('idle'), 2000)
  }, [])

  useEffect(() => {
    if (!companyId || !ticketId) return
    const interval = setInterval(() => {
      if (sendingRef.current) return
      const body = replyBody.trim()
      if (!body || body === lastSavedBodyRef.current) return
      lastSavedBodyRef.current = body
      const controller = new AbortController()
      draftSaveAbortRef.current = controller
      draftSaveInFlightRef.current = api
        .put(`/api/v1/companies/${companyId}/tickets/${ticketId}/draft`, {
          body: replyBody,
          bodyHtml: replyHtml || undefined,
          isInternalNote,
          isAiDraft,
        }, { signal: controller.signal })
        .then(() => { if (!controller.signal.aborted) showDraftSaved() })
        .catch(() => {})
    }, 5000)
    return () => clearInterval(interval)
  }, [companyId, ticketId, replyBody, replyHtml, isInternalNote, isAiDraft, showDraftSaved])

  // Draft: cleanup timer on unmount
  useEffect(() => {
    return () => clearTimeout(draftStatusTimerRef.current)
  }, [])

  // Collision detection - heartbeat
  useEffect(() => {
    if (!companyId || !ticketId) return

    const sendHeartbeat = async () => {
      try {
        const viewers = await api.post<{ userId: string; userDisplayName: string; avatarUrl?: string }[]>(
          `/api/v1/companies/${companyId}/tickets/${ticketId}/heartbeat`
        )
        setActiveViewers(viewers)
      } catch { /* ignore */ }
    }

    sendHeartbeat() // immediate
    const interval = setInterval(sendHeartbeat, 15000)
    return () => clearInterval(interval)
  }, [companyId, ticketId])

  const deleteDraft = useCallback(async () => {
    if (!companyId || !ticketId) return
    lastSavedBodyRef.current = ''
    queryClient.removeQueries({ queryKey: ['ticketDraft', companyId, ticketId] })
    try { await draftSaveInFlightRef.current } catch { /* ignore */ }
    api.delete(`/api/v1/companies/${companyId}/tickets/${ticketId}/draft`).catch(() => {})
  }, [companyId, ticketId, queryClient])

  const addMessage = useMutation({
    onMutate: () => {
      sendingRef.current = true
      draftSaveAbortRef.current?.abort()
    },
    onSettled: () => { sendingRef.current = false },
    mutationFn: async (body: { body: string; bodyHtml?: string; isInternalNote: boolean }) => {
      const hasPendingAttachments = pendingFiles.length > 0
      const msg = await api.post<TicketMessageResponse>(
        `/api/v1/companies/${companyId}/tickets/${ticketId}/messages`,
        { ...body, hasPendingAttachments }
      )

      // Upload pending files as attachments, then trigger send
      if (hasPendingAttachments) {
        setUploading(true)
        try {
          for (const file of pendingFiles) {
            try {
              setUploadProgress((prev) => ({ ...prev, [file.name]: 0 }))
              await api.upload(
                `/api/v1/companies/${companyId}/tickets/${ticketId}/messages/${msg.id}/attachments`,
                file,
                (percent) => setUploadProgress((prev) => ({ ...prev, [file.name]: percent }))
              )
            } catch (err) {
              console.error('Failed to upload attachment:', file.name, err)
            }
          }
          // All attachments uploaded — trigger the email send (internal notes are never emailed)
          if (!body.isInternalNote) {
            await api.post(`/api/v1/companies/${companyId}/tickets/${ticketId}/messages/${msg.id}/send`)
          }
        } finally {
          setUploading(false)
          setUploadProgress({})
        }
      }

      return msg
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ticket', companyId, ticketId] })
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      queryClient.invalidateQueries({ queryKey: ['ticketBadgeCount'] })
      setReplyBody('')
      setReplyHtml('')
      setPendingFiles([])
      setEditorKey((k) => k + 1)
      deleteDraft()
      setDraftStatus('idle')
      // Poll for send status update (email sends in background on the server)
      const pollSendStatus = () => {
        let attempts = 0
        const interval = setInterval(() => {
          attempts++
          queryClient.invalidateQueries({ queryKey: ['ticket', companyId, ticketId] })
          if (attempts >= 10) clearInterval(interval) // stop after ~30s
        }, 3000)
      }
      pollSendStatus()
    },
  })

  const updateStatus = useMutation({
    mutationFn: (status: string) =>
      api.patch(`/api/v1/companies/${companyId}/tickets/${ticketId}/status`, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ticket', companyId, ticketId] })
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      queryClient.invalidateQueries({ queryKey: ['ticketStats'] })
      queryClient.invalidateQueries({ queryKey: ['ticketBadgeCount'] })
    },
  })

  const retryMessage = useMutation({
    mutationFn: (messageId: string) =>
      api.post(`/api/v1/companies/${companyId}/tickets/${ticketId}/messages/${messageId}/retry`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ticket', companyId, ticketId] })
    },
  })

  // Fetch company members for assignment dropdown
  const { data: companyMembers } = useQuery({
    queryKey: ['companyMembers', companyId],
    queryFn: () => api.get<UserResponse[]>(`/api/v1/users/company/${companyId}`),
    enabled: !!companyId,
  })

  const updatePriority = useMutation({
    mutationFn: (priority: string) =>
      api.patch(`/api/v1/companies/${companyId}/tickets/${ticketId}/priority`, { priority }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ticket', companyId, ticketId] })
    },
  })

  const assignTicket = useMutation({
    mutationFn: (userId: string | null) =>
      api.patch(`/api/v1/companies/${companyId}/tickets/${ticketId}/assign`, { userId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ticket', companyId, ticketId] })
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
    },
  })

  const updatePreserve = useMutation({
    mutationFn: (isPreserved: boolean) =>
      api.patch(`/api/v1/companies/${companyId}/tickets/${ticketId}/preserve`, { isPreserved }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ticket', companyId, ticketId] })
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
    },
  })

  const updateTags = useMutation({
    mutationFn: (tags: string[]) =>
      api.patch(`/api/v1/companies/${companyId}/tickets/${ticketId}/tags`, { tags }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ticket', companyId, ticketId] })
    },
  })

  const addTag = () => {
    const tag = tagInput.trim()
    if (tag && !data?.ticket?.tags?.includes(tag)) {
      updateTags.mutate([...(data?.ticket?.tags ?? []), tag])
      setTagInput('')
    }
  }

  const removeTag = (tag: string) => {
    updateTags.mutate((data?.ticket?.tags ?? []).filter((t) => t !== tag))
  }

  const linkTicket = useMutation({
    mutationFn: (targetTicketId: string) =>
      api.post(`/api/v1/companies/${companyId}/tickets/${ticketId}/link`, { targetTicketId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ticket', companyId, ticketId] })
      setLinkTargetId('')
      setShowLinkInput(false)
    },
  })

  const unlinkTicket = useMutation({
    mutationFn: (targetTicketId: string) =>
      api.post(`/api/v1/companies/${companyId}/tickets/${ticketId}/unlink`, { targetTicketId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ticket', companyId, ticketId] })
    },
  })

  const mergeTicket = useMutation({
    mutationFn: (targetTicketId: string) =>
      api.post(`/api/v1/companies/${companyId}/tickets/${ticketId}/merge`, { targetTicketId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ticket', companyId, ticketId] })
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      queryClient.invalidateQueries({ queryKey: ['ticketStats'] })
      setMergeTargetId('')
      setShowMergeInput(false)
      setShowMergeConfirm(false)
    },
  })

  const handleSendReply = (e: React.FormEvent) => {
    e.preventDefault()
    if (!replyBody.trim()) return
    addMessage.mutate({ body: replyBody, bodyHtml: replyHtml || undefined, isInternalNote })
  }

  const formatDate = (ts: number) => {
    if (!ts) return ''
    return new Date(ts).toLocaleString(undefined, {
      month: 'short', day: 'numeric', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    })
  }

  const statusI18n: Record<string, string> = {
    Open: 'tickets.statusOpen',
    Pending: 'tickets.statusPending',
    Resolved: 'tickets.statusResolved',
    Closed: 'tickets.statusClosed',
    Merged: 'tickets.statusMerged',
  }

  // priorityI18n removed — priority is now an editable dropdown

  if (isLoading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (!data) {
    return (
      <div className="py-12 text-center text-muted-foreground">
        {t('ticketDetail.ticketNotFound')}
      </div>
    )
  }

  const { ticket, messages, linkedTickets = [] } = data

  const insertCannedResponse = (item: CannedResponseItem) => {
    setReplyHtml(item.bodyHtml)
    setReplyBody(item.bodyHtml.replace(/<[^>]+>/g, ''))
    setEditorKey((k) => k + 1) // force re-render with new content
    setShowCannedPicker(false)
    // Track usage
    api.post(`/api/v1/companies/${companyId}/projects/${projectId}/canned-responses/${item.id}/use`).catch(() => {})
  }

  return (
    <>
      {/* Merged banner */}
      {ticket.mergedIntoTicketId && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-purple-200 bg-purple-50 px-4 py-3 text-sm text-purple-800 dark:border-purple-900 dark:bg-purple-900/20 dark:text-purple-300">
          <GitMerge className="h-4 w-4 shrink-0" />
          <span>
            This ticket was merged into{' '}
            <Link
              to="/tickets/$ticketId"
              params={{ ticketId: ticket.mergedIntoTicketId }}
              className="font-medium underline hover:no-underline"
            >
              {ticket.mergedIntoTicketId}
            </Link>
          </span>
        </div>
      )}

      {/* Merge confirmation modal */}
      {showMergeConfirm && (
        <ConfirmModal
          title="Merge Ticket"
          message={`This will merge this ticket into ${mergeTargetId}. All messages will be moved and this ticket will be closed. This action cannot be undone.`}
          confirmLabel="Merge"
          cancelLabel="Cancel"
          destructive
          onConfirm={() => mergeTicket.mutate(mergeTargetId)}
          onCancel={() => setShowMergeConfirm(false)}
        />
      )}

      {/* Header */}
      <div className="mb-6">
        <button onClick={() => window.history.back()} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-4">
          <ArrowLeft className="h-4 w-4" />
          {t('ticketDetail.backToTickets')}
        </button>

        <div className="flex flex-col items-start gap-4 lg:flex-row lg:justify-between">
          <div className="min-w-0 w-full lg:flex-1">
            <button
              onClick={() => { copyToClipboard(String(ticket.ticketNumber)); setTicketIdCopied(true); setTimeout(() => setTicketIdCopied(false), 2000) }}
              className="text-xs font-medium text-muted-foreground uppercase tracking-wide hover:text-foreground cursor-pointer"
            >
              {ticketIdCopied ? 'Copied!' : `Ticket #${ticket.ticketNumber}`}
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-2xl font-bold tracking-tight break-words min-w-0">{ticket.subject}</h2>
              {activeViewers.length > 0 && (
                <div className="flex items-center gap-1 ml-2">
                  {activeViewers.map((v) => (
                    <div
                      key={v.userId}
                      className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground"
                      title={`${v.userDisplayName} is viewing this ticket`}
                    >
                      {v.userDisplayName.charAt(0).toUpperCase()}
                    </div>
                  ))}
                  <span className="text-xs text-muted-foreground ml-1">
                    {activeViewers.length === 1 ? 'also viewing' : `${activeViewers.length} others viewing`}
                  </span>
                </div>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium cursor-help ${statusColors[ticket.status] ?? ''}`}
                title={t(statusDescKeys[ticket.status] ?? '')}
              >
                {t(statusI18n[ticket.status] ?? ticket.status)}
              </span>
              {ticket.status === 'Pending' && ticket.updatedOnDateTime > 0 &&
                (Date.now() - ticket.updatedOnDateTime) > 5 * 24 * 60 * 60 * 1000 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-medium text-orange-800 dark:bg-orange-900/30 dark:text-orange-400">
                  <Clock className="h-3 w-3" /> {t('ticketDetail.staleNoReply', { days: Math.floor((Date.now() - ticket.updatedOnDateTime) / (24 * 60 * 60 * 1000)) })}
                </span>
              )}
              <select
                value={ticket.priority}
                onChange={(e) => updatePriority.mutate(e.target.value)}
                disabled={updatePriority.isPending}
                className={`appearance-none rounded-full px-2.5 py-0.5 text-xs font-medium cursor-pointer border-0 ${priorityColors[ticket.priority] ?? ''}`}
              >
                <option value="Low">Low</option>
                <option value="Normal">Normal</option>
                <option value="High">High</option>
                <option value="Urgent">Urgent</option>
              </select>
              {ticket.customerEmail && (
                <span className="text-sm text-muted-foreground">
                  {t('ticketDetail.customer')}:{' '}
                  {customerId ? (
                    <Link to="/customers/$customerId" params={{ customerId }} search={{ fromTicket: ticketId }} className="text-primary hover:underline">
                      {ticket.customerName ? `${ticket.customerName} (${ticket.customerEmail})` : ticket.customerEmail}
                    </Link>
                  ) : (
                    <>{ticket.customerName ? `${ticket.customerName} (${ticket.customerEmail})` : ticket.customerEmail}</>
                  )}
                  {customerExternalUserId && (
                    <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
                      {t('ticketDetail.externalUserId', 'User ID')}: {customerExternalUserId}
                    </span>
                  )}
                </span>
              )}
            </div>
          </div>

          {/* Assignment + Status actions */}
          <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto lg:shrink-0">
            {/* Assignment dropdown */}
            {hasPermission('Tickets.Assign') && (
              <div className="flex min-w-0 items-center gap-2">
                <UserCircle className="h-4 w-4 shrink-0 text-muted-foreground" />
                <select
                  value={ticket.assignedToUserId ?? ''}
                  onChange={(e) => assignTicket.mutate(e.target.value || null)}
                  disabled={assignTicket.isPending}
                  className="h-8 min-w-0 max-w-full rounded-md border border-input bg-background px-2 py-1 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">{t('tickets.unassigned')}</option>
                  {companyMembers?.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.displayName || member.email}
                    </option>
                  ))}
                </select>
              </div>
            )}

          <div className="flex flex-wrap gap-2">
            {hasPermission('Tickets.Edit') && (ticket.status === 'Open' || ticket.status === 'Pending') && (
              <Button
                size="sm"
                variant={ticket.isPreserved ? 'default' : 'outline'}
                onClick={() => updatePreserve.mutate(!ticket.isPreserved)}
                disabled={updatePreserve.isPending}
                title={
                  ticket.isPreserved
                    ? 'This ticket is preserved and will not be auto-archived for inactivity. Click to remove preservation.'
                    : 'Preserve this ticket so it stays open indefinitely. It will not be auto-archived after the stale-ticket threshold.'
                }
              >
                {ticket.isPreserved ? (
                  <><Pin className="mr-1.5 h-3.5 w-3.5 fill-current" /> Preserved</>
                ) : (
                  <><PinOff className="mr-1.5 h-3.5 w-3.5" /> Preserve</>
                )}
              </Button>
            )}
            {hasPermission('Tickets.Edit') && (ticket.status === 'Open' || ticket.status === 'Pending') && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => updateStatus.mutate('Resolved')}
                  disabled={updateStatus.isPending}
                >
                  <CheckCircle className="mr-1.5 h-3.5 w-3.5" />
                  {t('ticketDetail.markResolved')}
                </Button>
                {hasPermission('Tickets.Merge') && (
                  !showMergeInput ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setShowMergeInput(true)}
                    >
                      <GitMerge className="mr-1.5 h-3.5 w-3.5" />
                      Merge
                    </Button>
                  ) : (
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={mergeTargetId}
                        onChange={(e) => setMergeTargetId(e.target.value)}
                        placeholder="Target ticket number (e.g. 6)"
                        className="h-8 w-48 rounded-md border border-input bg-background px-2 text-sm"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-red-600 border-red-300 hover:bg-red-50"
                        onClick={() => {
                          if (mergeTargetId.trim()) setShowMergeConfirm(true)
                        }}
                        disabled={!mergeTargetId.trim() || mergeTicket.isPending}
                      >
                        {mergeTicket.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                        <GitMerge className="mr-1.5 h-3.5 w-3.5" />
                        Merge
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => { setShowMergeInput(false); setMergeTargetId('') }}
                      >
                        <XCircle className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )
                )}
              </>
            )}
            {hasPermission('Tickets.Edit') && ticket.status === 'Resolved' && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => updateStatus.mutate('Open')}
                  disabled={updateStatus.isPending}
                >
                  <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                  {t('ticketDetail.reopen')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => updateStatus.mutate('Closed')}
                  disabled={updateStatus.isPending}
                >
                  <XCircle className="mr-1.5 h-3.5 w-3.5" />
                  {t('ticketDetail.close')}
                </Button>
              </>
            )}
            {hasPermission('Tickets.Edit') && (ticket.status === 'Closed' || ticket.status === 'Abandoned') && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => updateStatus.mutate('Open')}
                disabled={updateStatus.isPending}
              >
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                {t('ticketDetail.reopen')}
              </Button>
            )}
          </div>
          </div>
        </div>

        <p className="mt-1 text-xs text-muted-foreground">
          {t('ticketDetail.created')}: {formatDate(ticket.createdOnDateTime)}
          {ticket.creationSource && (
            <span className="ml-2 inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
              {ticket.creationSource === 'Manual' && 'Created manually'}
              {ticket.creationSource === 'IntakeManual' && 'From intake (approved)'}
              {ticket.creationSource === 'IntakeAutoRule' && 'From intake (auto-rule)'}
              {ticket.creationSource === 'DirectApi' && 'From API'}
            </span>
          )}
        </p>
      </div>

      {/* Max enrichment */}
      {hasPermission('Max.View') && companyId && projectId && (
        <MaxInlinePanel companyId={companyId} projectId={projectId} ticketId={ticketId} />
      )}

      {/* Tags & Linked Tickets & Linked Stories */}
      <div className="mb-6 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(300px,1fr))]">
        {/* Tags */}
        <div className="rounded-lg border bg-card p-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold mb-3">
            <Tag className="h-4 w-4" />
            Tags
            {ticket.tags?.length > 0 && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">
                {ticket.tags.length}
              </span>
            )}
          </h3>
          <div className="flex flex-wrap gap-1.5 mb-3">
            {ticket.tags?.length > 0 ? (
              ticket.tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-2.5 py-0.5 text-xs font-medium"
                >
                  {tag}
                  {hasPermission('Tickets.Edit') && (
                    <button
                      type="button"
                      onClick={() => removeTag(tag)}
                      className="ml-0.5 rounded-full hover:bg-primary/20 p-0.5 transition-colors"
                      disabled={updateTags.isPending}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))
            ) : (
              <span className="text-sm text-muted-foreground">No tags yet.</span>
            )}
          </div>
          {hasPermission('Tickets.Edit') && (
            <div className="flex gap-1">
              <Input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                placeholder="Add a tag..."
                className="h-8 text-xs max-w-xs"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); addTag() }
                }}
                disabled={updateTags.isPending}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={addTag}
                className="h-8"
                disabled={!tagInput.trim() || updateTags.isPending}
              >
                {updateTags.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
              </Button>
            </div>
          )}
        </div>

        {/* Linked Tickets */}
        <div className="rounded-lg border bg-card p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Link2 className="h-4 w-4" />
              Linked Tickets
              {ticket.linkedTicketIds?.length > 0 && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">
                  {ticket.linkedTicketIds.length}
                </span>
              )}
            </h3>
            {!showLinkInput && hasPermission('Tickets.Link') && (
              <Button size="sm" variant="outline" onClick={() => setShowLinkInput(true)}>
                <Link2 className="mr-1.5 h-3.5 w-3.5" />
                Link Ticket
              </Button>
            )}
          </div>

          {showLinkInput && (
            <div className="mb-3 flex items-center gap-2">
              <input
                type="text"
                value={linkTargetId}
                onChange={(e) => setLinkTargetId(e.target.value)}
                placeholder="Enter ticket number (e.g. 6)"
                className="h-8 flex-1 rounded-md border border-input bg-background px-2 text-sm"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && linkTargetId.trim()) {
                    linkTicket.mutate(linkTargetId.trim())
                  }
                }}
              />
              <Button
                size="sm"
                onClick={() => linkTicket.mutate(linkTargetId.trim())}
                disabled={!linkTargetId.trim() || linkTicket.isPending}
              >
                {linkTicket.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                Link
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => { setShowLinkInput(false); setLinkTargetId('') }}
              >
                <XCircle className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}

          {ticket.linkedTicketIds?.length > 0 ? (
            <ul className="divide-y overflow-hidden rounded-md border">
              {ticket.linkedTicketIds.map((linkedId) => {
                const linked = linkedTickets.find((lt) => lt.id === linkedId)
                return (
                  <li
                    key={linkedId}
                    className="group flex items-center gap-3 px-3 py-2.5 hover:bg-muted/50"
                  >
                    <Link
                      to="/tickets/$ticketId"
                      params={{ ticketId: linkedId }}
                      className="min-w-0 flex-1 hover:underline"
                    >
                      <div className="flex items-center gap-2">
                        {linked?.status && (
                          <span
                            className={`inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium ${statusColors[linked.status] ?? ''}`}
                          >
                            {linked.status}
                          </span>
                        )}
                        <span className="shrink-0 font-mono text-xs text-muted-foreground">
                          {linked ? `#${linked.ticketNumber}` : `${linkedId.slice(0, 8)}…`}
                        </span>
                        <span className="truncate text-sm">
                          {linked?.subject ?? <span className="italic text-muted-foreground">unavailable</span>}
                        </span>
                      </div>
                      {linked?.customerEmail && (
                        <div className="mt-1 truncate text-xs text-muted-foreground">
                          {linked.customerEmail}
                        </div>
                      )}
                    </Link>
                    <Link
                      to="/tickets/$ticketId"
                      params={{ ticketId: linkedId }}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 text-muted-foreground hover:text-foreground"
                      title="Open in new tab"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                    {hasPermission('Tickets.Link') && (
                      <button
                        type="button"
                        onClick={() => unlinkTicket.mutate(linkedId)}
                        className="shrink-0 text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100 disabled:opacity-50"
                        disabled={unlinkTicket.isPending}
                        title="Unlink"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No linked tickets.</p>
          )}
        </div>

        {companyId && (
          <LinkedStoriesSection
            companyId={companyId}
            projectId={ticket.projectId}
            ticketId={ticket.id}
            ticketSubject={ticket.subject}
            canEdit={hasPermission('Kanban.Edit')}
          />
        )}
      </div>

      {/* Messages */}
      <div className="space-y-4 mb-6">
        {messages.length === 0 && (
          <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            {t('ticketDetail.noMessagesYet')}
          </div>
        )}
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`rounded-lg border p-4 ${
              msg.isInternalNote
                ? 'border-yellow-200 bg-yellow-50/50 dark:border-yellow-900 dark:bg-yellow-900/10'
                : msg.source === 'Customer'
                ? 'border-blue-200 bg-blue-50/50 dark:border-blue-900 dark:bg-blue-900/10'
                : ''
            }`}
          >
            <div className="mb-2 flex items-center justify-between">
              <div className="flex min-w-0 items-center gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
                  {msg.viaTokenName ? (
                    <ViaTokenLabel tokenName={msg.viaTokenName} authorName={msg.authorName || msg.authorEmail} />
                  ) : (
                    msg.authorName || msg.authorEmail || (msg.source === 'System' ? t('ticketDetail.systemMessage') : t('ticketDetail.agent'))
                  )}
                </span>
                {msg.isInternalNote && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-yellow-100 px-2 py-0.5 text-xs font-medium text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400">
                    <StickyNote className="h-3 w-3" />
                    {t('ticketDetail.internalNoteLabel')}
                  </span>
                )}
                {msg.source === 'Customer' && (
                  <span className="inline-flex rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800 dark:bg-blue-900/30 dark:text-blue-400">
                    {t('ticketDetail.customer')}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {msg.sendStatus === 'Sent' && (
                  <span className="inline-flex items-center gap-1 text-xs text-green-600"><Check className="h-3 w-3" /> {t('ticketDetail.sent')}</span>
                )}
                {msg.sendStatus === 'Pending' && (
                  <span className="inline-flex items-center gap-1 text-xs text-yellow-600"><Loader2 className="h-3 w-3 animate-spin" /> {t('ticketDetail.sending')}</span>
                )}
                {msg.sendStatus === 'Failed' && (
                  <span className="inline-flex items-center gap-1 text-xs text-red-600">
                    <AlertCircle className="h-3 w-3" /> {t('ticketDetail.failed')}
                    <button
                      onClick={() => retryMessage.mutate(msg.id)}
                      disabled={retryMessage.isPending}
                      className="ml-1 inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-xs font-medium bg-red-100 hover:bg-red-200 text-red-700"
                      title={msg.sendError || t('ticketDetail.retrySending')}
                    >
                      <RefreshCw className="h-3 w-3" /> {t('ticketDetail.retry')}
                    </button>
                  </span>
                )}
                <span className="text-xs text-muted-foreground">{formatDate(msg.createdOnDateTime)}</span>
              </div>
            </div>
            {(() => {
              const isQuoteExpanded = expandedQuotes.has(msg.id)
              if (msg.bodyHtml) {
                const { newContent, quotedContent } = splitQuotedHtml(msg.bodyHtml)
                return (
                  <>
                    <HtmlContent className="prose prose-sm max-w-none dark:prose-invert text-sm" html={newContent} />
                    {quotedContent && (
                      <>
                        <button
                          onClick={() => setExpandedQuotes(prev => {
                            const next = new Set(prev)
                            isQuoteExpanded ? next.delete(msg.id) : next.add(msg.id)
                            return next
                          })}
                          className="mt-2 text-xs text-muted-foreground hover:text-foreground"
                        >
                          {isQuoteExpanded ? '▼ Hide quoted text' : '▶ Show quoted text'}
                        </button>
                        {isQuoteExpanded && (
                          <HtmlContent className="mt-2 border-l-2 border-muted pl-3 opacity-60 prose prose-sm max-w-none dark:prose-invert text-sm" html={quotedContent} />
                        )}
                      </>
                    )}
                  </>
                )
              }
              const { newContent, quotedContent } = splitQuotedText(msg.body)
              return (
                <>
                  <div className="text-sm whitespace-pre-wrap">{newContent}</div>
                  {quotedContent && (
                    <>
                      <button
                        onClick={() => setExpandedQuotes(prev => {
                          const next = new Set(prev)
                          isQuoteExpanded ? next.delete(msg.id) : next.add(msg.id)
                          return next
                        })}
                        className="mt-2 text-xs text-muted-foreground hover:text-foreground"
                      >
                        {isQuoteExpanded ? '▼ Hide quoted text' : '▶ Show quoted text'}
                      </button>
                      {isQuoteExpanded && (
                        <div className="mt-2 border-l-2 border-muted pl-3 opacity-60 text-sm whitespace-pre-wrap">{quotedContent}</div>
                      )}
                    </>
                  )}
                </>
              )
            })()}
            {msg.attachments && msg.attachments.length > 0 && (
              <div className="mt-3 space-y-2">
                {msg.attachments
                  .filter((att) => att.url && (att.contentType.startsWith('image/') || att.contentType.startsWith('video/')))
                  .map((att) =>
                    att.contentType.startsWith('image/') ? (
                      <img key={att.id} src={att.url} alt={att.fileName} className="max-h-80 max-w-full rounded-md border object-contain" />
                    ) : (
                      <video key={att.id} src={att.url} controls preload="metadata" className="max-h-80 w-full max-w-xl rounded-md border bg-black" />
                    )
                  )}
                <div className="flex flex-wrap gap-2">
                {msg.attachments.map((att) => (
                  <button
                    key={att.id}
                    type="button"
                    onClick={async () => {
                      try {
                        const blob = await api.downloadBlob(
                          `/api/v1/companies/${companyId}/tickets/${ticketId}/messages/${msg.id}/attachments/${att.id}`
                        )
                        const url = URL.createObjectURL(blob)
                        const a = document.createElement('a')
                        a.href = url
                        a.download = att.fileName
                        a.click()
                        URL.revokeObjectURL(url)
                      } catch (err) {
                        console.error('Download failed:', err)
                      }
                    }}
                    className="flex items-center gap-1.5 rounded-md border bg-muted/50 px-2.5 py-1.5 text-xs hover:bg-muted transition-colors"
                  >
                    <Paperclip className="h-3 w-3 text-muted-foreground" />
                    <span className="max-w-[200px] truncate">{att.fileName}</span>
                    <span className="text-muted-foreground">({formatFileSize(att.sizeBytes)})</span>
                  </button>
                ))}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>


      {/* Reply form */}
      {hasPermission('Tickets.Edit') && ticket.status !== 'Closed' && ticket.status !== 'Merged' && !ticket.mergedIntoTicketId && (
        <div className="rounded-lg border bg-card p-4">
          {/* Toggle reply vs internal note + canned responses */}
          <div className="mb-3 flex items-center justify-between">
          <div className="flex gap-1 rounded-lg bg-muted p-1 w-fit">
            <button
              type="button"
              onClick={() => setIsInternalNote(false)}
              className={`rounded-md px-3 py-1 text-sm font-medium transition-colors ${
                !isInternalNote ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground'
              }`}
            >
              <Send className="mr-1.5 inline h-3.5 w-3.5" />
              {t('ticketDetail.reply')}
            </button>
            <button
              type="button"
              onClick={() => setIsInternalNote(true)}
              className={`rounded-md px-3 py-1 text-sm font-medium transition-colors ${
                isInternalNote ? 'bg-yellow-100 text-yellow-800 shadow-sm' : 'text-muted-foreground'
              }`}
            >
              <StickyNote className="mr-1.5 inline h-3.5 w-3.5" />
              {t('ticketDetail.internalNote')}
            </button>
          </div>

          {/* Canned response picker */}
          <div className="relative">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowCannedPicker(!showCannedPicker)}
              disabled={!cannedResponses || cannedResponses.length === 0}
            >
              <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
              {t('ticketDetail.cannedResponses')}
            </Button>

            {showCannedPicker && cannedResponses && cannedResponses.length > 0 && (
              <div className="absolute right-0 top-full mt-1 z-50 w-72 rounded-lg border bg-card shadow-lg">
                <div className="max-h-64 overflow-y-auto divide-y">
                  {cannedResponses.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => insertCannedResponse(item)}
                      className="w-full px-3 py-2 text-left hover:bg-accent transition-colors"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">{item.title}</span>
                        {item.shortcut && (
                          <span className="rounded bg-muted px-1 py-0.5 text-xs font-mono text-muted-foreground">{item.shortcut}</span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground line-clamp-1" dangerouslySetInnerHTML={{ __html: item.bodyHtml }} />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          </div>

          <form onSubmit={handleSendReply}>
            <div className="mb-3 relative">
              <RichTextEditor
                key={editorKey}
                content={replyHtml}
                onChange={(html, text) => {
                  setReplyHtml(html)
                  setReplyBody(text)
                }}
                onSubmit={() => {
                  if (replyBody.trim()) {
                    addMessage.mutate({ body: replyBody, bodyHtml: replyHtml || undefined, isInternalNote })
                  }
                }}
                placeholder={isInternalNote ? t('ticketDetail.notePlaceholder') : t('ticketDetail.replyPlaceholder')}
                className={isInternalNote ? 'border-yellow-300 bg-yellow-50/50 dark:border-yellow-900 dark:bg-yellow-900/10' : ''}
              />
              {isAiDraft && (
                <span
                  className="absolute bottom-2 right-12 inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary shadow-sm border border-primary/20"
                  title={t('ticketDetail.aiDraftedTooltip', 'Drafted by Max. Click × to dismiss the badge once it\'s your own.')}
                >
                  <Sparkles className="h-2.5 w-2.5" />
                  {t('ticketDetail.aiGenerated', 'AI generated')}
                  <button
                    type="button"
                    onClick={() => setIsAiDraft(false)}
                    className="ml-0.5 inline-flex h-3 w-3 items-center justify-center rounded-full hover:bg-primary/20"
                    aria-label="Dismiss AI badge"
                    title="Dismiss"
                  >
                    <X className="h-2 w-2" />
                  </button>
                </span>
              )}
              {maxData?.enrichment && (
                <button
                  type="button"
                  onClick={handleRegenerateWithMax}
                  disabled={reenrich.isPending}
                  className="absolute bottom-2 right-2 inline-flex h-7 w-7 items-center justify-center rounded-full border border-primary/20 bg-background text-primary shadow-sm hover:bg-primary/10 disabled:opacity-50 transition-colors"
                  title={t('ticketDetail.regenerateWithMax', isAiDraft ? 'Regenerate with Max' : 'Draft with Max')}
                >
                  {reenrich.isPending
                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    : <Sparkles className="h-3.5 w-3.5" />}
                </button>
              )}
            </div>

            {/* Pending attachments */}
            {pendingFiles.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-2">
                {pendingFiles.map((file, i) => (
                  <div key={`${file.name}-${i}`} className="flex items-center gap-1.5 rounded-md border bg-muted/50 px-2.5 py-1.5 text-xs">
                    <FileIcon className="h-3 w-3 text-muted-foreground" />
                    <span className="max-w-[200px] truncate">{file.name}</span>
                    <span className="text-muted-foreground">({formatFileSize(file.size)})</span>
                    {uploadProgress[file.name] !== undefined && uploadProgress[file.name] < 100 && (
                      <span className="text-muted-foreground">{uploadProgress[file.name]}%</span>
                    )}
                    <button
                      type="button"
                      onClick={() => setPendingFiles((prev) => prev.filter((_, idx) => idx !== i))}
                      className="ml-1 text-muted-foreground hover:text-destructive"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center gap-3">
              <Button type="submit" disabled={addMessage.isPending || uploading || !replyBody.trim()} size="sm">
                {(addMessage.isPending || uploading) && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
                {isInternalNote ? t('ticketDetail.addNote') : t('ticketDetail.sendReply')}
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files || [])
                  const valid = files.filter((f) => f.size <= maxSizeFor(f))
                  if (valid.length < files.length) {
                    alert(`Some files exceed the size limit (${SIZE_LIMIT_SUMMARY}) and were not added.`)
                  }
                  setPendingFiles((prev) => [...prev, ...valid])
                  e.target.value = ''
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={addMessage.isPending || uploading}
              >
                <Paperclip className="mr-1.5 h-3.5 w-3.5" />
                {t('ticketDetail.attach', 'Attach')}
              </Button>
              {draftStatus === 'saved' && (
                <span className="text-xs text-muted-foreground animate-in fade-in duration-300">
                  {t('ticketDetail.draftSaved', 'Draft saved')}
                </span>
              )}
              {draftStatus === 'restored' && (
                <span className="text-xs text-blue-600 dark:text-blue-400 animate-in fade-in duration-300">
                  {t('ticketDetail.draftRestored', 'Draft restored')}
                </span>
              )}
            </div>
          </form>
        </div>
      )}
    </>
  )
}
