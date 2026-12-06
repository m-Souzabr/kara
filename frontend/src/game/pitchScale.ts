import type { TimedNote } from '@/api/songs'

/** Stable vertical scale for the whole song (2nd..98th percentile of the notes, plus the key shift). */
export function pitchScale(notes: TimedNote[], shift: number): [number, number] {
  const sorted = notes.map((n) => n.midi).sort((a, b) => a - b)
  const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))]
  let low = at(0.02) + shift - 2
  let high = at(0.98) + shift + 2
  if (high - low < 10) {
    const mid = (high + low) / 2
    low = mid - 5
    high = mid + 5
  }
  return [low, high]
}
