import type { LyricLine } from '@/api/songs'

/** A gap between two lines longer than this shows ♪ instead of an empty screen. */
export const LONG_GAP_S = 8
/** Assumed time a sung line stays on screen before a long gap's ♪ appears. */
const LINE_SUNG_S = 4
/** Dots start counting down this many seconds before the next line. */
export const DOTS_WINDOW_S = 3

const eff = (line: LyricLine, offsetMs: number) => line.t + offsetMs / 1000

/** Index of the last line whose (shifted) start is <= pos; -1 before the first line. */
export function currentIndex(lines: LyricLine[], pos: number, offsetMs: number): number {
  let lo = 0
  let hi = lines.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (eff(lines[mid], offsetMs) <= pos) {
      ans = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return ans
}

export interface Interlude {
  /** Show ♪ (and possibly dots) instead of / after the current line. */
  active: boolean
  /** Lit dots 0..3 when the next line is <= 3 s away, otherwise 0. */
  dots: number
}

const NONE: Interlude = { active: false, dots: 0 }

export function interlude(lines: LyricLine[], idx: number, pos: number, offsetMs: number): Interlude {
  const next = lines[idx + 1]
  if (idx < 0) {
    // Intro before the first line.
    if (!lines.length) return NONE
    const start = eff(lines[0], offsetMs)
    return start > LONG_GAP_S ? withDots(start - pos) : NONE
  }
  if (!next) return NONE
  const cur = lines[idx]
  const nextStart = eff(next, offsetMs)
  const curStart = eff(cur, offsetMs)
  const longGap = nextStart - curStart > LONG_GAP_S
  const blank = cur.text.trim() === ''
  if (blank || (longGap && pos > curStart + LINE_SUNG_S)) return withDots(nextStart - pos)
  return NONE
}

function withDots(remaining: number): Interlude {
  const dots = remaining <= DOTS_WINDOW_S ? Math.min(3, Math.max(1, Math.floor(DOTS_WINDOW_S + 1 - remaining))) : 0
  return { active: true, dots }
}
