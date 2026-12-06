import { describe, expect, it } from 'vitest'
import type { TimedNote } from '@/api/songs'
import { foldedDiff, FRAME_S, scoreSong, type SungFrame } from './scoring'

/** 12 one-second notes alternating 60 (low) / 72 (high), starting at t=0. */
const notes: TimedNote[] = Array.from({ length: 12 }, (_, i) => ({ t: i * 1.5, d: 1, midi: i % 2 ? 72 : 60 }))

/** Perfect singing of the given notes; `edit` can drop, detune or delay each. */
function sing(edit: (n: TimedNote, i: number) => { midi?: number; delay?: number; skip?: boolean } = () => ({})): SungFrame[] {
  const frames: SungFrame[] = []
  notes.forEach((n, i) => {
    const e = edit(n, i)
    if (e.skip) return
    for (let t = n.t + (e.delay ?? 0); t < n.t + n.d; t += FRAME_S) frames.push({ t, midi: e.midi ?? n.midi })
  })
  return frames
}

const run = (frames: SungFrame[], extra: Partial<Parameters<typeof scoreSong>[0]> = {}) =>
  scoreSong({ notes, frames, shift: 0, tolerance: 1, ...extra })

describe('foldedDiff', () => {
  it('ignores octaves and keeps the sign', () => {
    expect(foldedDiff(72, 60)).toBe(0)
    expect(foldedDiff(61, 60)).toBe(1)
    expect(foldedDiff(59.5, 60)).toBe(-0.5)
    expect(foldedDiff(48.5, 60)).toBeCloseTo(0.5)
  })
})

describe('scoreSong', () => {
  it('gives 100 and "perfect" to a perfect performance', () => {
    const r = run(sing())
    expect(r.score).toBe(100)
    expect(r.reason?.kind).toBe('perfect')
    expect(r.problems).toEqual([])
  })

  it('gives 0 when nothing was sung, blaming silence', () => {
    const r = run([])
    expect(r.score).toBe(0)
    expect(r.reason?.kind).toBe('silence')
    expect(r.hasData).toBe(true)
  })

  it('accepts the same notes an octave away', () => {
    expect(run(sing((n) => ({ midi: n.midi - 12 }))).score).toBe(100)
  })

  it('follows the transposition', () => {
    expect(run(sing(), { shift: 2 }).score).toBeLessThan(60) // sang the original key while the song is +2
    expect(run(sing((n) => ({ midi: n.midi + 2 })), { shift: 2 }).score).toBe(100)
  })

  it('names flat singing in the high notes', () => {
    const r = run(sing((n) => (n.midi > 66 ? { midi: n.midi - 2.5 } : {})))
    expect(r.reason?.kind).toBe('flat_high')
    expect(r.pitch).toBeLessThan(100)
    expect(r.follow).toBe(100)
  })

  it('names sharp singing in the low notes', () => {
    expect(run(sing((n) => (n.midi < 66 ? { midi: n.midi + 3 } : {}))).reason?.kind).toBe('sharp_low')
  })

  it('tolerance decides what is in tune', () => {
    const slightlyOff = sing((n) => ({ midi: n.midi + 1.5 }))
    expect(run(slightlyOff, { tolerance: 1 }).score).toBe(50)
    expect(run(slightlyOff, { tolerance: 2 }).score).toBe(100)
  })

  it('names lateness when every entrance is slow', () => {
    const r = run(sing(() => ({ delay: 0.6 })))
    expect(r.reason?.kind).toBe('late')
    expect(r.pitch).toBe(100)
    expect(r.follow).toBeLessThan(100)
  })

  it('names silence in the final stretch', () => {
    const r = run(sing((_, i) => ({ skip: i >= 8 })))
    expect(r.reason?.kind).toBe('silence')
    expect(r.reason?.where).toBe('end')
    expect(r.score).toBeLessThan(75)
  })

  it('lists the lyric lines that hurt most', () => {
    const lines = [{ t: 0, text: 'primeira' }, { t: 6, text: 'segunda' }, { t: 12, text: 'terceira' }]
    const r = run(sing((n) => ({ skip: n.t >= 6 && n.t < 12 })), { lines })
    expect(r.problems[0].text).toBe('segunda')
  })

  it('honours the lyrics offset when locating lines', () => {
    const lines = [{ t: -1, text: 'a' }, { t: 5, text: 'b' }, { t: 11, text: 'c' }]
    const r = run(sing((n) => ({ skip: n.t >= 6 && n.t < 12 })), { lines, lyricsOffsetMs: 1000 })
    expect(r.problems[0].text).toBe('b')
  })

  it('scores only the notes that have ended (live score)', () => {
    const r = run(sing(), { until: 5.5 })
    expect(r.scoredNotes).toBe(4)
    expect(r.score).toBe(100)
  })

  it('has no data for songs without a contour', () => {
    expect(scoreSong({ notes: [], frames: [], shift: 0, tolerance: 1 }).hasData).toBe(false)
  })
})
