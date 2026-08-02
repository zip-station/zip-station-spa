import { useEffect, useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FolderPlus,
  HardDrive,
  Loader2,
  Mail,
  MessageSquare,
  Rocket,
  Save,
  ScanSearch,
  Sparkles,
} from 'lucide-react'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { Toast } from '@/components/ui/Toast'
import { usePermissions } from '@/hooks/usePermissions'
import { useCreateProject } from '@/hooks/useProjects'
import { useSetupProgress, type SetupGuideProject, type SetupStepId } from '@/hooks/useSetupProgress'
import { MaxSettingsTab } from '@/components/Max/MaxSettingsTab'
import { DiscordSettingsTab } from '@/components/Discord/DiscordSettingsTab'

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

interface StepDef {
  id: SetupStepId
  icon: typeof Mail
  title: string
  blurb: string
}

export function SetupGuidePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as { step?: string; projectId?: string }
  const { hasPermission, isLoaded } = usePermissions()

  const progress = useSetupProgress(search.projectId)
  const { companyId, projectId, project, steps, completedCount, totalCount, dismissed, setDismissed } = progress

  const allStepDefs: StepDef[] = [
    { id: 'project', icon: FolderPlus, title: t('setupGuide.stepProject', 'Create a project'), blurb: t('setupGuide.stepProjectBlurb', 'The home for your tickets and kanban board') },
    { id: 'email', icon: Mail, title: t('setupGuide.stepEmail', 'Connect email'), blurb: t('setupGuide.stepEmailBlurb', 'Turn a support mailbox into tickets') },
    { id: 'storage', icon: HardDrive, title: t('setupGuide.stepStorage', 'Images & attachments'), blurb: t('setupGuide.stepStorageBlurb', 'File storage for tickets and stories') },
    { id: 'max', icon: Sparkles, title: t('setupGuide.stepMax', 'Max (AI assistant)'), blurb: t('setupGuide.stepMaxBlurb', 'Triage and draft replies with Claude') },
    { id: 'userLookup', icon: ScanSearch, title: t('setupGuide.stepUserLookup', 'User lookup'), blurb: t('setupGuide.stepUserLookupBlurb', 'Match tickets to your own user IDs') },
    { id: 'discord', icon: MessageSquare, title: t('setupGuide.stepDiscord', 'Discord intake'), blurb: t('setupGuide.stepDiscordBlurb', 'Forum posts become kanban stories') },
  ]
  const stepDefs = allStepDefs.filter((d) => steps.some((s) => s.id === d.id))

  const isComplete = (id: SetupStepId) => steps.find((s) => s.id === id)?.complete ?? false

  const firstIncomplete = stepDefs.find((d) => !isComplete(d.id))?.id ?? stepDefs[0]?.id
  const [activeStep, setActiveStep] = useState<SetupStepId>(
    stepDefs.some((d) => d.id === search.step) ? (search.step as SetupStepId) : firstIncomplete
  )

  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  if (!isLoaded) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (!hasPermission('Projects.Settings')) {
    return (
      <div className="py-12 text-center">
        <h2 className="mb-2 text-xl font-semibold">{t('common.noPermission', 'Access Denied')}</h2>
        <p className="text-muted-foreground">{t('setupGuide.noPermission', 'You need project settings permission to use the setup guide.')}</p>
      </div>
    )
  }

  const activeIndex = stepDefs.findIndex((d) => d.id === activeStep)
  const goTo = (id: SetupStepId) => setActiveStep(id)
  const goNext = () => {
    if (activeIndex < stepDefs.length - 1) setActiveStep(stepDefs[activeIndex + 1].id)
    else navigate({ to: '/' })
  }
  const goBack = () => {
    if (activeIndex > 0) setActiveStep(stepDefs[activeIndex - 1].id)
  }
  const onSaved = (message: string) => setToast({ message, type: 'success' })
  const onError = (message: string) => setToast({ message, type: 'error' })

  // Every step after "project" needs one to exist first.
  const projectMissing = !projectId
  const lockedByProject = activeStep !== 'project' && projectMissing

  return (
    <>
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}

      <div className="mb-6">
        <div className="flex items-center gap-2">
          <Rocket className="h-6 w-6 text-primary" />
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('setupGuide.title', 'Setup Guide')}</h2>
        </div>
        <p className="mt-1 text-muted-foreground">
          {t('setupGuide.subtitle', 'Optional features, one easy step at a time. Everything here can also be changed later in settings.')}
        </p>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row">
        {/* Step nav */}
        <aside className="shrink-0 lg:w-72">
          <div className="rounded-lg border bg-card p-2">
            {stepDefs.map((def, i) => {
              const complete = isComplete(def.id)
              const active = def.id === activeStep
              return (
                <button
                  key={def.id}
                  type="button"
                  onClick={() => goTo(def.id)}
                  className={`flex w-full items-start gap-3 rounded-md px-3 py-2.5 text-left transition-colors ${
                    active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/50'
                  }`}
                >
                  {complete ? (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-green-500" />
                  ) : (
                    <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${
                      active ? 'border-primary text-primary' : 'border-muted-foreground/40 text-muted-foreground'
                    }`}>
                      {i + 1}
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className={`block text-sm font-medium ${complete ? 'text-muted-foreground line-through decoration-muted-foreground/50' : ''}`}>
                      {def.title}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{def.blurb}</span>
                  </span>
                </button>
              )
            })}
          </div>

          <div className="mt-3 px-1 text-xs text-muted-foreground">
            {t('setupGuide.progress', '{{done}} of {{total}} complete', { done: completedCount, total: totalCount })}
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${totalCount ? Math.round((completedCount / totalCount) * 100) : 0}%` }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setDismissed(!dismissed)
              if (!dismissed) navigate({ to: '/' })
            }}
            className="mt-4 px-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            {dismissed
              ? t('setupGuide.restore', 'Show this guide in the sidebar again')
              : t('setupGuide.dismiss', "Hide this guide — I'll configure things in settings myself")}
          </button>
        </aside>

        {/* Step content */}
        <div className="min-w-0 flex-1">
          {lockedByProject ? (
            <StepCard title={stepDefs[activeIndex]?.title ?? ''}>
              <p className="text-sm text-muted-foreground">
                {t('setupGuide.projectFirst', 'Create your first project before setting this up — everything in Zip Station lives inside a project.')}
              </p>
              <Button className="mt-4" onClick={() => goTo('project')}>
                {t('setupGuide.goCreateProject', 'Create a project')} <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </StepCard>
          ) : (
            <>
              {activeStep === 'project' && (
                <ProjectStep companyId={companyId} project={project} onSaved={onSaved} onError={onError} />
              )}
              {activeStep === 'email' && project && (
                <EmailStep companyId={companyId!} project={project} onSaved={onSaved} onError={onError} />
              )}
              {activeStep === 'storage' && project && (
                <StorageStep companyId={companyId!} project={project} onSaved={onSaved} onError={onError} />
              )}
              {activeStep === 'max' && project && (
                <StepCard
                  title={t('setupGuide.maxTitle', 'Max — your AI teammate')}
                  intro={t('setupGuide.maxIntro', 'Max uses Claude to triage incoming tickets, summarize them, and draft replies in your tone. You bring your own Anthropic API key; you stay in control of what gets sent.')}
                >
                  <InstructionBox
                    title={t('setupGuide.maxHowTo', 'Get an API key')}
                    lines={[
                      t('setupGuide.maxHow1', 'Sign in at console.anthropic.com and open API Keys.'),
                      t('setupGuide.maxHow2', 'Create a key and paste it below, then enable Max.'),
                      t('setupGuide.maxHow3', 'Usage is billed by Anthropic per token — light triage on a small helpdesk typically costs a few dollars a month.'),
                    ]}
                  />
                  <MaxSettingsTab
                    companyId={companyId!}
                    projectId={project.id}
                    maxSettings={project.settings.max}
                    canEdit={hasPermission('Max.Edit')}
                  />
                </StepCard>
              )}
              {activeStep === 'userLookup' && project && (
                <UserLookupStep companyId={companyId!} project={project} onSaved={onSaved} onError={onError} />
              )}
              {activeStep === 'discord' && project && (
                <StepCard
                  title={t('setupGuide.discordTitle', 'Discord intake')}
                  intro={t('setupGuide.discordIntro', 'Watch Discord forum channels and turn new posts into kanban stories automatically — optionally triaged by Max. Great for community bug reports and feature requests.')}
                >
                  <DiscordSettingsTab
                    companyId={companyId!}
                    projectId={project.id}
                    canEdit={hasPermission('Discord.Edit')}
                  />
                </StepCard>
              )}
            </>
          )}

          {/* Footer nav */}
          <div className="mt-6 flex items-center justify-between">
            <Button variant="outline" onClick={goBack} disabled={activeIndex <= 0}>
              <ArrowLeft className="mr-2 h-4 w-4" /> {t('common.back', 'Back')}
            </Button>
            <Button variant={isComplete(activeStep) ? 'default' : 'outline'} onClick={goNext}>
              {activeIndex >= stepDefs.length - 1
                ? t('setupGuide.finish', 'Done — go to dashboard')
                : isComplete(activeStep)
                  ? t('setupGuide.next', 'Next')
                  : t('setupGuide.skip', 'Skip for now')}
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    </>
  )
}

