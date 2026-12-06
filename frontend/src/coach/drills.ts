/**
 * Coach exercises (issue #15, phase 2). Pure: plans (what to play, what to sing) and scoring of
 * the sung readings, plus suggestions built from a take's diagnosis and the difficulty level.
 *
 * Each exercise has a measurable target and 5 levels: two passes in a row go up a level, two
 * misses in a row go down.
 */
import type { NoteResult, Problem, TakeDetail } from '@/api/coach'

export type DrillKind = 'warmup' | 'long_note' | 'attack' | 'interval' | 'ear' | 'breath'
export const DRILL_KINDS: DrillKind[] = ['warmup', 'long_note', 'attack', 'interval', 'ear', 'breath']
export const MAX_LEVEL = 5

export interface Tone {
  midi: number
  /** Start (s) relative to the phase start. */
  t: number
  d: number
}

/** One repetition: optionally listen first, then sing (the targets, timed from the sing start). */
export interface Rep {
  listen: Tone[]
  /** Silence between the end of the listening part and the singing (ear training grows it). */
  gap: number
  sing: Tone[]
  /** The reference also plays while singing (warm-up scales). */
  along: boolean
  /** Seconds of singing to capture. */
  duration: number
}

export interface Drill {
  kind: DrillKind
  level: number
  reps: Rep[]
  /** Score needed to pass this level. */
  pass: number
  /** Breath: seconds to sustain. */
  seconds?: number
  songId?: string | null
}

export interface Reading {
  /** Seconds since the sing phase started. */
  t: number
  midi: number | null
  level: number
}

