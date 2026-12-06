import { ArrowLeft, Flame, TrendingUp } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getProgress, type Progress } from '@/api/coach'
import { scoreColor } from '@/coach/score'
import { ScoreChart } from '@/components/coach/ScoreChart'
import { SkillBars } from '@/components/coach/SkillBars'
import { buttonVariants } from '@/components/ui/button'
import { t } from '@/i18n/pt-BR'
import { cn } from '@/lib/utils'
import { useActiveProfile } from '@/store/profile'

function Tile({ label, value, before, unit = '' }: { label: string; value: number | null; before?: number | null; unit?: string }) {
  const delta = value !== null && before != null ? value - before : null
  return (
    <div className="rounded-lg border bg-surface p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl font-bold tabular-nums">{value ?? '—'}{value !== null && unit}</p>
      {before !== undefined && (
        <p className={cn('text-xs', delta === null ? 'text-muted-foreground' : delta > 0 ? 'text-success' : delta < 0 ? 'text-danger' : 'text-muted-foreground')}>
          {delta === null ? t.coach.evolution.noPrevious : t.coach.evolution.vsWeek(delta)}
        </p>
      )}
    </div>
  )
}

/** Coach progress (issue #15, phase 3): weekly report, skill profile, skills over time, records per song. */
export function CoachProgress() {
  const profile = useActiveProfile()
  const [data, setData] = useState<Progress | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!profile) return
    getProgress(profile.id).then(setData).catch((e: Error) => setError(e.message))
  }, [profile])

  const w = data?.week
  const focus = w?.focus
  const focusText = focus ? t.coach.problems[focus.kind] : null

  return (
    <section className="space-y-6">
      <div className="flex items-center gap-3">
        <Link to="/coach" aria-label={t.coach.back} title={t.coach.back} className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}><ArrowLeft /></Link>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><TrendingUp className="text-brand" />{t.coach.evolution.title}{profile && <span className="text-base font-normal text-muted-foreground">· {profile.name}</span>}</h1>
      </div>
      {error && <p className="text-danger">{error}</p>}
      {!data && !error && <p className="text-muted-foreground">{t.common.loading}</p>}
      {data && w && (
        <>
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-medium">
              {t.coach.evolution.week}
              {w.streak > 0 && <span className="flex items-center gap-1 rounded-full border px-2 py-0.5 text-sm font-normal"><Flame className="size-4 text-warning" />{t.coach.evolution.streak(w.streak)}</span>}
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Tile label={t.coach.evolution.minutes} value={w.minutes} before={w.minutes_before} unit=" min" />
              <Tile label={t.coach.evolution.takes} value={w.takes} before={w.takes_before} />
              <Tile label={t.coach.evolution.exercises} value={w.exercises} before={w.exercises_before} />
              <Tile label={t.coach.evolution.avgScore} value={w.score} before={w.score_before} />
            </div>
            {focus && focusText && (
              <div className="space-y-1 rounded-lg border bg-surface p-4">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">{t.coach.evolution.focus}</p>
                <p className="font-medium">{focusText.title}</p>
                <p className="text-sm text-muted-foreground">{t.coach.evolution.focusCost(focus.points, focus.before)}</p>
                <p className="text-sm">{focusText.tip}</p>
                <Link to="/coach/treino" className={cn(buttonVariants({ size: 'sm', variant: 'secondary' }), 'mt-1')}>{t.coach.drills.title}</Link>
              </div>
            )}
            {data.plateau && (
              <div className="space-y-1 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm">
                <p className="font-medium">{t.coach.evolution.plateauTitle}</p>
                <p>{t.coach.evolution.plateau}</p>
              </div>
            )}
            {w.takes === 0 && w.exercises === 0 && <p className="text-sm text-muted-foreground">{t.coach.evolution.idle}</p>}
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-medium">{t.coach.evolution.profile}</h2>
            <p className="text-xs text-muted-foreground">{t.coach.evolution.profileHint}</p>
            <div className="rounded-lg border bg-surface p-4"><SkillBars skills={data.skills} /></div>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-medium">{t.coach.evolution.overTime}</h2>
            {data.timeline.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t.coach.noTakes}</p>
            ) : (
              <div className="rounded-lg border bg-surface p-4"><ScoreChart points={data.timeline} /></div>
            )}
          </section>

          {data.songs.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-medium">{t.coach.evolution.songs}</h2>
              <ul className="divide-y rounded-lg border bg-surface">
                {data.songs.map((s) => (
                  <li key={s.song_id}>
                    <Link to={`/coach/${s.song_id}?take=${s.best_take}`} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-accent">
                      <span className="min-w-0 flex-1 truncate font-medium">{s.song_title}</span>
                      <span className="text-muted-foreground">{t.coach.takes(s.takes)}</span>
                      <span className="tabular-nums text-muted-foreground">{s.first} → <strong className={scoreColor(s.best)}>{s.best}</strong></span>
                      <span className={cn('w-12 text-right text-xs tabular-nums', s.gain > 0 ? 'text-success' : 'text-muted-foreground')}>{s.gain > 0 ? `+${s.gain}` : '='}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {Object.keys(data.exercises).length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-medium">{t.coach.drills.title}</h2>
              <ul className="grid gap-2 sm:grid-cols-3">
                {Object.entries(data.exercises).map(([kind, e]) => (
                  <li key={kind} className="rounded-lg border bg-surface p-3 text-sm">
                    <p className="font-medium">{t.coach.drills.names[kind] ?? kind}</p>
                    <p className="text-muted-foreground">{t.coach.drills.level(e.level)} · {t.coach.drills.lastScore(e.score)}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </section>
  )
}
