import { useEffect, useState } from 'react'
import { getHealth, type Health } from '@/api/client'
import { Badge } from '@/components/ui/badge'
import { t } from '@/i18n/pt-BR'
import { Placeholder } from './Placeholder'

function Row({ label, ok, text }: { label: string; ok?: boolean; text?: string }) {
  return (
    <div className="flex items-center justify-between rounded-lg border bg-surface px-4 py-3">
      <span>{label}</span>
      {text !== undefined ? (
        <span className="text-muted-foreground">{text}</span>
      ) : (
        <Badge className={ok ? 'bg-success text-black' : 'bg-danger text-white'}>{ok ? t.settings.yes : t.settings.no}</Badge>
      )}
    </div>
  )
}

export function Settings() {
  const [health, setHealth] = useState<Health | null>(null)
  useEffect(() => {
    getHealth().then(setHealth).catch(() => setHealth(null))
  }, [])
  return (
    <Placeholder title={t.settings.title}>
      <h2 className="text-lg font-medium">{t.settings.environment}</h2>
      {health ? (
        <div className="space-y-2">
          <Row label={t.settings.replicate} ok={health.replicate_configured} />
          <Row label={t.settings.openai} ok={health.openai_configured} />
          <Row label={t.settings.ffmpeg} ok={health.ffmpeg_found} />
          <Row label={t.settings.ytdlp} text={health.ytdlp_version ?? '—'} />
        </div>
      ) : (
        <p className="text-muted-foreground">{t.common.loading}</p>
      )}
      <p className="text-sm text-muted-foreground">{t.settings.personalUse}</p>
    </Placeholder>
  )
}
