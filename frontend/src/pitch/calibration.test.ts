import { describe, expect, it } from 'vitest'
import { acceptReading, highMidiFrom, lowMidiFrom, percentile, rangeLooksTooNarrow, stableNotes, type Reading } from './calibration'

/** Sing `midi` for `ms` milliseconds, sampled every 50 ms starting at `from`. */
const sing = (midi: number, ms: number, from: number): Reading[] =>
  Array.from({ length: Math.floor(ms / 50) + 1 }, (_, i) => ({ t: from + i * 50, midi: midi + (i % 2 ? 0.1 : -0.1) }))

describe('acceptReading', () => {
  it('requires clarity, level and a human frequency range', () => {
    expect(acceptReading(220, 0.95, 0.05)).toBe(true)
    expect(acceptReading(220, 0.85, 0.05)).toBe(false)
    expect(acceptReading(220, 0.95, 0.001)).toBe(false)
    expect(acceptReading(40, 0.95, 0.05)).toBe(false)
    expect(acceptReading(1500, 0.95, 0.05)).toBe(false)
  })
})

describe('stableNotes', () => {
  it('keeps notes held >= 200 ms and drops short blips', () => {
    const readings = [...sing(50, 400, 0), ...sing(55, 100, 500), ...sing(60, 300, 700)]
    const notes = stableNotes(readings)
    expect(notes).toHaveLength(2)
    expect(notes[0]).toBeCloseTo(50, 0)
    expect(notes[1]).toBeCloseTo(60, 0)
  })
  it('splits a run when the pitch drifts more than half a semitone', () => {
    const readings = [...sing(50, 300, 0), ...sing(51, 300, 400)]
    expect(stableNotes(readings)).toHaveLength(2)
  })
  it('splits a run across a long silence gap', () => {
    const a = sing(50, 250, 0)
    const b = sing(50, 250, 2000)
    expect(stableNotes([...a, ...b])).toHaveLength(2)
  })
  it('returns nothing for no data', () => expect(stableNotes([])).toEqual([]))
})

describe('percentiles and range', () => {
  it('interpolates percentiles', () => {
    expect(percentile([1, 2, 3, 4, 5], 50)).toBe(3)
    expect(percentile([0, 10], 10)).toBeCloseTo(1)
    expect(percentile([7], 90)).toBe(7)
    expect(percentile([], 50)).toBeNaN()
  })
  it('takes p10 as the low note and p90 as the high note, rounded', () => {
    const notes = [40, 42, 44, 46, 48, 50, 52, 54, 56, 58]
    expect(lowMidiFrom(notes)).toBe(42)
    expect(highMidiFrom(notes)).toBe(56)
    expect(lowMidiFrom([])).toBeNull()
  })
  it('flags ranges narrower than 7 semitones', () => {
    expect(rangeLooksTooNarrow(50, 56)).toBe(true)
    expect(rangeLooksTooNarrow(50, 57)).toBe(false)
  })
})
