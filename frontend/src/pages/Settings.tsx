import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { getHealth, type Health } from '@/api/client'
import { getSettings, saveSettings, type AppSettings } from '@/api/settings'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { t } from '@/i18n/pt-BR'

function Row({ label, ok, text, hint }: { label: string; ok?: boolean; text?: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-surface px-4 py-3">
      <div className="flex items-center justify-between">
        <span>{label}</span>
        {text !== undefined ? (
          <span className="text-muted-foreground">{text}</span>
        ) : (
          <Badge className={ok ? 'bg-success text-black' : 'bg-danger text-white'}>{ok ? t.settings.yes : t.settings.no}</Badge>
        )}
      </div>
      {hint && !ok && text === undefined && <p className="mt-1 text-sm text-warning">{hint}</p>}
    </div>
  )
}

function NumberField({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <label className="block text-sm">
      {label}
      <Input type="number" className="mt-1 max-w-32" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

export function Settings() {
  const [health, setHealth] = useState<Health | null>(null)
  const [form, setForm] = useState<AppSettings | null>(null)
  useEffect(() => {
    getHealth().then(setHealth).catch(() => setHealth(null))
    getSettings().then(setForm).catch((e: Error) => toast.error(e.message))
  }, [])

  async function save() {
    if (!form) return
    try {
      setForm(await saveSettings(form))
      toast.success(t.settings.saved)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <section className="mx-auto max-w-xl space-y-6">
      <h1 className="text-2xl font-bold">{t.settings.title}</h1>

      <div className="space-y-3">
        <h2 className="text-lg font-medium">{t.settings.playback}</h2>
        {form ? (
          <>
            <NumberField label={t.settings.countdown} value={form.countdown_seconds} min={3} max={30} onChange={(n) => setForm({ ...form, countdown_seconds: n })} />
            <NumberField label={t.settings.vocalsVolume} value={form.default_vocals_volume} min={0} max={100} onChange={(n) => setForm({ ...form, default_vocals_volume: n })} />
            <NumberField label={t.settings.maxDuration} value={form.max_duration_minutes} min={1} max={60} onChange={(n) => setForm({ ...form, max_duration_minutes: n })} />
            <Button onClick={() => void save()}>{t.common.save}</Button>
          </>
        ) : (
          <p className="text-muted-foreground">{t.common.loading}</p>
        )}
      </div>

      <div className="space-y-2">
        <h2 className="text-lg font-medium">{t.settings.environment}</h2>
        {health ? (
          <>
            <Row label={t.settings.replicate} ok={health.replicate_configured} hint={t.settings.fixReplicate} />
            <Row label={t.settings.openai} ok={health.openai_configured} hint={t.settings.fixOpenai} />
            <Row label={t.settings.ffmpeg} ok={health.ffmpeg_found} hint={t.settings.fixFfmpeg} />
            <Row label={t.settings.ytdlp} text={health.ytdlp_version ?? '—'} />
            <p className="text-sm text-muted-foreground">{t.settings.updateYtdlp}</p>
          </>
        ) : (
          <p className="text-muted-foreground">{t.common.loading}</p>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{t.settings.personalUse}</p>
    </section>
  )
}
