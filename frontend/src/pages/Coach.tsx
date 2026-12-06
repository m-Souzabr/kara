import { Dumbbell, GraduationCap, Mic, TrendingUp } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { listTakes, type TakeSummary } from '@/api/coach'
import { listSongs, type Song } from '@/api/songs'
import { scoreColor } from '@/coach/score'
import { CalibrationCard } from '@/components/coach/CalibrationCard'
import { TodayPlan } from '@/components/coach/TodayPlan'
import { buttonVariants } from '@/components/ui/button'
import { t } from '@/i18n/pt-BR'
import { cn } from '@/lib/utils'
import { useActiveProfile } from '@/store/profile'

const average = (v: number[]) => (v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null)

/** Coach home (issue #15): calibration, songs to rehearse with their best/last score, recent takes. */
export function Coach() {
  const profile = useActiveProfile()
  const [songs, setSongs] = useState<Song[] | null>(null)
  const [takes, setTakes] = useState<TakeSummary[]>([])

  useEffect(() => {
    listSongs().then(setSongs).catch((e: Error) => toast.error(e.message))
  }, [])
  useEffect(() => {
    if (!profile) return
    listTakes(profile.id).then(setTakes).catch(() => setTakes([]))
  }, [profile])

  const stats = useMemo(() => {
    const by = new Map<string, { count: number; best: number | null; last: number | null }>()
    for (const tk of [...takes].reverse()) {
      const s = by.get(tk.song_id) ?? { count: 0, best: null, last: null }
      s.count++
      if (tk.score !== null) {
        s.best = Math.max(s.best ?? 0, tk.score)
        s.last = tk.score
      }
      by.set(tk.song_id, s)
    }
    return by
  }, [takes])

  const ready = takes.filter((x) => x.score !== null)
  const recentAvg = average(ready.slice(0, 5).map((x) => x.score!))
  const olderAvg = ready.length > 5 ? average(ready.slice(5, 10).map((x) => x.score!)) : null
  const playable = (songs ?? []).filter((s) => s.status === 'ready')

  return (
    <section className="space-y-6">
      <div className="space-y-2">
        <h1 className="flex items-center gap-2 text-2xl font-bold"><GraduationCap className="text-brand" />{t.coach.title}{profile && <span className="text-base font-normal text-muted-foreground">· {profile.name}</span>}</h1>
        <p className="text-muted-foreground">{t.coach.intro}</p>
        <p className="text-sm text-warning">{t.coach.headphones}</p>
      </div>

      {profile && <TodayPlan profileId={profile.id} />}

      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <CalibrationCard />
        <Link to="/coach/treino" className="flex flex-col justify-center gap-1 rounded-lg border bg-surface p-4 hover:bg-accent">
          <span className="flex items-center gap-2 font-medium"><Dumbbell className="size-4 text-brand" />{t.coach.drills.title}</span>
          <span className="max-w-56 text-sm text-muted-foreground">{t.coach.drills.why.warmup}</span>
        </Link>
      </div>

      {recentAvg !== null && (
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-lg border bg-surface p-4">
          <p><span className="text-muted-foreground">{t.coach.progress.recent}: </span><strong className={cn('text-2xl tabular-nums', scoreColor(recentAvg))}>{recentAvg}</strong></p>
          {olderAvg !== null && <p className="text-sm text-muted-foreground">{t.coach.progress.before(olderAvg, recentAvg - olderAvg)}</p>}
          <Link to="/coach/evolucao" className={cn(buttonVariants({ size: 'sm', variant: 'secondary' }), 'ml-auto self-center')}><TrendingUp />{t.coach.evolution.open}</Link>
        </div>
      )}

      <div className="space-y-2">
        <h2 className="text-lg font-medium">{t.coach.songs}</h2>
        {songs !== null && playable.length === 0 && <p className="text-muted-foreground">{t.coach.noSongs}</p>}
        <ul className="divide-y rounded-lg border bg-surface">
          {playable.map((song) => {
            const s = stats.get(song.id)
            return (
              <li key={song.id} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{song.title}</p>
                  <p className="truncate text-sm text-muted-foreground">{song.artist}{s ? ` · ${t.coach.takes(s.count)}` : ''}</p>
                </div>
                {s?.best != null && (
                  <span className="text-right text-sm">
                    <span className="text-muted-foreground">{t.coach.best} </span><strong className={cn('tabular-nums', scoreColor(s.best))}>{s.best}</strong>
                    <span className="ml-3 text-muted-foreground">{t.coach.last} </span><strong className={cn('tabular-nums', scoreColor(s.last))}>{s.last}</strong>
                  </span>
                )}
                <Link to={`/coach/${song.id}`} className={buttonVariants({ size: 'sm' })}><Mic />{t.coach.open}</Link>
              </li>
            )
          })}
        </ul>
      </div>

      <div className="space-y-2">
        <h2 className="text-lg font-medium">{t.coach.recent}</h2>
        {takes.length === 0 && <p className="text-sm text-muted-foreground">{t.coach.noTakes}</p>}
        <ul className="divide-y rounded-lg border bg-surface">
          {takes.slice(0, 8).map((tk) => (
            <li key={tk.id}>
              <Link to={`/coach/${tk.song_id}?take=${tk.id}`} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-accent">
                <span className={cn('w-10 text-right text-lg font-bold tabular-nums', scoreColor(tk.score))}>{tk.score ?? '—'}</span>
                <span className="min-w-0 flex-1 truncate">{tk.song_title}</span>
                <span className="text-muted-foreground">{new Date(tk.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
