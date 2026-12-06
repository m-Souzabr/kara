import { Dumbbell, Headphones, Mic, Pause, Play, Repeat, RotateCcw, User } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getTake, takeAudioUrl, type Metrics, type PhraseHistory, type PhraseResult, type Problem, type TakeDetail } from '@/api/coach'
import { engine } from '@/audio/engine'
import { scoreBg, scoreColor } from '@/coach/score'
import { suggest, type Suggestion } from '@/coach/drills'
import { loadTakeAudio, playParts, stopPreview, type Part } from '@/coach/preview'
import { AdviceCard, DictionCard } from '@/components/coach/AdviceCard'
import { PhraseChart } from '@/components/coach/PhraseChart'
import { Sparkline } from '@/components/coach/SkillBars'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n/pt-BR'
import { cn } from '@/lib/utils'
import { midiToNoteName } from '@/pitch/notes'


type Source = 'original' | 'you' | 'both' | 'first' | 'best'

function problemMeasure(p: Problem): string {
  const m = t.coach.measure
  const parts: string[] = []
  if (p.cents != null) parts.push(m.cents(p.cents))
  if (p.ms != null) parts.push(m.ms(p.ms))
  if (p.from_midi != null) parts.push(m.from(midiToNoteName(p.from_midi)))
  if (p.to_midi != null) parts.push(m.upTo(midiToNoteName(p.to_midi)))
  parts.push(m.notes(p.notes), m.points(p.points))
  return parts.join(' · ')
}

