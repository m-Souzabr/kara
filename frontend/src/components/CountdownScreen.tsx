import { useEffect } from 'react'
import { t } from '@/i18n/pt-BR'
import { upcoming } from '@/store/queue'
import { usePlayer } from '@/store/player'

/** Full-screen countdown between songs: next song plus the two after it (plan 8.4). */
export function CountdownScreen() {
  const { queue, queueIndex, countdownLeft, countdownPaused, tickCountdown } = usePlayer()
  useEffect(() => {
    const id = setInterval(tickCountdown, 1000)
    return () => clearInterval(id)
  }, [tickCountdown])

  const [next, then, after] = upcoming(queue, queueIndex, 3)
  return (
    <div role="dialog" aria-label={t.queue.countdownNext} className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-10 bg-background p-8 text-center">
      <div className="text-[min(30vw,16rem)] font-bold leading-none tabular-nums text-brand [text-shadow:0_0_48px_var(--accent)]" aria-live="polite">
        {countdownLeft}
      </div>
      {next && (
        <div>
          <p className="text-lg uppercase tracking-wide text-muted-foreground">{t.queue.countdownNext}</p>
          <p className="text-5xl font-bold">{next.song.title}</p>
          <p className="text-2xl text-muted-foreground">{next.song.artist}</p>
        </div>
      )}
      {(then || after) && (
        <div className="space-y-1 text-xl text-muted-foreground">
          {then && <p><span className="mr-2 uppercase">{t.queue.countdownThen}:</span>{then.song.title}</p>}
          {after && <p><span className="mr-2 uppercase">{t.queue.countdownAfter}:</span>{after.song.title}</p>}
        </div>
      )}
      <p className="text-sm text-muted-foreground">{countdownPaused ? t.queue.paused : t.queue.countdownHint}</p>
    </div>
  )
}
