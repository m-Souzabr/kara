import { Loader2, RefreshCw, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { requestAdvice, type Advice, type Diction } from '@/api/coach'
import { getHealth } from '@/api/client'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n/pt-BR'
import { cn } from '@/lib/utils'

let healthCache: Promise<boolean> | null = null
const aiConfigured = () => (healthCache ??= getHealth().then((h) => h.anthropic_configured).catch(() => false))

/** Optional feedback written by Claude from the numbers of the diagnosis (issue #15, phase 4). */
export function AdviceCard({ takeId, initial }: { takeId: number; initial: Advice | null | undefined }) {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [advice, setAdvice] = useState<Advice | null>(initial ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { void aiConfigured().then(setEnabled) }, [])

  async function ask(refresh: boolean) {
    setBusy(true)
    setError(null)
    try {
      setAdvice(await requestAdvice(takeId, refresh))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (enabled === null && !advice) return null
  return (
    <section className="space-y-2 rounded-lg border bg-surface p-4">
      <div className="flex items-center gap-2">
        <h2 className="flex items-center gap-2 text-lg font-medium"><Sparkles className="size-4 text-brand" />{t.coach.advice.title}</h2>
        {advice && enabled && (
          <Button size="sm" variant="ghost" className="ml-auto" disabled={busy} onClick={() => void ask(true)}><RefreshCw className={cn(busy && 'animate-spin')} />{t.coach.advice.again}</Button>
        )}
      </div>
      {advice ? (
        <div className="space-y-2 whitespace-pre-line text-sm leading-relaxed">{advice.text}</div>
      ) : enabled ? (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{t.coach.advice.privacy}</p>
          <Button size="sm" disabled={busy} onClick={() => void ask(false)}>{busy ? <Loader2 className="animate-spin" /> : <Sparkles />}{busy ? t.coach.advice.loading : t.coach.advice.ask}</Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t.coach.advice.off}</p>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </section>
  )
}

/** Diction: clarity score and the words that were much less clear than in the original. */
export function DictionCard({ diction, onPhrase }: { diction: Diction; onPhrase: (index: number) => void }) {
  return (
    <section className="space-y-2 rounded-lg border bg-surface p-4">
      <h2 className="text-lg font-medium">{t.coach.diction.title}</h2>
      <p className="text-sm text-muted-foreground">{t.coach.diction.clarity(diction.clarity, diction.total)}</p>
      {diction.unclear.length ? (
        <>
          <p className="text-sm">{t.coach.diction.unclear}</p>
          <ul className="flex flex-wrap gap-1.5">
            {diction.unclear.map((w, i) => (
              <li key={`${w.phrase}-${i}`}>
                <button type="button" className="rounded-full border px-2 py-0.5 text-sm hover:bg-accent" onClick={() => onPhrase(w.phrase)}>{w.word}</button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-sm text-success">{t.coach.diction.allClear}</p>
      )}
    </section>
  )
}
