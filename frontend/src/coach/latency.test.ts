import { describe, expect, it } from 'vitest'
import { detectOnsets, heardTone, latencyFrom } from './latency'

const RATE = 16000

function claps(times: number[], length = 6): Float32Array {
  const out = new Float32Array(RATE * length)
  for (let i = 0; i < out.length; i++) out[i] = (Math.random() - 0.5) * 0.002 // room noise
  for (const t of times) {
    const at = Math.round(t * RATE)
    for (let j = 0; j < 400; j++) out[at + j] = Math.sin(j * 0.9) * 0.6 * Math.exp(-j / 120)
  }
  return out
}

describe('detectOnsets', () => {
  it('finds each clap within a few ms', () => {
    const times = [0.5, 1.1, 1.7, 2.3, 2.9]
    const found = detectOnsets(claps(times), RATE)
    expect(found).toHaveLength(5)
    found.forEach((f, i) => expect(Math.abs(f - times[i])).toBeLessThan(0.006))
  })
  it('returns nothing for silence', () => {
    expect(detectOnsets(claps([]), RATE)).toEqual([])
  })
})

describe('latencyFrom', () => {
  const clicks = [1, 1.6, 2.2, 2.8, 3.4, 4, 4.6, 5.2]
  it('is the median delay between click and clap', () => {
    const onsets = clicks.map((c, i) => c + 0.18 + (i % 2 ? 0.01 : -0.01))
    expect(latencyFrom(clicks, onsets)).toBeCloseTo(0.18, 2)
  })
  it('rejects too few or scattered claps', () => {
    expect(latencyFrom(clicks, [1.2, 1.8])).toBeNull()
    expect(latencyFrom(clicks, clicks.map((c, i) => c + (i % 2 ? 0.05 : 0.4)))).toBeNull()
  })
})

describe('heardTone', () => {
  const tone = (amp: number) => Float32Array.from({ length: RATE / 2 }, (_, i) => amp * Math.sin((2 * Math.PI * 880 * i) / RATE) + (Math.random() - 0.5) * 0.002)
  it('detects the tone through speakers and not with headphones', () => {
    expect(heardTone(tone(0.2), tone(0), RATE, 880)).toBe(true)
    expect(heardTone(tone(0), tone(0), RATE, 880)).toBe(false)
  })
})
