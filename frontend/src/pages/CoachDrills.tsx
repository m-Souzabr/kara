import { ArrowLeft, Dumbbell } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { getTake, listExercises, saveExercise, type ExerciseRun, type TakeDetail } from '@/api/coach'
import { DRILL_KINDS, highestReached, nextLevel, planDrill, scoreDrill, suggest, type DrillKind, type RepResult } from '@/coach/drills'
import { midiToNoteName } from '@/pitch/notes'
import { scoreColor } from '@/coach/score'
import { DrillRunner } from '@/components/coach/DrillRunner'
import { Button, buttonVariants } from '@/components/ui/button'
import { t } from '@/i18n/pt-BR'
import { cn } from '@/lib/utils'
import { usePlayer } from '@/store/player'
import { useActiveProfile } from '@/store/profile'

const DEFAULT_RANGE = { low: 50, high: 65 }

/** Coach exercises (issue #15, phase 2): catalogue with levels, and the runner. */
export function CoachDrills() {
  const profile = useActiveProfile()
  const [params, setParams] = useSearchParams()
  const kind = (DRILL_KINDS as string[]).includes(params.get('kind') ?? '') ? (params.get('kind') as DrillKind) : null
  const takeId = Number(params.get('take')) || null
  const [runs, setRuns] = useState<ExerciseRun[]>([])
  const [take, setTake] = useState<TakeDetail | null>(null)
  const [round, setRound] = useState(0)
  const [result, setResult] = useState<{ score: number; passed: boolean; reps: RepResult[]; reached: number | null } | null>(null)

  // Exercises use the shared audio context: never leave a paused song that would resume with it.
  useEffect(() => {
    const st = usePlayer.getState()
    if (st.queue.length) st.exitQueue()
    if (st.song) st.close()
  }, [])

  useEffect(() => {
    if (!profile) return
    listExercises(profile.id).then(setRuns).catch(() => setRuns([]))
  }, [profile])
  useEffect(() => {
    if (!takeId) return setTake(null)
    getTake(takeId).then(setTake).catch(() => setTake(null))
  }, [takeId])

  const range = profile?.low_midi != null && profile.high_midi != null ? { low: profile.low_midi, high: profile.high_midi } : DEFAULT_RANGE
  const suggestion = useMemo(() => (take && kind ? suggest(take).find((s) => s.kind === kind) ?? null : null), [take, kind])
  const level = kind ? nextLevel(runs, kind) : 1
  const drill = useMemo(
    () => (kind ? planDrill(kind, level, { ...range, targets: suggestion?.targets, pairs: suggestion?.pairs, zone: suggestion?.zone, songId: take?.song_id ?? null }) : null),
    // round: a new plan for "again"
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind, level, range.low, range.high, suggestion, take, round],
  )

  async function finish(reps: RepResult[]) {
    if (!drill || !profile) return
    const score = scoreDrill(reps)
    const reached = drill.kind === 'range' ? highestReached(reps) : null
    // Range: passing means holding a note above the saved range; elsewhere the score decides.
    const passed = drill.kind === 'range' ? reached !== null && reached > range.high : score >= drill.pass
    setResult({ score, passed, reps, reached })
    try {
      const run = await saveExercise({
        profile_id: profile.id, song_id: drill.songId ?? null, kind: drill.kind, level: drill.level, score, passed,
        details: { reps: reps.map((r) => ({ score: r.score, cents: r.cents, attack: r.attack ?? null, drift: r.drift ?? null, seconds: r.seconds ?? null, rate: r.rate ?? null, depth: r.depth ?? null })), take: takeId, reached },
      })
      setRuns((rs) => [run, ...rs])
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const lastOf = (k: DrillKind) => runs.find((r) => r.kind === k)
  const open = (k: DrillKind | null) => {
    setResult(null)
    const next = new URLSearchParams(params)
    if (k) next.set('kind', k)
    else next.delete('kind')
    setParams(next)
  }

  return (
    <section className="space-y-5">
      <div className="flex items-center gap-3">
        <Link to={take ? `/coach/${take.song_id}?take=${take.id}` : '/coach'} aria-label={t.coach.drills.back} title={t.coach.drills.back} className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}><ArrowLeft /></Link>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Dumbbell className="text-brand" />{t.coach.drills.title}</h1>
      </div>
      {profile?.low_midi == null && <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">{t.coach.drills.noRange}</p>}
      {take && <p className="text-sm text-muted-foreground">{t.coach.drills.fromSong(take.song_title ?? '')}</p>}

      {drill && !result && (
        <DrillRunner key={`${drill.kind}-${drill.level}-${round}`} drill={drill} onDone={(r) => void finish(r)} onCancel={() => open(null)} />
      )}

      {drill && result && (
        <div className="space-y-3 rounded-lg border bg-surface p-5 text-center">
          <p className="text-sm uppercase tracking-wide text-muted-foreground">{t.coach.drills.result} · {t.coach.drills.names[drill.kind]} · {t.coach.drills.level(drill.level)}</p>
          <p className={cn('text-6xl font-bold tabular-nums', scoreColor(result.score))}>{result.score}</p>
          <p className="text-xs text-muted-foreground">{t.coach.drills.needed(drill.pass)}</p>
          <p className={result.passed ? 'text-success' : 'text-warning'}>{result.passed ? t.coach.drills.passed : t.coach.drills.failed}</p>
          {drill.kind === 'range' && result.reached !== null && (
            <div className="space-y-2 text-sm">
              <p>{t.coach.drills.reached(midiToNoteName(result.reached))}</p>
              {result.reached > range.high && (
                <>
                  <p className="text-muted-foreground">{t.coach.drills.newTop(midiToNoteName(result.reached))}</p>
                  <Link to="/minha-voz" className={buttonVariants({ size: 'sm', variant: 'secondary' })}>{t.coach.drills.updateRange}</Link>
                </>
              )}
            </div>
          )}
          <div className="flex justify-center gap-2">
            <Button onClick={() => { setResult(null); setRound((r) => r + 1) }}>{t.coach.drills.again}</Button>
            <Button variant="secondary" onClick={() => open(null)}>{t.coach.drills.back}</Button>
          </div>
        </div>
      )}

      {!kind && (
        <>
          <p className="text-muted-foreground">{t.coach.drills.intro}</p>
          <ul className="grid gap-3 sm:grid-cols-2">
            {DRILL_KINDS.map((k) => {
              const last = lastOf(k)
              return (
                <li key={k} className="flex flex-col gap-2 rounded-lg border bg-surface p-4">
                  <div className="flex items-baseline gap-2">
                    <p className="font-medium">{t.coach.drills.names[k]}</p>
                    <span className="text-xs text-muted-foreground">{t.coach.drills.level(nextLevel(runs, k))}</span>
                    {last && <span className={cn('ml-auto text-xs', scoreColor(last.score))}>{t.coach.drills.lastScore(last.score)}</span>}
                  </div>
                  <p className="flex-1 text-sm text-muted-foreground">{t.coach.drills.why[k]}</p>
                  <Button size="sm" className="self-start" onClick={() => open(k)}><Dumbbell />{t.coach.drills.start}</Button>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}