function StepCard({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-6">
      <h3 className="text-lg font-semibold">{title}</h3>
      {intro && <p className="mt-1 mb-4 text-sm text-muted-foreground">{intro}</p>}
      {children}
    </div>
  )
}

function InstructionBox({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div className="mb-5 rounded-md border bg-muted/50 p-4">
      <p className="mb-2 text-sm font-medium">{title}</p>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        {lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ol>
    </div>
  )
}

function CompleteBanner({ message }: { message: string }) {
  return (
    <div className="mb-5 flex items-center gap-2 rounded-md border border-green-500/40 bg-green-500/10 px-4 py-3 text-sm text-green-700 dark:text-green-400">
      <CheckCircle2 className="h-4 w-4 shrink-0" />
      {message}
    </div>
  )
}

interface FeatureStepProps {
  companyId: string
  project: SetupGuideProject
  onSaved: (message: string) => void
  onError: (message: string) => void
}

function useSaveProjectSettings(companyId: string, projectId: string, onSaved: () => void, onError: (m: string) => void) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      api.patch(`/api/v1/companies/${companyId}/projects/${projectId}/settings`, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project', companyId, projectId] })
      queryClient.invalidateQueries({ queryKey: ['projects', companyId] })
      onSaved()
    },
    onError: (err: Error) => onError(err.message),
  })
}

