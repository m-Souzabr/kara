import { CheckCircle2, Circle, ListChecks } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getPlan, type DailyPlan, type PlanStep } from '@/api/coach'
import { buttonVariants } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { t } from '@/i18n/pt-BR'
import { cn } from '@/lib/utils'

const KEY = 'kara.coach.planMinutes'
const LENGTHS = [10, 15, 20]

function stepLink(s: PlanStep): string {
  return s.kind === 'drill' ? `/coach/treino?kind=${s.drill}` : `/coach/${s.song_id}?phrases=${s.index}&mode=${s.mode}`
}

function stepTitle(s: PlanStep): string {
  return s.kind === 'drill' ? t.coach.drills.names[s.drill] ?? s.drill : t.coach.plan.phrase(s.song_title, s.text)
}

function stepWhy(s: PlanStep): string {
  if (s.kind === 'phrase') return `${t.coach.practice.title[s.mode]} · ${t.coach.plan.last(s.last)}`
  if (s.reason && t.coach.plan.reason[s.reason]) return t.coach.plan.reason[s.reason]
  const problem = s.reason ? t.coach.problems[s.reason] : null
  return problem ? t.coach.plan.forProblem(problem.title) : t.coach.drills.why[s.drill] ?? ''
}

/** Today's plan (issue #15, phase 4): warm-up, focused exercise, phrases due for review, challenge. */
export function TodayPlan({ profileId }: { profileId: number }) {
  const [minutes, setMinutes] = useState(() => Number(localStorage.getItem(KEY)) || 15)
  const [plan, setPlan] = useState<DailyPlan | null>(null)

  useEffect(() => {
    localStorage.setItem(KEY, String(minutes))
    getPlan(profileId, minutes).then(setPlan).catch(() => setPlan(null))
  }, [profileId, minutes])

  if (!plan) return null
  const total = plan.steps.length
  const phrases = plan.steps.filter((s) => s.kind === 'phrase').length
  return (
    <section className="space-y-3 rounded-lg border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="flex items-center gap-2 text-lg font-medium"><ListChecks className="size-5 text-brand" />{t.coach.plan.title}</h2>
        <div className="ml-auto flex items-center gap-1 text-sm" role="group" aria-label={t.coach.plan.length}>
          {LENGTHS.map((m) => (
            <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)} className={cn('rounded-lg border px-2 py-0.5', minutes === m ? 'border-brand bg-brand text-brand-foreground' : 'hover:bg-accent')}>
              {t.coach.plan.minutes(m)}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <Progress className="flex-1" value={(plan.done / Math.max(1, total)) * 100} aria-label={t.coach.plan.done(plan.done, total)} />
        <span>{t.coach.plan.done(plan.done, total)}</span>
      </div>
      {plan.plateau && <p className="text-sm text-warning">{t.coach.plan.plateau}</p>}
      <ol className="divide-y rounded-lg border">
        {plan.steps.map((s, i) => (
          <li key={i} className="flex items-center gap-3 px-3 py-2 text-sm">
            {s.done ? <CheckCircle2 className="size-5 shrink-0 text-success" aria-label="feito" /> : <Circle className="size-5 shrink-0 text-muted-foreground" aria-label="a fazer" />}
            <div className="min-w-0 flex-1">
              <p className={cn('truncate font-medium', s.done && 'text-muted-foreground line-through')}>{stepTitle(s)}</p>
              <p className="truncate text-xs text-muted-foreground">{stepWhy(s)} · {t.coach.plan.minutes(s.minutes)}</p>
            </div>
            <Link to={stepLink(s)} className={buttonVariants({ size: 'sm', variant: s.done ? 'ghost' : 'secondary' })}>{t.coach.plan.go}</Link>
          </li>
        ))}
      </ol>
      {plan.done === total && total > 0 && <p className="text-sm text-success">{t.coach.plan.allDone}</p>}
      {phrases === 0 && <p className="text-xs text-muted-foreground">{t.coach.plan.nothingDue}</p>}
      {plan.next_due && plan.due_total === 0 && <p className="text-xs text-muted-foreground">{t.coach.plan.nextDue(new Date(plan.next_due).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' }))}</p>}
    </section>
  )
}
