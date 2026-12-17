import { useTranslation } from 'react-i18next'

/** Author line for content written through a personal access token (a bot acting for the user):
 *  "{token name} · for {user}" plus a small AI badge. */
export function ViaTokenLabel({ tokenName, authorName }: { tokenName: string; authorName?: string }) {
  const { t } = useTranslation()
  const who = authorName || t('common.someone')
  return (
    <>
      <span>{t('common.viaToken', { token: tokenName, name: who })}</span>
      <span
        title={t('common.aiBadgeTooltip', { name: who })}
        className="inline-flex rounded border px-1 text-[10px] font-medium leading-4 text-muted-foreground"
      >
        {t('common.aiBadge')}
      </span>
    </>
  )
}
