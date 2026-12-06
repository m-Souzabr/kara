import type { Progress } from '@/api/coach'
import { t } from '@/i18n/pt-BR'
import { cn } from '@/lib/utils'

const ORDER = ['pitch', 'timing', 'stability', 'attack', 'ear', 'breath'] as const

/**
 * Skill profile: one meter per skill (current level = mean of the last 5 measures) with a tick
 * where it was before, and the change in words. Bars read more precisely than a radar.
 */
export function SkillBars({ skills }: { skills: Progress['skills'] }) {
  return (
    <ul className="space-y-3">
      {ORDER.map((k) => {
        const s = skills[k]
        const delta = s.value !== null && s.previous !== null ? s.value - s.previous : null
        return (
          <li key={k} className="grid grid-cols-[7rem_1fr_6.5rem] items-center gap-3 text-sm">
            <span className="text-muted-foreground">{t.coach.evolution.skills[k]}</span>
            <div className="relative h-3 rounded-full bg-muted" title={s.value === null ? t.coach.evolution.noData : `${s.value}`}>
              {s.value !== null && <div className="absolute inset-y-0 left-0 rounded-full bg-brand" style={{ width: `${s.value}%` }} />}
              {s.previous !== null && (
                <div className="absolute -inset-y-1 w-0.5 rounded bg-foreground/70" style={{ left: `calc(${s.previous}% - 1px)` }} aria-label={t.coach.evolution.before(s.previous)} />
              )}
            </div>
            <span className="text-right tabular-nums">
              {s.value === null ? (
                <span className="text-xs text-muted-foreground">{t.coach.evolution.noData}</span>
              ) : (
                <>
                  <strong>{s.value}</strong>
                  {delta !== null && (
                    <span className={cn('ml-1.5 text-xs', delta > 0 ? 'text-success' : delta < 0 ? 'text-danger' : 'text-muted-foreground')}>
                      {delta > 0 ? '▲' : delta < 0 ? '▼' : '='} {Math.abs(delta)}
                    </span>
                  )}
                </>
              )}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** Tiny trend line of a phrase's scores (oldest -> newest); the last point is marked. */
export function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return null
  const w = 96
  const h = 24
  const x = (i: number) => 2 + (i / (values.length - 1)) * (w - 4)
  const y = (v: number) => h - 3 - (v / 100) * (h - 6)
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
  const last = values[values.length - 1]
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-6 w-24" role="img" aria-label={label}>
      <path d={d} fill="none" stroke="var(--accent)" strokeWidth={1.5} strokeLinejoin="round" />
      <circle cx={x(values.length - 1)} cy={y(last)} r={2.5} fill="var(--accent)" />
    </svg>
  )
}