function ProjectStep({ companyId, project, onSaved, onError }: { companyId: string | null; project?: SetupGuideProject; onSaved: (m: string) => void; onError: (m: string) => void }) {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [supportEmail, setSupportEmail] = useState('')
  const createProject = useCreateProject(companyId)

  if (project) {
    return (
      <StepCard title={t('setupGuide.projectTitle', 'Your project')}>
        <CompleteBanner message={t('setupGuide.projectDone', 'Project "{{name}}" is ready. The rest of this guide configures it.', { name: project.name })} />
        <p className="text-sm text-muted-foreground">
          {t('setupGuide.projectDoneHint', 'You can create more projects any time from the Projects page — each has its own mailbox, board, and settings.')}
        </p>
      </StepCard>
    )
  }

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault()
    createProject.mutate(
      { name, slug: slugify(name), supportEmailAddress: supportEmail },
      {
        onSuccess: () => onSaved(t('setupGuide.projectCreated', 'Project created!')),
        onError: (err: Error) => onError(err.message),
      }
    )
  }

  return (
    <StepCard
      title={t('setupGuide.projectTitle2', 'Create your first project')}
      intro={t('setupGuide.projectIntro', 'A project is where tickets, kanban stories, and settings live — usually one per product or brand you support.')}
    >
      <form onSubmit={handleCreate} className="max-w-md space-y-4">
        <div className="space-y-2">
          <label className="text-sm font-medium">{t('projects.name', 'Name')}</label>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('setupGuide.projectNamePlaceholder', 'My App')} required autoFocus />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium">{t('setupGuide.projectSupportEmail', 'Support email address')}</label>
          <Input type="email" value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} placeholder="support@yourdomain.com" required />
          <p className="text-xs text-muted-foreground">{t('setupGuide.projectSupportEmailHint', 'The address your customers write to. You\'ll connect its mailbox in the next step.')}</p>
        </div>
        <Button type="submit" disabled={createProject.isPending || !name.trim()}>
          {createProject.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FolderPlus className="mr-2 h-4 w-4" />}
          {t('setupGuide.createProject', 'Create Project')}
        </Button>
      </form>
    </StepCard>
  )
}

