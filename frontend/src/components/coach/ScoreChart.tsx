import { useMemo, useRef, useState } from 'react'
import type { TimelinePoint } from '@/api/coach'
import { t } from '@/i18n/pt-BR'

const SERIES = [
  { key: 'pitch', color: 'var(--series-1)' },
  { key: 'timing', color: 'var(--series-2)' },
  { key: 'stability', color: 'var(--series-3)' },
] as const

const W = 760
const H = 240
const PAD = { l: 34, r: 116, t: 12, b: 26 }

const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })

/** Skills per take over time (one line per skill, shared 0-100 axis), with crosshair tooltip and a table view. */
export function ScoreChart({ points }: { points: TimelinePoint[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const n = points.length
  const x = (i: number) => PAD.l + (n <= 1 ? (W - PAD.l - PAD.r) / 2 : (i / (n - 1)) * (W - PAD.l - PAD.r))
  const y = (v: number) => PAD.t + (1 - v / 100) * (H - PAD.t - PAD.b)

  const lines = useMemo(
    () =>
      SERIES.map((s) => {
        const pts = points.map((p, i) => [i, p[s.key]] as const).filter((q): q is readonly [number, number] => q[1] !== null)
        const d = pts.map(([i, v], k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
        const last = pts[pts.length - 1]
        return { ...s, d, pts, last }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [points],
  )

  // Direct labels at the line ends, nudged apart so they never overlap.
  const labels = useMemo(() => {
    const ls = lines.filter((l) => l.last).map((l) => ({ key: l.key, color: l.color, y: y(l.last![1]), v: l.last![1] }))
    ls.sort((a, b) => a.y - b.y)
    for (let i = 1; i < ls.length; i++) if (ls[i].y - ls[i - 1].y < 14) ls[i].y = ls[i - 1].y + 14
    return ls
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines])

  function onMove(e: React.PointerEvent) {
    const box = svg.current?.getBoundingClientRect()
    if (!box || n === 0) return
    const px = ((e.clientX - box.left) / box.width) * W
    const i = n <= 1 ? 0 : Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * (n - 1))
    setHover(Math.max(0, Math.min(n - 1, i)))
  }

  const hp = hover !== null ? points[hover] : null
  const tipLeft = hover !== null ? (x(hover) / W) * 100 : 0

  return (
    <figure className="space-y-2">
      <div className="flex flex-wrap gap-4 text-sm" aria-hidden>
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5 text-muted-foreground">
            <span className="inline-block h-0.5 w-4 rounded" style={{ background: s.color }} />{t.coach.skills[s.key]}
          </span>
        ))}
      </div>
      <div className="relative">
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="w-full touch-none select-none" role="img" aria-label={t.coach.evolution.chartLabel} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          {[0, 50, 100].map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="var(--border)" strokeWidth={1} />
              <text x={PAD.l - 6} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--muted-foreground)">{v}</text>
            </g>
          ))}
          {n > 0 && <text x={x(0)} y={H - 6} fontSize={11} textAnchor={n > 1 ? 'start' : 'middle'} fill="var(--muted-foreground)">{day(points[0].at)}</text>}
          {n > 1 && <text x={x(n - 1)} y={H - 6} fontSize={11} textAnchor="end" fill="var(--muted-foreground)">{day(points[n - 1].at)}</text>}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} stroke="var(--muted-foreground)" strokeOpacity={0.5} strokeWidth={1} />}
          {lines.map((l) => <path key={l.key} d={l.d} fill="none" stroke={l.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
          {lines.map((l) =>
            l.pts.map(([i, v]) => (
              <circle key={`${l.key}-${i}`} cx={x(i)} cy={y(v)} r={hover === i ? 5 : n <= 12 ? 4 : 0} fill={l.color} stroke="var(--surface)" strokeWidth={2} />
            )),
          )}
          {labels.map((l) => (
            <g key={l.key}>
              <text x={W - PAD.r + 8} y={l.y + 4} fontSize={12} fill="var(--foreground)">{l.v}</text>
              <text x={W - PAD.r + 32} y={l.y + 4} fontSize={11} fill="var(--muted-foreground)">{t.coach.skills[l.key]}</text>
            </g>
          ))}
        </svg>
        {hp && (
          <div className="pointer-events-none absolute bottom-8 z-10 min-w-40 -translate-x-1/2 rounded-lg border bg-surface-raised p-2 text-xs shadow-lg" style={{ left: `${Math.min(80, Math.max(20, tipLeft))}%` }}>
            <p className="font-medium">{hp.song_title}</p>
            <p className="mb-1 text-muted-foreground">{new Date(hp.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · {t.coach.score} {hp.score}</p>
            {SERIES.map((s) => (
              <p key={s.key} className="flex items-center gap-2">
                <span className="inline-block size-2 rounded-full" style={{ background: s.color }} />
                <span className="flex-1 text-muted-foreground">{t.coach.skills[s.key]}</span>
                <span className="tabular-nums">{hp[s.key] ?? '—'}</span>
              </p>
            ))}
          </div>
        )}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">{t.coach.evolution.table}</summary>
        <table className="mt-2 w-full text-left text-xs">
          <thead className="text-muted-foreground">
            <tr><th className="py-1">{t.coach.evolution.when}</th><th>{t.coach.evolution.song}</th><th>{t.coach.score}</th>{SERIES.map((s) => <th key={s.key}>{t.coach.skills[s.key]}</th>)}</tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.id} className="border-t">
                <td className="py-1">{new Date(p.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
                <td>{p.song_title}</td>
                <td className="tabular-nums">{p.score}</td>
                {SERIES.map((s) => <td key={s.key} className="tabular-nums">{p[s.key] ?? '—'}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}
