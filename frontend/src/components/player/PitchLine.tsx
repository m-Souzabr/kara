import { useEffect, useMemo, useRef } from 'react'
import type { TimedNote } from '@/api/songs'
import { engine } from '@/audio/engine'
import { foldedDiff } from '@/game/scoring'
import { pitchScale } from '@/game/pitchScale'
import { t } from '@/i18n/pt-BR'
import { recentFrames, useGame } from '@/store/game'

const PAST_S = 2.5
const FUTURE_S = 7.5
const NOTE_H = 9
/** Consecutive notes closer than this are joined by a line that shows the step up or down. */
const JOIN_GAP_S = 0.8

/**
 * Canvas with the song's melody scrolling right to left: bars are the expected notes, the lines
 * between them go up/down with the next note. The playhead is fixed at 25 % of the width. Notes
 * are audio times, so they stay aligned with the (offset-corrected) lyrics, and they move with
 * the transposition. In game mode the sung pitch is drawn on top.
 */
export function PitchLine({ notes, shift }: { notes: TimedNote[]; shift: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const scale = useMemo(() => pitchScale(notes, shift), [notes, shift])
  const live = useRef({ notes, shift, scale })
  useEffect(() => {
    live.current = { notes, shift, scale }
  }, [notes, shift, scale])

  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const ctx = el.getContext('2d')
    if (!ctx) return
    let raf = 0
    const css = getComputedStyle(el)
    const color = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback
    const accent = color('--accent', '#a855f7')
    const up = color('--success', '#22c55e')
    const down = color('--warning', '#f59e0b')
    const bad = color('--danger', '#ef4444')
    const muted = color('--muted-foreground', '#888')

    const draw = () => {
      const dpr = window.devicePixelRatio || 1
      const w = el.clientWidth
      const h = el.clientHeight
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr)
        el.height = Math.round(h * dpr)
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const { notes, shift, scale } = live.current
      const pos = engine.position()
      const nowX = w * (PAST_S / (PAST_S + FUTURE_S))
      const x = (t: number) => nowX + ((t - pos) / FUTURE_S) * (w - nowX)
      const xPast = (t: number) => nowX + ((t - pos) / PAST_S) * nowX
      const tx = (t: number) => (t < pos ? xPast(t) : x(t))
      const [low, high] = scale
      const y = (midi: number) => 6 + (1 - (midi + shift - low) / (high - low)) * (h - 12 - NOTE_H) + NOTE_H / 2
      const yExpected = (midi: number) => y(midi)

      const visible = notes.filter((n) => n.t + n.d >= pos - PAST_S && n.t <= pos + FUTURE_S)
      ctx.lineCap = 'round'
      // Step lines between neighbouring notes: green = next note higher, amber = lower.
      for (let i = 0; i + 1 < visible.length; i++) {
        const a = visible[i]
        const b = visible[i + 1]
        if (b.t - (a.t + a.d) > JOIN_GAP_S) continue
        const dy = b.midi - a.midi
        ctx.strokeStyle = Math.abs(dy) < 0.5 ? muted : dy > 0 ? up : down
        ctx.globalAlpha = a.t + a.d < pos ? 0.35 : 0.9
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(tx(a.t + a.d), yExpected(a.midi))
        ctx.lineTo(tx(b.t), yExpected(b.midi))
        ctx.stroke()
      }
      for (const n of visible) {
        const active = n.t <= pos && pos < n.t + n.d
        ctx.globalAlpha = n.t + n.d < pos ? 0.3 : active ? 1 : 0.65
        ctx.fillStyle = accent
        const x0 = tx(n.t)
        const x1 = Math.max(tx(n.t + n.d), x0 + 3)
        ctx.beginPath()
        ctx.roundRect(x0, yExpected(n.midi) - NOTE_H / 2, x1 - x0, NOTE_H, 4)
        ctx.fill()
      }
      // Sung pitch (game mode): green when inside the tolerance, red otherwise.
      const game = useGame.getState()
      if (game.jam) {
        ctx.globalAlpha = 1
        for (const f of recentFrames(pos - PAST_S, pos)) {
          const target = visible.find((n) => f.t >= n.t - 0.1 && f.t <= n.t + n.d + 0.1)
          if (!target) continue
          const diff = foldedDiff(f.midi, target.midi + shift)
          ctx.fillStyle = Math.abs(diff) <= game.tolerance ? up : bad
          ctx.beginPath()
          ctx.arc(xPast(f.t), yExpected(target.midi + diff), 3, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      ctx.globalAlpha = 1
      ctx.strokeStyle = muted
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(nowX, 0)
      ctx.lineTo(nowX, h)
      ctx.stroke()
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [])

  return <canvas ref={canvas} role="img" aria-label={t.karaoke.pitchLine} className="h-full w-full" />
}