function EmailStep({ companyId, project, onSaved, onError }: FeatureStepProps) {
  const { t } = useTranslation()
  const s = project.settings

  const [imapHost, setImapHost] = useState('')
  const [imapPort, setImapPort] = useState(993)
  const [imapUsername, setImapUsername] = useState('')
  const [imapPassword, setImapPassword] = useState('')
  const [smtpHost, setSmtpHost] = useState('')
  const [smtpPort, setSmtpPort] = useState(465)
  const [smtpUsername, setSmtpUsername] = useState('')
  const [smtpPassword, setSmtpPassword] = useState('')
  const [testing, setTesting] = useState<'imap' | 'smtp' | null>(null)
  const [testResult, setTestResult] = useState<{ kind: 'imap' | 'smtp'; success: boolean; message: string } | null>(null)

  useEffect(() => {
    if (s.imap) {
      setImapHost(s.imap.host)
      setImapPort(s.imap.port)
      setImapUsername(s.imap.username)
    }
    if (s.smtp) {
      setSmtpHost(s.smtp.host)
      setSmtpPort(s.smtp.port)
      setSmtpUsername(s.smtp.username)
    }
  }, [s.imap, s.smtp])

  const save = useSaveProjectSettings(
    companyId,
    project.id,
    () => {
      onSaved(t('setupGuide.emailSaved', 'Email settings saved — the worker will start polling this mailbox within a couple of minutes.'))
      api.post('/api/v1/system/trigger-poll').catch(() => {})
    },
    onError
  )

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault()
    const data: Record<string, unknown> = {}
    if (imapHost) data.imap = { host: imapHost, port: imapPort, username: imapUsername, password: imapPassword, useSsl: true }
    if (smtpHost) data.smtp = { host: smtpHost, port: smtpPort, username: smtpUsername, password: smtpPassword, useSsl: true }
    save.mutate(data)
  }

  const handleTest = async (kind: 'imap' | 'smtp') => {
    setTesting(kind)
    setTestResult(null)
    const body = kind === 'imap'
      ? { host: imapHost, port: imapPort, username: imapUsername, password: imapPassword, useSsl: true }
      : { host: smtpHost, port: smtpPort, username: smtpUsername, password: smtpPassword, useSsl: true }
    try {
      const result = await api.post<{ success: boolean; message: string }>(
        `/api/v1/companies/${companyId}/projects/${project.id}/test-${kind}`,
        body
      )
      setTestResult({ kind, ...result })
    } catch (err: unknown) {
      setTestResult({ kind, success: false, message: err instanceof Error ? err.message : 'Test failed' })
    } finally {
      setTesting(null)
    }
  }

  const complete = !!(s.smtp?.host && s.imap?.host)

  return (
    <StepCard
      title={t('setupGuide.emailTitle', 'Connect your support mailbox')}
      intro={t('setupGuide.emailIntro', 'Zip Station reads incoming mail over IMAP and turns it into tickets, then sends your replies over SMTP. Use a dedicated mailbox like support@yourdomain.com.')}
    >
      {complete && <CompleteBanner message={t('setupGuide.emailDone', 'Email is connected. You can fine-tune signatures and auto-replies in project settings.')} />}
      <InstructionBox
        title={t('setupGuide.emailHowTo', 'What you need')}
        lines={[
          t('setupGuide.emailHow1', 'The IMAP and SMTP host names from your email provider (e.g. mail.yourhost.com — check its docs for "IMAP/SMTP settings").'),
          t('setupGuide.emailHow2', 'The mailbox login — usually the full email address and its password.'),
          t('setupGuide.emailHow3', 'Gmail/Google Workspace: create an App Password and use smtp.gmail.com / imap.gmail.com.'),
        ]}
      />
      <form onSubmit={handleSave} className="space-y-6">
        {([
          { kind: 'imap' as const, label: t('setupGuide.emailIncoming', 'Incoming (IMAP)'), host: imapHost, setHost: setImapHost, port: imapPort, setPort: setImapPort, defaultPort: 993, username: imapUsername, setUsername: setImapUsername, password: imapPassword, setPassword: setImapPassword, hasPassword: s.imap?.hasPassword },
          { kind: 'smtp' as const, label: t('setupGuide.emailOutgoing', 'Outgoing (SMTP)'), host: smtpHost, setHost: setSmtpHost, port: smtpPort, setPort: setSmtpPort, defaultPort: 465, username: smtpUsername, setUsername: setSmtpUsername, password: smtpPassword, setPassword: setSmtpPassword, hasPassword: s.smtp?.hasPassword },
        ]).map((sec) => (
          <div key={sec.kind}>
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-sm font-semibold">{sec.label}</h4>
              <Button type="button" size="sm" variant="outline" onClick={() => handleTest(sec.kind)} disabled={!sec.host || testing !== null}>
                {testing === sec.kind ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                {t('projectSettings.testConnection', 'Test Connection')}
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input value={sec.host} onChange={(e) => sec.setHost(e.target.value)} placeholder={t('setupGuide.emailHostPlaceholder', 'mail.yourhost.com')} />
              <Input type="number" value={sec.port} onChange={(e) => sec.setPort(parseInt(e.target.value) || sec.defaultPort)} />
              <Input value={sec.username} onChange={(e) => sec.setUsername(e.target.value)} placeholder="support@yourdomain.com" />
              <PasswordInput
                value={sec.password}
                onChange={(e) => sec.setPassword(e.target.value)}
                placeholder={sec.hasPassword ? t('projectSettings.passwordSavedPlaceholder', 'Saved — leave blank to keep') : t('projectSettings.enterPassword', 'Enter password')}
              />
            </div>
            {testResult?.kind === sec.kind && (
              <p className={`mt-2 text-xs ${testResult.success ? 'text-green-600' : 'text-red-600'}`}>{testResult.message}</p>
            )}
          </div>
        ))}
        <Button type="submit" disabled={save.isPending || (!imapHost && !smtpHost)}>
          {save.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
          {t('common.save', 'Save')}
        </Button>
      </form>
    </StepCard>
  )
}

function StorageStep({ companyId, project, onSaved, onError }: FeatureStepProps) {
  const { t } = useTranslation()
  const s = project.settings

  const [endpoint, setEndpoint] = useState('')
  const [region, setRegion] = useState('')
  const [bucketName, setBucketName] = useState('')
  const [keyId, setKeyId] = useState('')
  const [appKey, setAppKey] = useState('')

  useEffect(() => {
    if (s.fileStorage) {
      setEndpoint(s.fileStorage.endpoint)
      setRegion(s.fileStorage.region)
      setBucketName(s.fileStorage.bucketName)
    }
  }, [s.fileStorage])

  const save = useSaveProjectSettings(
    companyId,
    project.id,
    () => onSaved(t('setupGuide.storageSaved', 'File storage saved — images and attachments are now enabled.')),
    onError
  )

  const handleEndpointChange = (value: string) => {
    setEndpoint(value)
    // Backblaze endpoints embed the region: https://s3.us-west-004.backblazeb2.com
    const match = value.match(/s3\.([a-z0-9-]+)\.backblazeb2\.com/)
    if (match && !region) setRegion(match[1])
  }

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault()
    save.mutate({ fileStorage: { keyId, appKey, bucketName, endpoint, region } })
  }

  return (
    <StepCard
      title={t('setupGuide.storageTitle', 'Images & attachments')}
      intro={t('setupGuide.storageIntro', 'Add support for images in kanban stories and file attachments on support tickets. Zip Station stores files in your own S3-compatible bucket — Backblaze B2 is cheap and works great. Credentials are encrypted at rest.')}
    >
      {!!s.fileStorage?.bucketName && <CompleteBanner message={t('setupGuide.storageDone', 'File storage is configured.')} />}
      <InstructionBox
        title={t('setupGuide.storageHowTo', 'Set up a Backblaze B2 bucket (about 2 minutes)')}
        lines={[
          t('setupGuide.storageHow1', 'Sign up / sign in at backblaze.com and open B2 Cloud Storage.'),
          t('setupGuide.storageHow2', 'Create a bucket (keep it private). Its details page shows the endpoint, e.g. s3.us-west-004.backblazeb2.com.'),
          t('setupGuide.storageHow3', 'Go to Application Keys → Add a New Application Key, scoped to that bucket with read & write access.'),
          t('setupGuide.storageHow4', 'Paste the keyID and applicationKey below. Any S3-compatible provider (AWS S3, Cloudflare R2, MinIO) works the same way.'),
        ]}
      />
      <form onSubmit={handleSave} className="grid max-w-2xl gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <label className="text-sm font-medium">{t('projectSettings.fsEndpoint', 'S3 Endpoint')}</label>
          <Input value={endpoint} onChange={(e) => handleEndpointChange(e.target.value)} placeholder="https://s3.us-west-004.backblazeb2.com" />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium">{t('projectSettings.fsRegion', 'Region')}</label>
          <Input value={region} onChange={(e) => setRegion(e.target.value)} placeholder="us-west-004" />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium">{t('projectSettings.fsBucketName', 'Bucket Name')}</label>
          <Input value={bucketName} onChange={(e) => setBucketName(e.target.value)} placeholder="my-bucket" />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium">{t('projectSettings.fsKeyId', 'Key ID')}</label>
          <PasswordInput value={keyId} onChange={(e) => setKeyId(e.target.value)} placeholder={s.fileStorage?.hasCredentials ? t('projectSettings.savedLeaveBlank', 'Saved. Leave blank to keep existing.') : 'keyID'} />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <label className="text-sm font-medium">{t('projectSettings.fsAppKey', 'Application Key')}</label>
          <PasswordInput value={appKey} onChange={(e) => setAppKey(e.target.value)} placeholder={s.fileStorage?.hasCredentials ? t('projectSettings.savedLeaveBlank', 'Saved. Leave blank to keep existing.') : 'applicationKey'} />
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={save.isPending || !bucketName || !endpoint}>
            {save.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            {t('common.save', 'Save')}
          </Button>
        </div>
      </form>
    </StepCard>
  )
}

function UserLookupStep({ companyId, project, onSaved, onError }: FeatureStepProps) {
  const { t } = useTranslation()
  const s = project.settings

  const [url, setUrl] = useState('')
  const [userIdField, setUserIdField] = useState('')
  const [authHeaderName, setAuthHeaderName] = useState('')
  const [authHeaderValue, setAuthHeaderValue] = useState('')

  useEffect(() => {
    if (s.userLookup) {
      setUrl(s.userLookup.url)
      setUserIdField(s.userLookup.userIdField)
      setAuthHeaderName(s.userLookup.authHeaderName || '')
    }
  }, [s.userLookup])

  const save = useSaveProjectSettings(
    companyId,
    project.id,
    () => onSaved(t('setupGuide.userLookupSaved', 'User lookup enabled — new tickets will be tagged with your user IDs.')),
    onError
  )

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault()
    save.mutate({
      userLookup: {
        enabled: true,
        url,
        userIdField,
        authHeaderName: authHeaderName || undefined,
        authHeaderValue: authHeaderValue || undefined,
      },
    })
  }

  return (
    <StepCard
      title={t('setupGuide.userLookupTitle', 'Look up your own user IDs')}
      intro={t('setupGuide.userLookupIntro', 'When a ticket comes in, Zip Station can call an API you host with the customer\'s email and save the user ID it returns to their profile — so agents instantly know which account they\'re helping.')}
    >
      {!!s.userLookup?.enabled && <CompleteBanner message={t('setupGuide.userLookupDone', 'User lookup is enabled.')} />}
      <InstructionBox
        title={t('setupGuide.userLookupHowTo', 'What you need')}
        lines={[
          t('setupGuide.userLookupHow1', 'An endpoint on your system that takes an email and returns JSON containing the user\'s ID. It\'s called with GET; use an {email} placeholder in the URL, or the email is appended as ?email=.'),
          t('setupGuide.userLookupHow2', 'The dotted path to the ID in that JSON — e.g. "userInfo.id" for { userInfo: { id: 1 } }, or "results.0.id" to index arrays.'),
          t('setupGuide.userLookupHow3', 'Optional: an auth header (like X-Api-Key) if your endpoint needs one. The value is encrypted at rest.'),
        ]}
      />
      <form onSubmit={handleSave} className="grid max-w-2xl gap-4 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2">
          <label className="text-sm font-medium">{t('projectSettings.userLookupUrl', 'Lookup URL')}</label>
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://api.example.com/users/lookup?email={email}" />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <label className="text-sm font-medium">{t('projectSettings.userLookupUserIdField', 'User ID Field')}</label>
          <Input value={userIdField} onChange={(e) => setUserIdField(e.target.value)} placeholder="userInfo.id" />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium">{t('projectSettings.userLookupAuthHeaderName', 'Auth Header Name (optional)')}</label>
          <Input value={authHeaderName} onChange={(e) => setAuthHeaderName(e.target.value)} placeholder="X-Api-Key" />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium">{t('projectSettings.userLookupAuthHeaderValue', 'Auth Header Value (optional)')}</label>
          <PasswordInput
            value={authHeaderValue}
            onChange={(e) => setAuthHeaderValue(e.target.value)}
            placeholder={s.userLookup?.hasAuthHeaderValue ? t('projectSettings.savedLeaveBlank', 'Saved. Leave blank to keep existing.') : ''}
          />
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" disabled={save.isPending || !url || !userIdField}>
            {save.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            {t('setupGuide.userLookupSave', 'Save & Enable')}
          </Button>
        </div>
      </form>
    </StepCard>
  )
}