/** Result of one take (issue #15): score, skills, the main problems with advice, phrase by phrase with A/B listening. */
export function Diagnosis({ take, previousScore, onRetry, onPractice, onDrill, history }: {
  take: TakeDetail
  history: Record<string, PhraseHistory> | null
  previousScore: number | null
  onRetry: (phrase: PhraseResult) => void
  onPractice: (s: Suggestion) => void
  onDrill: (s: Suggestion) => void
}) {
  const metrics = take.metrics as Metrics
  const phrases = useMemo(() => metrics.phrases ?? [], [metrics])
  const worst = useMemo(() => [...phrases].sort((a, b) => (a.score ?? 100) - (b.score ?? 100))[0], [phrases])
  const [selected, setSelected] = useState<number | null>(worst?.index ?? null)
  const [playing, setPlaying] = useState<Source | null>(null)
  const phrase = phrases.find((p) => p.index === selected) ?? null
  const suggestions = useMemo(() => suggest(take), [take])
  const slowed = (take.speed ?? 1) !== 1
  const phraseHistory = selected !== null ? history?.[String(selected)] ?? null : null
  const others = useRef(new Map<number, Promise<TakeDetail>>())
  const otherTake = (id: number) => {
    let p = others.current.get(id)
    if (!p) {
      p = getTake(id)
      p.catch(() => others.current.delete(id))
      others.current.set(id, p)
    }
    return p
  }
  // Ghost: the best take of this phrase (when it is not this one), drawn dashed on the chart.
  const [ghost, setGhost] = useState<TakeDetail | null>(null)
  const ghostId = phraseHistory && phraseHistory.best_take !== take.id && phraseHistory.scores.length > 1 ? phraseHistory.best_take : null
  useEffect(() => {
    let live = true
    if (ghostId === null) setGhost(null)
    else otherTake(ghostId).then((g) => live && setGhost(g)).catch(() => live && setGhost(null))
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ghostId])

  useEffect(() => () => stopPreview(), [])

  async function listen(source: Source, p: PhraseResult) {
    if (playing === source) {
      stopPreview()
      setPlaying(null)
      return
    }
    const from = Math.max(take.start, p.s - 0.3)
    const to = Math.min(take.end, p.e + 0.5)
    const parts: Part[] = []
    if (source === 'first' || source === 'best') {
      const id = source === 'first' ? phraseHistory?.first_take : phraseHistory?.best_take
      if (!id) return
      const other = await otherTake(id)
      const osp = other.speed ?? 1
      const a = Math.max(other.start, p.s - 0.3)
      const b = Math.min(other.end, p.e + 0.5)
      setPlaying(source)
      await playParts([{ buffer: await loadTakeAudio(takeAudioUrl(id)), offset: (a - other.start) / osp }], (b - a) / osp, () => setPlaying(null))
      return
    }
    const vocals = engine.buffers?.vocals
    if (source !== 'you' && vocals) parts.push({ buffer: vocals, offset: from, gain: source === 'both' ? 0.6 : 1 })
    // A slowed take lasts 1/speed longer than the stretch of song it covers.
    const sp = take.speed ?? 1
    if (source !== 'original') parts.push({ buffer: await loadTakeAudio(takeAudioUrl(take.id)), offset: (from - take.start) / sp })
    if (!parts.length) return
    setPlaying(source)
    await playParts(parts, source === 'you' ? (to - from) / sp : to - from, () => setPlaying(null))
  }

  const select = (index: number) => {
    stopPreview()
    setPlaying(null)
    setSelected(index)
  }

  const delta = previousScore !== null && metrics.score !== null ? metrics.score - previousScore : null
  const notes = [
    metrics.octave ? t.coach.octave(metrics.octave) : null,
    metrics.range?.above ? t.coach.aboveRange(metrics.range.above) : null,
    metrics.range?.below ? t.coach.belowRange(metrics.range.below) : null,
    !take.calibrated && Math.abs(metrics.timing_bias_ms ?? 0) > 80 ? t.coach.uncalibrated : null,
  ].filter(Boolean) as string[]

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-6 rounded-lg border bg-surface p-4">
        <div className="text-center">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{t.coach.score}</p>
          <p className={cn('text-6xl font-bold tabular-nums', scoreColor(metrics.score))} data-testid="coach-score">{metrics.score ?? '—'}</p>
          <p className="text-xs text-muted-foreground">{delta === null ? t.coach.first : t.coach.vsLast(delta)}</p>
        </div>
        <div className="min-w-56 flex-1 space-y-2">
          {(['pitch', 'timing', 'stability'] as const).map((k) => {
            const v = metrics.skills?.[k] ?? null
            return (
              <div key={k} className="flex items-center gap-3 text-sm">
                <span className="w-24 text-muted-foreground">{t.coach.skills[k]}</span>
                <div className="h-2 flex-1 overflow-hidden rounded bg-muted"><div className={cn('h-full', scoreBg(v))} style={{ width: `${v ?? 0}%` }} /></div>
                <span className="w-8 text-right tabular-nums">{v ?? '—'}</span>
              </div>
            )
          })}
          <p className="text-xs text-muted-foreground">{t.coach.sung(Math.round(metrics.sung * 100))}</p>
        </div>
      </div>
      {notes.map((n) => <p key={n} className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">{n}</p>)}
      <AdviceCard takeId={take.id} initial={metrics.advice} />

      <section className="space-y-3">
        <h2 className="text-lg font-medium">{t.coach.problemsTitle}</h2>
        {metrics.problems.length === 0 && <p className="text-muted-foreground">{t.coach.noProblems}</p>}
        <ol className="space-y-3">
          {metrics.problems.slice(0, 3).map((p, i) => {
            const text = t.coach.problems[p.kind] ?? { title: p.kind, tip: '' }
            return (
              <li key={p.kind} className="space-y-2 rounded-lg border bg-surface p-4">
                <p className="font-medium"><span className="mr-2 text-brand">{i + 1}.</span>{text.title}</p>
                <p className="text-xs text-muted-foreground">{problemMeasure(p)}</p>
                <p className="text-sm">{text.tip}</p>
                {p.phrases.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted-foreground">{t.coach.inPhrases}:</span>
                    {p.phrases.map((ix) => {
                      const ph = phrases.find((x) => x.index === ix)
                      return ph ? (
                        <button key={ix} type="button" className="max-w-56 truncate rounded-full border px-2 py-0.5 text-xs hover:bg-accent" onClick={() => select(ix)}>
                          {ph.text || `${ph.s.toFixed(0)}s`}
                        </button>
                      ) : null
                    })}
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      </section>

      {suggestions.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-medium">{t.coach.drills.suggested}</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {suggestions.map((s) => (
              <li key={s.kind} className="flex items-start gap-3 rounded-lg border bg-surface p-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{s.kind === 'practice' ? t.coach.practice.title[s.mode ?? 'slow'] : t.coach.drills.names[s.kind]}</p>
                  <p className="text-xs text-muted-foreground">{s.kind === 'practice' ? t.coach.practice.why[s.mode ?? 'slow'] : t.coach.drills.why[s.kind]}</p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => (s.kind === 'practice' ? onPractice(s) : onDrill(s))}>
                  {s.kind === 'practice' ? <Repeat /> : <Dumbbell />}{t.coach.drills.start}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {metrics.diction && <DictionCard diction={metrics.diction} onPhrase={select} />}

      <section className="space-y-3">
        <h2 className="text-lg font-medium">{t.coach.phrasesTitle}</h2>
        <ul className="flex flex-wrap gap-1.5">
          {phrases.map((p) => (
            <li key={p.index}>
              <button
                type="button"
                title={p.cause ? t.coach.problems[p.cause]?.title : undefined}
                onClick={() => select(p.index)}
                className={cn('max-w-64 truncate rounded-lg border px-2 py-1 text-left text-sm', p.index === selected && 'ring-2 ring-brand')}
              >
                <span className={cn('mr-2 inline-block w-7 text-right font-bold tabular-nums', scoreColor(p.score))}>{p.score ?? '—'}</span>
                {p.text || `${p.s.toFixed(0)}s`}
              </button>
            </li>
          ))}
        </ul>
        {phrase && (
          <div className="space-y-3 rounded-lg border bg-surface p-4">
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-auto font-medium">{phrase.text}</p>
              {phraseHistory && phraseHistory.scores.length > 1 && (
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Sparkline values={phraseHistory.scores.map((s) => s.score)} label={t.coach.evolution.phraseTrend(phraseHistory.scores.length)} />
                  {phraseHistory.best_take === take.id ? <span className="text-success">{t.coach.evolution.newRecord}</span> : t.coach.evolution.bestPhrase(phraseHistory.best)}
                </span>
              )}
              {phrase.cause && <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">{t.coach.problems[phrase.cause]?.title}</span>}
            </div>
            {take.curves && <PhraseChart user={take.curves.user} original={take.curves.ref} start={phrase.s - 0.3} end={phrase.e + 0.3} octave={metrics.octave} ghost={ghost?.curves && ghost.id === ghostId ? { curve: ghost.curves.user, octave: (ghost.metrics as Metrics).octave ?? 0 } : null} />}
            {ghostId !== null && ghost && <p className="text-xs text-muted-foreground">{t.coach.evolution.ghost}</p>}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={!engine.buffers} onClick={() => void listen('original', phrase)}>{playing === 'original' ? <Pause /> : <Headphones />}{t.coach.original}</Button>
              <Button size="sm" variant="secondary" onClick={() => void listen('you', phrase)}>{playing === 'you' ? <Pause /> : <User />}{t.coach.you}</Button>
              <Button size="sm" variant="secondary" disabled={!engine.buffers || slowed} title={slowed ? t.coach.practice.noBothSlow : undefined} onClick={() => void listen('both', phrase)}>{playing === 'both' ? <Pause /> : <Play />}{t.coach.both}</Button>
              {phraseHistory && phraseHistory.first_take !== take.id && (
                <Button size="sm" variant="secondary" onClick={() => void listen('first', phrase)}>{playing === 'first' ? <Pause /> : <Play />}{t.coach.evolution.firstTime}</Button>
              )}
              {phraseHistory && phraseHistory.best_take !== take.id && phraseHistory.best_take !== phraseHistory.first_take && (
                <Button size="sm" variant="secondary" onClick={() => void listen('best', phrase)}>{playing === 'best' ? <Pause /> : <Play />}{t.coach.evolution.bestTime}</Button>
              )}
              <Button size="sm" className="ml-auto" onClick={() => onRetry(phrase)}><Mic /><RotateCcw className="-ml-1" />{t.coach.retryPhrase}</Button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
