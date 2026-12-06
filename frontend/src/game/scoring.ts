/**
 * Game-mode scoring (issue #13). Pure logic: compares what was sung (mic frames) with the
 * expected note contour of the original vocals.
 *
 * Final score = 50 % pitch + 50 % follow-along (both 0..1, weighted by note duration):
 *   - presence: how much of the note's duration had voice (>= 70 % counts as full);
 *   - onset: entering more than ONSET_FREE_S late costs up to the full onset share;
 *   - pitch: fraction of voiced frames within the tolerance of the (transposed) expected note,
 *     octave-insensitive (singing the same note an octave away is fine).
 * Every lost point is attributed to one reason; the biggest one is the "main reason".
 */
import type { LyricLine, TimedNote } from '@/api/songs'
import type { Problem, Reason, ReasonKind } from '@/api/scores'

export const FRAME_S = 0.05
/** Fraction of a note that must have voice to count as "sung" at all. */
export const SUNG_MIN = 0.3
/** Fraction of a note with voice that counts as fully present (consonants make gaps). */
export const PRESENCE_FULL = 0.7
/** Entering up to this late is fine. */
export const ONSET_FREE_S = 0.2
/** From the free window to a total onset loss. */
export const ONSET_SPAN_S = 0.6
/** Below this many points lost, the verdict is "no weak points". */
export const PERFECT_LOSS = 5
export const MIN_SCORED_NOTES = 3

export interface SungFrame {
  /** Song time in seconds (microphone latency already removed). */
  t: number
  midi: number
}

export interface ScoreInput {
  notes: TimedNote[]
  /** Voiced frames only, sorted by time. */
  frames: SungFrame[]
  /** Transposition in semitones: the expected notes move with the key. */
  shift: number
  /** Allowed distance in semitones. */
  tolerance: number
  lines?: LyricLine[]
  lyricsOffsetMs?: number
  /** Only notes that ended by this song time are scored (live score); default: all. */
  until?: number
}

export interface ScoreResult {
  score: number
  pitch: number
  follow: number
  scoredNotes: number
  reason: Reason | null
  problems: Problem[]
  hasData: boolean
}

/** Signed semitone distance folded into [-6, 6): octaves do not matter. */
export function foldedDiff(sung: number, expected: number): number {
  return ((((sung - expected + 6) % 12) + 12) % 12) - 6
}

