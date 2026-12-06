import { describe, expect, it } from 'vitest'
import { pitchScale } from './pitchScale'

const note = (midi: number) => ({ t: 0, d: 1, midi })

describe('pitchScale', () => {
  it('pads the melody range and follows the transposition', () => {
    const notes = [48, 55, 60, 64, 67].map(note)
    expect(pitchScale(notes, 0)).toEqual([46, 69])
    expect(pitchScale(notes, 2)).toEqual([48, 71])
  })

  it('never collapses to a flat line', () => {
    const [low, high] = pitchScale([note(60), note(60)], 0)
    expect(high - low).toBeGreaterThanOrEqual(10)
  })
})
