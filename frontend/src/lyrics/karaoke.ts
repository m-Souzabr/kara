import type { LyricLine, TimedNote, TimedWord } from '@/api/songs'
import { splitSyllables } from './syllables'

export interface Syllable {
  text: string
  start: number
  end: number
}

export interface KaraokeWord {
  syllables: Syllable[]
}

export interface KaraokeLine {
  words: KaraokeWord[]
  /** true when the times come from Whisper words, false when estimated inside the line. */
  exact: boolean
}

/** Seconds a syllable "costs" when estimating, per letter. */
const SEC_PER_LETTER = 0.1
/** Whisper may mark a word slightly before the LRC line stamp. */
const EARLY_S = 0.4

const letters = (text: string) => Math.max(1, Array.from(text).filter((c) => /\p{L}|\p{N}/u.test(c)).length)

/** Split [start, end] among pieces proportionally to their letter count. */
function distribute(pieces: string[], start: number, end: number): Syllable[] {
  const weights = pieces.map(letters)
  const total = weights.reduce((a, b) => a + b, 0)
  let cursor = start
  return pieces.map((text, i) => {
    const s = cursor
    cursor += ((end - start) * weights[i]) / total
    return { text, start: s, end: i === pieces.length - 1 ? end : cursor }
  })
}

/**
 * Timed syllables for line `idx`.
 *
 * Line starts are shifted by the lyrics offset (that is what the user adjusts to line the lyrics
 * up with the audio). Whisper words already are audio times, so they are not shifted: after the
 * user fixes the offset, lines and words agree, and so does the pitch line (also audio time).
 * Without Whisper words the time inside the line is estimated from the letters.
 */
export function buildLine(lines: LyricLine[], idx: number, words: TimedWord[], offsetMs: number, notes: TimedNote[] = []): KaraokeLine | null {
  const line = lines[idx]
  const tokens = line?.text.split(/\s+/).filter(Boolean) ?? []
  if (!line || tokens.length === 0) return null
  const start = line.t + offsetMs / 1000
  const nextStart = lines[idx + 1] ? lines[idx + 1].t + offsetMs / 1000 : Infinity

  const heard = words.filter((w) => w.s >= start - EARLY_S && w.s < nextStart - EARLY_S)
  if (heard.length > 0) {
    const spanEnd = Math.min(heard[heard.length - 1].e, nextStart)
    if (heard.length === tokens.length) {
      return {
        exact: true,
        words: tokens.map((tok, i) => ({ syllables: distribute(splitSyllables(tok), heard[i].s, Math.max(heard[i].e, heard[i].s + 0.05)) })),
      }
    }
    return { exact: true, words: spreadWords(tokens, heard[0].s, Math.max(spanEnd, heard[0].s + 0.2)) }
  }

  // No Whisper words: the sung notes of the vocals stem tell when the line is really sung.
  const sung = notes.filter((n) => n.t >= start - EARLY_S && n.t < nextStart - EARLY_S)
  if (sung.length > 0) return { exact: true, words: fromNotes(tokens, sung, nextStart) }

  const total = tokens.reduce((n, tok) => n + letters(tok), 0)
  const guess = Math.max(1, total * SEC_PER_LETTER)
  return { exact: false, words: spreadWords(tokens, start, Math.min(nextStart, start + guess)) }
}

/**
 * Syllables onto the sung notes: with at least as many notes as syllables, each syllable starts
 * on its own group of notes; otherwise the line's sung span is shared by letters.
 */
function fromNotes(tokens: string[], sung: TimedNote[], nextStart: number): KaraokeWord[] {
  const pieces = tokens.map(splitSyllables)
  const count = pieces.reduce((n, p) => n + p.length, 0)
  const spanStart = sung[0].t
  const spanEnd = Math.min(sung[sung.length - 1].t + sung[sung.length - 1].d, nextStart)
  if (sung.length < count) return spreadWords(tokens, spanStart, Math.max(spanEnd, spanStart + 0.2))
  const starts: number[] = []
  const ends: number[] = []
  for (let i = 0; i < count; i++) {
    const first = Math.floor((i * sung.length) / count)
    const last = Math.max(first, Math.floor(((i + 1) * sung.length) / count) - 1)
    starts.push(sung[first].t)
    ends.push(sung[last].t + sung[last].d)
  }
  let k = 0
  return pieces.map((syls) => ({
    syllables: syls.map((text) => {
      const start = starts[k]
      // A syllable lasts until the next one starts (sustained through short gaps), the last until its note ends.
      const end = Math.max(k + 1 < count ? starts[k + 1] : ends[k], start + 0.05)
      k++
      return { text, start, end }
    }),
  }))
}

function spreadWords(tokens: string[], start: number, end: number): KaraokeWord[] {
  const weights = tokens.map(letters)
  const total = weights.reduce((a, b) => a + b, 0)
  let cursor = start
  return tokens.map((tok, i) => {
    const s = cursor
    cursor += ((end - start) * weights[i]) / total
    return { syllables: distribute(splitSyllables(tok), s, i === tokens.length - 1 ? end : cursor) }
  })
}

/** How much of a syllable has been sung at `pos`: 0..1 (linear fill). */
export function fill(s: Syllable, pos: number): number {
  if (pos <= s.start) return 0
  if (pos >= s.end) return 1
  return (pos - s.start) / (s.end - s.start)
}