function lowerBound(frames: SungFrame[], t: number): number {
  let lo = 0
  let hi = frames.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (frames[mid].t < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

type Bucket = ReasonKind

interface NoteLoss {
  note: TimedNote
  losses: Partial<Record<Bucket, number>>
}

export function scoreSong(input: ScoreInput): ScoreResult {
  const { frames, shift, tolerance } = input
  const until = input.until ?? Infinity
  const all = [...input.notes].sort((a, b) => a.t - b.t)
  const notes = all.filter((n) => n.t + n.d <= until)
  const totalDur = notes.reduce((s, n) => s + n.d, 0)
  if (notes.length < MIN_SCORED_NOTES || totalDur <= 0) {
    return { score: 0, pitch: 0, follow: 0, scoredNotes: notes.length, reason: null, problems: [], hasData: false }
  }
  const registerSplit = median(all.map((n) => n.midi))

  let pitchSum = 0
  let followSum = 0
  const perNote: NoteLoss[] = []

  for (const note of notes) {
    const w = note.d / totalDur // this note's share of 1
    const end = note.t + note.d
    const from = lowerBound(frames, note.t - ONSET_FREE_S)
    const inside: SungFrame[] = []
    let first: SungFrame | undefined
    for (let i = from; i < frames.length && frames[i].t <= end; i++) {
      first ??= frames[i]
      if (frames[i].t >= note.t) inside.push(frames[i])
    }
    const presence = Math.min(1, (inside.length * FRAME_S) / note.d)
    const losses: NoteLoss['losses'] = {}
    if (presence < SUNG_MIN) {
      // Not sung: both halves of this note's score are lost to silence.
      losses.silence = w * 100
      perNote.push({ note, losses })
      continue
    }
    const present = Math.min(1, presence / PRESENCE_FULL)
    const delay = Math.max(0, (first?.t ?? note.t) - note.t)
    const onset = 1 - Math.min(1, Math.max(0, (delay - ONSET_FREE_S) / ONSET_SPAN_S))
    followSum += w * present * onset
    // Voice missing only because the singer came in late is "late", not "silence".
    const presentOnTime = Math.min(1, (presence + Math.min(delay, note.d) / note.d) / PRESENCE_FULL)
    losses.silence = w * 50 * (1 - presentOnTime)
    losses.late = w * 50 * (presentOnTime - present * onset)

    const expected = note.midi + shift
    const diffs = inside.map((f) => foldedDiff(f.midi, expected))
    const good = diffs.filter((d) => Math.abs(d) <= tolerance).length
    const accuracy = diffs.length ? good / diffs.length : 0
    pitchSum += w * accuracy
    const wrong = diffs.filter((d) => Math.abs(d) > tolerance)
    if (wrong.length) {
      const sharp = wrong.reduce((s, d) => s + d, 0) > 0
      const high = note.midi >= registerSplit
      losses[`${sharp ? 'sharp' : 'flat'}_${high ? 'high' : 'low'}` as Bucket] = w * 50 * (1 - accuracy)
    }
    perNote.push({ note, losses })
  }

  const score = Math.round(Math.min(100, Math.max(0, 50 * pitchSum + 50 * followSum)))
  const totals = new Map<Bucket, number>()
  for (const { losses } of perNote) for (const [k, v] of Object.entries(losses)) totals.set(k as Bucket, (totals.get(k as Bucket) ?? 0) + v)
  let best: Bucket | null = null
  for (const [k, v] of totals) if (best === null || v > totals.get(best)!) best = k
  const bestLoss = best ? totals.get(best)! : 0

  let reason: Reason | null = null
  let problems: Problem[] = []
  if (best === null || 100 - score < PERFECT_LOSS || bestLoss < 1) {
    reason = { kind: 'perfect', loss: round1(100 - score), where: null }
  } else {
    reason = { kind: best, loss: round1(bestLoss), where: whereMostly(perNote, best, all) }
    problems = worstLines(perNote, best, input.lines ?? [], input.lyricsOffsetMs ?? 0)
  }
  return {
    score, pitch: Math.round(pitchSum * 100), follow: Math.round(followSum * 100),
    scoredNotes: notes.length, reason, problems, hasData: true,
  }
}

const round1 = (n: number) => Math.round(n * 10) / 10

/** start / middle / end when >= 60 % of the reason's loss falls in that third of the sung span. */
function whereMostly(perNote: NoteLoss[], kind: Bucket, all: TimedNote[]): Reason['where'] {
  const first = all[0].t
  const last = all[all.length - 1].t + all[all.length - 1].d
  const span = Math.max(last - first, 1)
  const thirds = [0, 0, 0]
  let total = 0
  for (const { note, losses } of perNote) {
    const v = losses[kind] ?? 0
    thirds[Math.min(2, Math.floor(((note.t - first) / span) * 3))] += v
    total += v
  }
  if (total <= 0) return null
  const top = thirds.indexOf(Math.max(...thirds))
  return thirds[top] / total >= 0.6 ? (['start', 'middle', 'end'] as const)[top] : null
}

/** Up to 3 lyric lines (or time spots without lyrics) that lost the most points for `kind`. */
function worstLines(perNote: NoteLoss[], kind: Bucket, lines: LyricLine[], offsetMs: number): Problem[] {
  const starts = lines.map((l) => l.t + offsetMs / 1000)
  const byLine = new Map<number, { loss: number; t: number }>()
  for (const { note, losses } of perNote) {
    const loss = losses[kind] ?? 0
    if (loss <= 0) continue
    let idx = -1
    for (let i = 0; i < starts.length && starts[i] <= note.t + 0.05; i++) idx = i
    const key = idx >= 0 ? idx : -1 - Math.floor(note.t / 10) // no lyrics: group by 10 s block
    const cur = byLine.get(key) ?? { loss: 0, t: idx >= 0 ? starts[idx] : Math.floor(note.t / 10) * 10 }
    cur.loss += loss
    byLine.set(key, cur)
  }
  return [...byLine.entries()]
    .sort((a, b) => b[1].loss - a[1].loss)
    .slice(0, 3)
    .map(([key, v]) => ({ t: round1(v.t), text: key >= 0 ? lines[key].text.trim() : '', loss: round1(v.loss) }))
    .sort((a, b) => a.t - b.t)
}
