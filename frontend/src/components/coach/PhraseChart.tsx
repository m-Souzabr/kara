import { useMemo } from 'react'
import type { CurvePoint } from '@/api/coach'
import { midiToNoteName } from '@/pitch/notes'
import { t } from '@/i18n/pt-BR'

const W = 1000
const H = 220
const PAD = 34

/** Pitch over time for one phrase: the original singer (grey line) and the take (coloured by distance). */
export function PhraseChart({ user, original, start, end, octave, ghost }: { user: CurvePoint[]; original: CurvePoint[]; start: number; end: number; octave: number; ghost?: { curve: CurvePoint[]; octave: number } | null }) {
  const data = useMemo(() => {
    const inside = (p: CurvePoint) => p[0] >= start && p[0] <= end
    const r = original.filter(inside)
    const u = user.filter(inside).map(([tt, m]) => [tt, m === null ? null : m - 12 * octave] as CurvePoint)
    const refAt = new Map(r.map(([tt, m]) => [Math.round(tt * 50), m]))
    const g = ghost ? ghost.curve.filter(inside).map(([tt, m]) => [tt, m === null ? null : m - 12 * ghost.octave] as CurvePoint) : []
    const values = [...r, ...u].map((p) => p[1]).filter((m): m is number => m !== null)
    if (values.length === 0) return null
    const lo = Math.floor(Math.min(...values)) - 1
    const hi = Math.ceil(Math.max(...values)) + 1
    const x = (tt: number) => PAD + ((tt - start) / Math.max(0.1, end - start)) * (W - PAD - 8)
    const y = (m: number) => H - 14 - ((m - lo) / Math.max(1, hi - lo)) * (H - 28)
    const trace = (curve: CurvePoint[]) => {
      const out: string[] = []
      let current = ''
      for (const [tt, m] of curve) {
        if (m === null || m < lo || m > hi) {
          if (current) out.push(current)
          current = ''
        } else current += `${current ? 'L' : 'M'}${x(tt).toFixed(1)},${y(m).toFixed(1)}`
      }
      if (current) out.push(current)
      return out
    }
    const paths = trace(r)
    const ghostPaths = trace(g)
    const dots = u
      .filter((p): p is [number, number] => p[1] !== null)
      .map(([tt, m]) => {
        const target = refAt.get(Math.round(tt * 50))
        const off = target == null ? null : Math.abs(m - target) * 100
        const color = off === null ? 'var(--muted-foreground)' : off <= 35 ? 'var(--success)' : off <= 80 ? 'var(--warning)' : 'var(--danger)'
        return { cx: x(tt), cy: y(m), color }
      })
    const grid = []
    for (let m = Math.ceil(lo); m <= hi; m++) if (m % 12 === 0 || m % 12 === 4 || m % 12 === 7) grid.push({ m, y: y(m) })
    return { paths, dots, grid, ghostPaths }
  }, [user, original, start, end, octave, ghost])

  if (!data) return null
  return (
    <figure className="space-y-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-48 w-full rounded-lg border bg-background" role="img" aria-label={t.coach.chartLegend}>
        {data.grid.map((g) => (
          <g key={g.m}>
            <line x1={PAD} x2={W} y1={g.y} y2={g.y} stroke="var(--border)" strokeWidth={1} />
            <text x={2} y={g.y + 4} fontSize={13} fill="var(--muted-foreground)">{midiToNoteName(g.m)}</text>
          </g>
        ))}
        {data.paths.map((d, i) => <path key={i} d={d} fill="none" stroke="var(--muted-foreground)" strokeOpacity={0.55} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />)}
        {data.ghostPaths.map((d, i) => <path key={`g${i}`} d={d} fill="none" stroke="var(--foreground)" strokeOpacity={0.7} strokeWidth={1.5} strokeDasharray="5 4" />)}
        {data.dots.map((d, i) => <circle key={i} cx={d.cx} cy={d.cy} r={2.6} fill={d.color} />)}
      </svg>
      <figcaption className="text-xs text-muted-foreground">{t.coach.chartLegend}</figcaption>
    </figure>
  )
}
