import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useCurrentUser } from '@/hooks/useCurrentUser'
import { usePermissions } from '@/hooks/usePermissions'
import { useProjects } from '@/hooks/useProjects'
import { useDiscordSettings } from '@/hooks/useDiscord'
import { useSetupGuideStore } from '@/store/setupGuideStore'
import type { MaxSettings } from '@/types/api'

export type SetupStepId = 'project' | 'email' | 'storage' | 'max' | 'userLookup' | 'discord'

export interface SetupStep {
  id: SetupStepId
  complete: boolean
}

/** Slice of the project detail response the setup guide cares about. */
export interface SetupGuideProject {
  id: string
  companyId: string
  name: string
  slug: string
  supportEmailAddress: string
  settings: {
    smtp?: { host: string; port: number; username: string; useSsl: boolean; fromName?: string; fromEmail?: string; hasPassword?: boolean }
    imap?: { host: string; port: number; username: string; useSsl: boolean; hasPassword?: boolean }
    fileStorage?: { bucketName: string; endpoint: string; region: string; hasCredentials?: boolean }
    max?: MaxSettings
    userLookup?: { enabled: boolean; url: string; userIdField: string; authHeaderName?: string; hasAuthHeaderValue?: boolean }
  }
}

/**
 * Derives setup-guide step completion from settings that already exist on the
 * company's first project (or an explicitly targeted one). No stored flags —
 * configuring a feature through the normal settings pages also completes its step.
 */
export function useSetupProgress(projectIdOverride?: string) {
  const { companyId } = useCurrentUser()
  const { hasPermission, isLoaded } = usePermissions()
  const dismissed = useSetupGuideStore((s) => s.dismissed)
  const setDismissed = useSetupGuideStore((s) => s.setDismissed)

  const { data: projects, isLoading: projectsLoading } = useProjects(companyId)
  const projectId = projectIdOverride ?? projects?.[0]?.id ?? null

  const canConfigure = hasPermission('Projects.Settings')

  const { data: project } = useQuery({
    queryKey: ['project', companyId, projectId],
    queryFn: () => api.get<SetupGuideProject>(`/api/v1/companies/${companyId}/projects/${projectId}`),
    enabled: !!companyId && !!projectId && canConfigure,
  })

  const canDiscord = hasPermission('Discord.View')
  const { data: discord } = useDiscordSettings(canDiscord ? companyId : null, canDiscord ? projectId : null)

  const s = project?.settings
  const steps: SetupStep[] = [
    { id: 'project', complete: (projects?.length ?? 0) > 0 },
    { id: 'email', complete: !!(s?.smtp?.host && s?.imap?.host) },
    { id: 'storage', complete: !!s?.fileStorage?.bucketName },
    ...(hasPermission('Max.View') ? [{ id: 'max' as const, complete: !!s?.max?.enabled }] : []),
    { id: 'userLookup', complete: !!s?.userLookup?.enabled },
    ...(canDiscord ? [{ id: 'discord' as const, complete: !!discord?.enabled }] : []),
  ]

  const completedCount = steps.filter((st) => st.complete).length
  const allComplete = completedCount === steps.length

  return {
    companyId,
    projectId,
    project,
    projects,
    projectsLoading,
    steps,
    completedCount,
    totalCount: steps.length,
    allComplete,
    dismissed,
    setDismissed,
    /** Whether the sidebar entry should render. */
    showInNav: isLoaded && canConfigure && !dismissed && !allComplete,
  }
}
