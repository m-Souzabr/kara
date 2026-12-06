import { Loader2, SkipForward, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { getAudioContext } from '@/audio/engine'
import { foldedCents, scoreRep, toneAt, type Drill, type Reading, type RepResult } from '@/coach/drills'
import { startRecorder, type LiveFrame, type Recorder } from '@/coach/recorder'
import { scoreColor } from '@/coach/score'
import { playTones, stopTones } from '@/coach/synth'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { t } from '@/i18n/pt-BR'
import { cn } from '@/lib/utils'
import { micErrorMessage } from '@/pitch/mic'
import { midiToNoteName } from '@/pitch/notes'

type Phase = 'ready' | 'wait' | 'listen' | 'gap' | 'sing'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Cents needle: where the singer is relative to the target (±100 cents). */
function Needle({ cents }: { cents: number | null }) {
  const x = cents === null ? null : Math.max(-100, Math.min(100, cents))
  const color = cents === null ? 'bg-muted-foreground' : Math.abs(cents) <= 30 ? 'bg-success' : Math.abs(cents) <= 70 ? 'bg-warning' : 'bg-danger'
  return (
    <div className="relative h-6 w-full rounded-full bg-muted" aria-label={cents === null ? t.coach.drills.silent : t.coach.drills.cents(Math.round(cents))}>
      <div className="absolute inset-y-0 left-[35%] right-[35%] rounded-full bg-success/20" />
      <div className="absolute inset-y-0 left-1/2 w-px bg-foreground/40" />
      {x !== null && <div className={cn('absolute top-0.5 size-5 -translate-x-1/2 rounded-full transition-[left] duration-75', color)} style={{ left: `${50 + x / 2}%` }} />}
    </div>
  )
}

/** Runs one exercise: for each repetition, play the reference, capture the singing, score it. */
export function DrillRunner({ drill, onDone, onCancel }: { drill: Drill; onDone: (results: RepResult[]) => void; onCancel: () => void }) {
  const [index, setIndex] = useState(0)
  const [phase, setPhase] = useState<Phase>('wait')
  /** Resolves the wait for the singer (Space or the button) before each repetition. */
  const next = useRef<(() => void) | null>(null)
  const [live, setLive] = useState<LiveFrame>({ level: 0, midi: null, t: 0 })
  const [results, setResults] = useState<RepResult[]>([])
  const [target, setTarget] = useState<number | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const frames = useRef<LiveFrame[]>([])
  const cancelled = useRef(false)

  useEffect(() => {
    cancelled.current = false
    let recorder: Recorder | null = null
    const timers: ReturnType<typeof setInterval>[] = []
    ;(async () => {
      try {
        recorder = await startRecorder((f) => {
          frames.current.push(f)
          if (frames.current.length > 4000) frames.current.splice(0, 2000)
          setLive(f)
        }, 25)
      } catch (e) {
        setError(micErrorMessage(e))
        return
      }
      const ctx = getAudioContext()
      const out: RepResult[] = []
      for (let i = 0; i < drill.reps.length && !cancelled.current; i++) {
        const rep = drill.reps[i]
        setIndex(i)
        setTarget(rep.sing[0]?.midi ?? rep.listen[0]?.midi ?? null)
        // The singer decides when to go: Space (or the button) starts each repetition.
        setPhase('ready')
        await new Promise<void>((resolve) => { next.current = resolve })
        next.current = null
        if (cancelled.current) break
        setPhase('wait')
        await wait(300)
        const at = ctx.currentTime + 0.15
        let singAt = at + rep.gap
        if (rep.listen.length) {
          setPhase('listen')
          singAt = playTones(rep.listen, at) + rep.gap
        }
        if (rep.along) playTones(rep.sing, singAt, 0.16)
        const toSing = (singAt - ctx.currentTime) * 1000
        if (rep.listen.length && rep.gap > 0.3) setTimeout(() => !cancelled.current && setPhase('gap'), Math.max(0, toSing - rep.gap * 1000))
        await wait(Math.max(0, toSing))
        if (cancelled.current) break
        setPhase('sing')
        const started = performance.now()
        const tick = setInterval(() => {
          const s = (performance.now() - started) / 1000
          setElapsed(s)
          const tone = rep.sing.find((n) => s >= n.t && s < n.t + n.d) ?? rep.sing[rep.sing.length - 1]
          if (tone) setTarget(toneAt(tone, s - tone.t))
        }, 50)
        timers.push(tick)
        await wait(rep.duration * 1000 + 250)
        clearInterval(tick)
        if (cancelled.current) break
        const readings: Reading[] = frames.current
          .filter((f) => f.t >= singAt - 0.1 && f.t <= singAt + rep.duration)
          .map((f) => ({ t: f.t - singAt, midi: f.midi, level: f.level }))
        const r = scoreRep(drill, rep, readings)
        out.push(r)
        setResults([...out])
      }
      recorder?.stop()
      recorder = null
      if (!cancelled.current) onDone(out)
    })()
    return () => {
      cancelled.current = true
      next.current?.()
      timers.forEach(clearInterval)
      stopTones()
      recorder?.stop()
    }
    // A drill runs once per mount (the page remounts it with a key for "again").
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Space = next repetition (captured so it never "clicks" a focused button).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      e.preventDefault()
      e.stopPropagation()
      next.current?.()
    }
    const swallow = (e: KeyboardEvent) => { if (e.code === 'Space') { e.preventDefault(); e.stopPropagation() } }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', swallow, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', swallow, true)
    }
  }, [])

  const rep = drill.reps[index]
  const cents = phase === 'sing' && target !== null && live.midi !== null ? foldedCents(live.midi, target) : null
  const label = phase === 'ready' ? (results.length ? t.coach.drills.pressNext : t.coach.drills.pressStart) : phase === 'listen' ? t.coach.drills.listen : phase === 'sing' ? (rep?.along ? t.coach.drills.singAlong : t.coach.drills.sing) : t.coach.drills.wait

  if (error) return <p role="alert" className="text-danger">{error}</p>
  return (
    <div className="space-y-5 rounded-lg border bg-surface p-5">
      <div className="flex items-center gap-3">
        <p className="font-medium">{t.coach.drills.names[drill.kind]} · {t.coach.drills.level(drill.level)}</p>
        <span className="text-sm text-muted-foreground">{t.coach.drills.rep(Math.min(index + 1, drill.reps.length), drill.reps.length)}</span>
        {phase === 'ready' && <Button size="sm" className="ml-auto" onClick={() => next.current?.()}><SkipForward />{results.length ? t.coach.drills.next : t.coach.drills.begin}</Button>}
        <Button size="sm" variant="ghost" className={phase === 'ready' ? '' : 'ml-auto'} onClick={() => { cancelled.current = true; next.current?.(); stopTones(); onCancel() }}><X />{t.coach.drills.cancel}</Button>
      </div>
      <p className="text-sm text-muted-foreground">{drill.kind === 'breath' ? t.coach.drills.breathGo : t.coach.drills.how[drill.kind]}</p>

      <div className="grid place-items-center gap-2 py-2">
        <p className={cn('rounded-full px-4 py-1 text-lg font-semibold', phase === 'sing' ? 'bg-brand text-brand-foreground' : 'bg-muted')} aria-live="polite">
          {phase === 'wait' && <Loader2 className="mr-2 inline size-4 animate-spin" />}{label}
        </p>
        {drill.kind === 'breath' ? (
          <div className="w-full max-w-md space-y-2 text-center">
            <p className="text-5xl font-bold tabular-nums">{phase === 'sing' ? t.coach.drills.seconds(Math.floor(elapsed)) : '—'}</p>
            <Progress value={live.level * 100} aria-label="Nível do microfone" />
          </div>
        ) : (
          <div className="flex w-full max-w-md flex-col items-center gap-3">
            <div className="flex items-baseline gap-6">
              <p className="text-center"><span className="block text-xs text-muted-foreground">{t.coach.drills.target}</span><span className="text-4xl font-bold">{target !== null ? midiToNoteName(Math.round(target)) : '—'}</span></p>
              <p className="text-center"><span className="block text-xs text-muted-foreground">{t.coach.drills.you}</span><span className="text-4xl font-bold text-brand">{live.midi !== null ? midiToNoteName(live.midi) : '—'}</span></p>
            </div>
            <Needle cents={cents} />
            {phase === 'sing' && rep && <Progress className="w-full" value={Math.min(100, (elapsed / rep.duration) * 100)} aria-label={t.coach.drills.sing} />}
          </div>
        )}
      </div>

      {results.length > 0 && (
        <ol className="flex flex-wrap gap-2 text-sm">
          {results.map((r, i) => (
            <li key={i} className="rounded-lg border px-2 py-1">
              <span className="text-muted-foreground">{i + 1}. </span>
              <strong className={cn('tabular-nums', scoreColor(r.score))}>{r.score}</strong>
              {r.cents !== null && <span className="ml-1 text-xs text-muted-foreground">{t.coach.drills.cents(r.cents)}</span>}
              {r.attack != null && <span className="ml-1 text-xs text-muted-foreground">· {t.coach.drills.attack(r.attack)}</span>}
              {r.drift != null && <span className="ml-1 text-xs text-muted-foreground">· {t.coach.drills.drift(r.drift)}</span>}
              {r.seconds != null && <span className="ml-1 text-xs text-muted-foreground">{t.coach.drills.seconds(r.seconds)}</span>}
              {r.rate != null && r.depth != null && <span className="ml-1 text-xs text-muted-foreground">· {t.coach.drills.vibratoMeasure(r.rate, r.depth)}</span>}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
