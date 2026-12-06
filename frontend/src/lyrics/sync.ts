import type { AlignedLine, LyricLine } from '@/api/songs'

/** Blank (instrumental) lines start at least this long after the previous sung line ends. */
const AFTER_SUNG_S = 0.3

/**
 * Line start times on the audio clock. Aligned lines start where their first letter is sung (the
 * manual lyrics offset does not apply: the times come from the audio itself); other lines use
 * the LRC time plus the offset. Times never go backwards.
 */
export function syncLines(lines: LyricLine[], align: (AlignedLine | null)[] | null | undefined, offsetMs: number): LyricLine[] {
  let last = 0
  let lastEnd = 0
  return lines.map((line, i) => {
    const a = align?.[i] ?? null
    let t = a ? a.s : line.t + offsetMs / 1000
    if (!a && line.text.trim() === '' && lastEnd > 0) t = Math.max(t, lastEnd + AFTER_SUNG_S)
    t = Math.max(t, last)
    last = t
    if (a) lastEnd = a.e
    return { t, text: line.text }
  })
}

/** Whether the song has letter-level timing for its current lyrics. */
export const hasAlignment = (align: (AlignedLine | null)[] | null | undefined) => !!align?.some((a) => a !== null)
