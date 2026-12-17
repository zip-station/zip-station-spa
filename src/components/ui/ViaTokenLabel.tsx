import { useTranslation } from 'react-i18next'

const MAX_TOKEN_NAME = 40

/** Author line for content written through a personal access token (a bot acting for the user):
 *  the user's name plus a small AI badge. The token name only appears in the tooltip. */
export function ViaTokenLabel({ tokenName, authorName }: { tokenName: string; authorName?: string }) {
  const { t } = useTranslation()
  const who = authorName || t('common.someone')
  const trimmed = tokenName.trim()
  const token = trimmed.length > MAX_TOKEN_NAME ? `${trimmed.slice(0, MAX_TOKEN_NAME)}…` : trimmed
  const tooltip = token
    ? t('common.aiBadgeTooltipWithToken', { name: who, token })
    : t('common.aiBadgeTooltip', { name: who })
  return (
    <span className="flex min-w-0 items-center gap-1.5" title={tooltip}>
      <span className="truncate">{who}</span>
      <span className="inline-flex shrink-0 rounded border px-1 text-[10px] font-medium leading-4 text-muted-foreground">
        {t('common.aiBadge')}
      </span>
    </span>
  )
}
