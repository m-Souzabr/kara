/** Pure calibration logic for "Minha voz" (plan 10.1): accept readings, find stable notes, take percentiles. */

export const MIN_CLARITY = 0.9
export const MIN_RMS = 0.01
export const MIN_HZ = 60
export const MAX_HZ = 1200
export const STABLE_MS = 200
export const STABLE_TOLERANCE = 0.5 // semitones
export const MIN_USEFUL_RANGE = 7 // semitones; narrower means the calibration probably failed

export interface Reading {
  /** Milliseconds since capture started. */
  t: number
  midi: number
}

/** Whether a raw detector output should be trusted as a sung pitch. */
export function acceptReading(hz: number, clarity: number, rms: number): boolean {
  return clarity >= MIN_CLARITY && rms >= MIN_RMS && hz >= MIN_HZ && hz <= MAX_HZ
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/**
 * Stable notes: runs of consecutive readings staying within ±0.5 semitone of the run's
 * first reading for at least 200 ms. One value (the run median) per note.
 */
export function stableNotes(readings: Reading[], maxGapMs = 150): number[] {
  const notes: number[] = []
  let run: Reading[] = []
  const flush = () => {
    if (run.length > 1 && run[run.length - 1].t - run[0].t >= STABLE_MS) notes.push(median(run.map((r) => r.midi)))
    run = []
  }
  for (const r of readings) {
    const last = run[run.length - 1]
    const continues = last && r.t - last.t <= maxGapMs && Math.abs(r.midi - run[0].midi) <= STABLE_TOLERANCE
    if (continues) run.push(r)
    else {
      flush()
      run = [r]
    }
  }
  flush()
  return notes
}

/** Linear-interpolated percentile (p in 0..100). */
export function percentile(values: number[], p: number): number {
  if (!values.length) return NaN
  const s = [...values].sort((a, b) => a - b)
  const pos = ((s.length - 1) * p) / 100
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return s[lo] + (s[hi] - s[lo]) * (pos - lo)
}

/** Lowest comfortable note: 10th percentile of stable notes, rounded. */
export const lowMidiFrom = (notes: number[]): number | null => (notes.length ? Math.round(percentile(notes, 10)) : null)
/** Highest comfortable note: 90th percentile of stable notes, rounded. */
export const highMidiFrom = (notes: number[]): number | null => (notes.length ? Math.round(percentile(notes, 90)) : null)

export const rangeLooksTooNarrow = (low: number, high: number) => high - low < MIN_USEFUL_RANGE