export interface RepResult {
  score: number
  /** Median cents from the target(s), octave-folded; null when nothing was sung. */
  cents: number | null
  /** Fraction of the time in tune (±30 cents). */
  inTune: number
  /** Attack: cents of the first 150 ms relative to the steady part (negative = scoop). */
  attack?: number | null
  /** Long note: pitch change from the first to the last third (cents). */
  drift?: number | null
  /** Breath: seconds of continuous sound. */
  seconds?: number
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const median = (v: number[]) => {
  if (!v.length) return 0
  const s = [...v].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const credit = (cents: number) => clamp01(1 - (Math.abs(cents) - 30) / 70)

/** Cents from target, folded to the nearest octave (singing an octave lower is fine). */
export function foldedCents(midi: number, target: number): number {
  const d = (((midi - target) % 12) + 18) % 12 - 6
  return d * 100
}

/** Keeps a note inside the singer's range by moving it whole octaves. */
export function fitRange(midi: number, low: number, high: number): number {
  let m = midi
  while (m > high && m - 12 >= low - 2) m -= 12
  while (m < low && m + 12 <= high + 2) m += 12
  return m
}

// -- plans -----------------------------------------------------------------------------------

const LONG_HOLD_S = [3, 4, 5, 6, 8]
const PASS = [60, 65, 70, 75, 80]
const BREATH_S = [10, 15, 20, 25, 30]
const EAR_GAP_S = [0.5, 1, 2, 3, 4]

const lvl = (level: number) => Math.min(MAX_LEVEL, Math.max(1, Math.round(level)))
const pick = <T,>(arr: T[], level: number) => arr[lvl(level) - 1]

/** Default targets when there is no take: comfortable notes in the middle of the range. */
export function rangeNotes(low: number, high: number, count = 5): number[] {
  const lo = low + 2
  const hi = Math.max(lo, high - 3)
  return Array.from({ length: count }, (_, i) => Math.round(lo + ((hi - lo) * (i + 0.5)) / count))
}

export function planDrill(kind: DrillKind, level: number, opts: { low: number; high: number; targets?: number[]; pairs?: [number, number][]; songId?: string | null }): Drill {
  const L = lvl(level)
  const { low, high } = opts
  const targets = (opts.targets?.length ? opts.targets : rangeNotes(low, high)).map((m) => fitRange(Math.round(m), low, high))
  const base = { kind, level: L, pass: pick(PASS, L), songId: opts.songId ?? null }
  switch (kind) {
    case 'long_note': {
      const hold = pick(LONG_HOLD_S, L)
      return { ...base, reps: targets.slice(0, 4).map((m) => ({ listen: [{ midi: m, t: 0, d: 1.2 }], gap: 0.3, sing: [{ midi: m, t: 0, d: hold }], along: false, duration: hold + 0.8 })) }
    }
    case 'attack': {
      const ref = L >= 4 ? 0.4 : 0.8
      return { ...base, reps: [...targets, ...targets].slice(0, 6).map((m) => ({ listen: [{ midi: m, t: 0, d: ref }], gap: 0.4, sing: [{ midi: m, t: 0, d: 0.8 }], along: false, duration: 1.6 })) }
    }
    case 'interval': {
      const pairs = opts.pairs?.length
        ? opts.pairs.map(([a, b]) => [fitRange(a, low, high), fitRange(b, low, high)] as [number, number])
        : targets.map((m, i) => [m, fitRange(m + [2, 3, 4, 5, 7][(i + L) % 5] * (i % 2 ? -1 : 1), low, high)] as [number, number])
      const d = L >= 4 ? 0.6 : 0.9
      return {
        ...base,
        reps: pairs.slice(0, 5).map(([a, b]) => ({
          listen: [{ midi: a, t: 0, d }, { midi: b, t: d + 0.1, d }],
          gap: 0.4,
          sing: [{ midi: a, t: 0, d: d + 0.2 }, { midi: b, t: d + 0.2, d: d + 0.2 }],
          along: false,
          duration: 2 * (d + 0.2) + 0.8,
        })),
      }
    }
    case 'ear': {
      const gap = pick(EAR_GAP_S, L)
      return { ...base, reps: targets.slice(0, 5).map((m) => ({ listen: [{ midi: m, t: 0, d: 0.8 }], gap, sing: [{ midi: m, t: 0, d: 1.5 }], along: false, duration: 2.3 })) }
    }
    case 'warmup': {
      // 5-note scales (1-2-3-4-5-4-3-2-1) sung along, rising a semitone each time.
      const step = L >= 3 ? 0.3 : 0.4
      const shape = [0, 2, 4, 5, 7, 5, 4, 2, 0]
      const reps: Rep[] = []
      const span = L >= 4 ? 0 : 2 // higher levels reach closer to the top of the range
      for (let root = low + 1; root + 7 <= high - span && reps.length < 6; root += 2) {
        const sing = shape.map((s, i) => ({ midi: root + s, t: i * step, d: step }))
        reps.push({ listen: [], gap: 0.8, sing, along: true, duration: shape.length * step + 0.5 })
      }
      return { ...base, pass: pick([55, 60, 65, 70, 75], L), reps }
    }
    case 'breath': {
      const seconds = pick(BREATH_S, L)
      return { ...base, seconds, pass: 100, reps: [{ listen: [], gap: 0.5, sing: [], along: false, duration: seconds + 5 }] }
    }
  }
}

// -- scoring ---------------------------------------------------------------------------------

/** First sung reading: the singer's own entry (reaction time is not an error here). */
const onsetOf = (rs: Reading[]) => rs.find((r) => r.midi !== null)?.t ?? null

function windowCents(rs: Reading[], from: number, to: number, target: number): number[] {
  return rs.filter((r) => r.midi !== null && r.t >= from && r.t < to).map((r) => foldedCents(r.midi!, target))
}

export function scoreRep(drill: Drill, rep: Rep, readings: Reading[]): RepResult {
  if (drill.kind === 'breath') {
    const levels = readings.map((r) => r.level).sort((a, b) => a - b)
    const floor = levels[Math.floor(levels.length * 0.1)] ?? 0 // room noise
    const threshold = Math.max(0.04, floor * 2.5)
    let best = 0
    let start: number | null = null
    let lastLoud = -1
    for (const r of readings) {
      if (r.level >= threshold) {
        if (start === null || r.t - lastLoud > 0.3) start = r.t
        lastLoud = r.t
        best = Math.max(best, r.t - start)
      }
    }
    const target = drill.seconds ?? 10
    return { score: Math.round(100 * clamp01(best / target)), cents: null, inTune: 0, seconds: Math.round(best * 10) / 10 }
  }

  const on = onsetOf(readings)
  if (on === null) return { score: 0, cents: null, inTune: 0 }
  const all: number[] = []
  let inTuneFrames = 0
  let totalFrames = 0
  const perNote: number[] = []
  for (const tone of rep.sing) {
    // Notes are timed from the singer's entry, with a little slack at both ends.
    const from = on + tone.t + 0.12
    const to = on + tone.t + tone.d - 0.05
    const c = windowCents(readings, from, to, tone.midi)
    const expected = Math.max(1, Math.round((to - from) / 0.05))
    totalFrames += expected
    inTuneFrames += c.filter((x) => Math.abs(x) <= 30).length
    all.push(...c)
    const voiced = Math.min(1, c.length / expected)
    perNote.push(c.length ? (c.reduce((s, x) => s + credit(x), 0) / c.length) * Math.min(1, voiced / 0.6) : 0)
  }
  const result: RepResult = {
    score: Math.round(100 * (perNote.reduce((a, b) => a + b, 0) / Math.max(1, perNote.length))),
    cents: all.length ? Math.round(median(all)) : null,
    inTune: totalFrames ? Math.round((100 * inTuneFrames) / totalFrames) / 100 : 0,
  }

  if (drill.kind === 'attack') {
    const target = rep.sing[0].midi
    const first = windowCents(readings, on, on + 0.15, target)
    const steady = windowCents(readings, on + 0.2, on + 0.8, target)
    if (first.length >= 2 && steady.length >= 3) {
      const attack = Math.round(median(first) - median(steady))
      result.attack = attack
      // Half for landing on the note, half for landing there directly.
      result.score = Math.round(result.score * 0.5 + 50 * clamp01(1 - (Math.abs(attack) - 25) / 75))
    }
  }
  if (drill.kind === 'long_note') {
    const target = rep.sing[0].midi
    const hold = rep.sing[0].d
    const a = windowCents(readings, on + 0.3, on + 0.3 + (hold - 0.3) / 3, target)
    const b = windowCents(readings, on + hold - (hold - 0.3) / 3, on + hold, target)
    result.drift = a.length >= 3 && b.length >= 3 ? Math.round(median(b) - median(a)) : null
    result.score = Math.round(100 * result.inTune * 0.7 + result.score * 0.3)
  }
  return result
}

export function scoreDrill(results: RepResult[]): number {
  return results.length ? Math.round(results.reduce((s, r) => s + r.score, 0) / results.length) : 0
}

// -- levels ----------------------------------------------------------------------------------

export interface RunLike {
  kind: string
  level: number
  passed: boolean
  created_at: string
}

/** Level to play next, from this exercise's past runs (newest first, as the API returns them). */
export function nextLevel(runs: RunLike[], kind: DrillKind): number {
  const mine = runs.filter((r) => r.kind === kind)
  if (!mine.length) return 1
  const [last, before] = mine
  if (last.passed && before?.passed && before.level === last.level) return Math.min(MAX_LEVEL, last.level + 1)
  if (!last.passed && before && !before.passed && before.level === last.level) return Math.max(1, last.level - 1)
  return last.level
}

// -- suggestions from a diagnosis -----------------------------------------------------------

export interface Suggestion {
  kind: DrillKind | 'practice'
  /** Problem it addresses. */
  problem: string | null
  targets?: number[]
  pairs?: [number, number][]
  /** Practice: phrases (lyrics line indexes) and how. */
  phrases?: number[]
  mode?: 'echo' | 'fade' | 'slow'
}

const uniq = (v: number[]) => [...new Set(v.map((m) => Math.round(m)))]

function notesOf(take: TakeDetail, problem: Problem, filter: (n: NoteResult) => boolean): NoteResult[] {
  return take.notes.filter((n) => n.phrase !== null && problem.phrases.includes(n.phrase) && filter(n))
}

/** Exercises for the main problems of a take, using the song's own notes (in the singer's octave). */
export function suggest(take: TakeDetail): Suggestion[] {
  const metrics = take.metrics as { problems?: Problem[]; octave?: number }
  const octave = metrics.octave ?? 0
  const inVoice = (m: number) => m + 12 * octave
  const out: Suggestion[] = []
  for (const p of (metrics.problems ?? []).slice(0, 3)) {
    const k = p.kind
    if (k === 'scoop' || k === 'overshoot') {
      const ns = notesOf(take, p, (n) => !!n.flags?.includes(k))
      out.push({ kind: 'attack', problem: k, targets: uniq(ns.map((n) => inVoice(n.midi))).slice(0, 5) })
    } else if (k === 'unstable' || k === 'flat_end' || k === 'sharp_end' || k === 'short') {
      const ns = notesOf(take, p, (n) => n.d >= 0.5).sort((a, b) => b.d - a.d)
      out.push({ kind: 'long_note', problem: k, targets: uniq(ns.map((n) => inVoice(n.midi))).slice(0, 4) })
      if (k === 'short') out.push({ kind: 'breath', problem: k })
    } else if (k.startsWith('flat') || k.startsWith('sharp')) {
      // The jumps the singer missed most, in the phrases where it happened.
      const ns = take.notes.filter((n) => n.phrase !== null && p.phrases.includes(n.phrase))
      const pairs: { pair: [number, number]; miss: number }[] = []
      for (let i = 1; i < ns.length; i++) {
        const a = ns[i - 1]
        const b = ns[i]
        if (b.t - (a.t + a.d) > 0.6 || Math.round(a.midi) === Math.round(b.midi)) continue
        pairs.push({ pair: [inVoice(a.midi), inVoice(b.midi)], miss: Math.abs(b.cents ?? 0) + Math.abs(a.cents ?? 0) })
      }
      pairs.sort((x, y) => y.miss - x.miss)
      out.push({ kind: 'interval', problem: k, pairs: pairs.slice(0, 5).map((x) => [Math.round(x.pair[0]), Math.round(x.pair[1])]) })
      if (k.endsWith('_high') || k.endsWith('_low')) {
        const ns2 = notesOf(take, p, (n) => (k.endsWith('_high') ? n.midi >= (p.from_midi ?? 0) : n.midi <= (p.to_midi ?? 999)))
        out.push({ kind: 'long_note', problem: k, targets: uniq(ns2.map((n) => inVoice(n.midi))).slice(0, 4) })
      } else {
        out.push({ kind: 'ear', problem: k, targets: uniq(ns.map((n) => inVoice(n.midi))).slice(0, 5) })
      }
    } else if (k === 'late' || k === 'early') {
      out.push({ kind: 'practice', problem: k, phrases: p.phrases.slice(0, 2), mode: 'fade' })
    } else if (k === 'missed') {
      out.push({ kind: 'practice', problem: k, phrases: p.phrases.slice(0, 2), mode: 'echo' })
    }
  }
  if (!out.some((s) => s.kind === 'practice') && metrics.problems?.length) {
    const worst = metrics.problems[0].phrases[0]
    if (worst !== undefined) out.push({ kind: 'practice', problem: metrics.problems[0].kind, phrases: [worst], mode: 'slow' })
  }
  // Drop empty song-based suggestions (no notes found); dedupe by kind.
  const seen = new Set<string>()
  return out.filter((s) => {
    if ((s.kind === 'attack' || s.kind === 'long_note' || s.kind === 'ear') && !s.targets?.length) return false
    if (s.kind === 'interval' && !s.pairs?.length) return false
    if (seen.has(s.kind)) return false
    seen.add(s.kind)
    return true
  })
}
