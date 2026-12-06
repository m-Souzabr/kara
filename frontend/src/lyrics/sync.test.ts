import { describe, expect, it } from 'vitest'
import type { AlignedLine } from '@/api/songs'
import { buildLine, fromAlignment } from './karaoke'
import { hasAlignment, syncLines } from './sync'

const aligned = (s: number, e: number, words: AlignedLine['words'] = []): AlignedLine => ({ s, e, conf: 0.9, words })

describe('syncLines', () => {
  const lines = [{ t: 10, text: 'um' }, { t: 14, text: '' }, { t: 20, text: 'dois' }, { t: 25, text: 'três' }]

  it('uses the aligned start and ignores the offset for aligned lines', () => {
    const out = syncLines(lines, [aligned(12, 13), null, aligned(23, 24), null], 1000)
    expect(out.map((l) => l.t)).toEqual([12, 15, 23, 26])
  })

  it('keeps an instrumental line after the sung line ends', () => {
    const out = syncLines(lines, [aligned(12, 14.5), null, null, null], 0)
    expect(out[1].t).toBeCloseTo(14.8)
  })

  it('never goes backwards', () => {
    const out = syncLines(lines, [aligned(12, 13), null, aligned(11, 12), null], 0)
    expect(out[2].t).toBeGreaterThanOrEqual(out[1].t)
  })

  it('falls back to LRC + offset without alignment', () => {
    expect(syncLines(lines, null, 500).map((l) => l.t)).toEqual([10.5, 14.5, 20.5, 25.5])
    expect(hasAlignment(null)).toBe(false)
    expect(hasAlignment([null, aligned(1, 2)])).toBe(true)
  })
})

describe('fromAlignment', () => {
  // "amor" -> a | mor, letters at 1.0 (a), 1.3 (m), 1.4 (o), 1.5 (r); "ah" held afterwards.
  const line = aligned(1, 3, [
    { s: 1, e: 1.52, c: [[1, 1.02], [1.3, 1.32], [1.4, 1.42], [1.5, 1.52]] },
    { s: 2.5, e: 2.62, c: [[2.5, 2.52], [2.6, 2.62]] },
  ])

  it('starts each syllable on its first letter and fills until the next one', () => {
    const words = fromAlignment(['amor', 'ah'], line, [], 10)
    const [a, mor] = words[0].syllables
    expect([a.text, a.start, a.end]).toEqual(['a', 1, 1.3])
    expect([mor.text, mor.start]).toEqual(['mor', 1.3])
  })

  it('ends a syllable before a pause with its sustained note', () => {
    const notes = [{ t: 1.35, d: 0.8, midi: 60 }]
    const mor = fromAlignment(['amor', 'ah'], line, notes, 10)[0].syllables[1]
    expect(mor.end).toBeCloseTo(2.15)
    const last = fromAlignment(['amor', 'ah'], line, [], 10)[1].syllables[0]
    expect(last.end).toBeCloseTo(2.62 + 0.4)
  })

  it('never runs into the next line', () => {
    const notes = [{ t: 2.5, d: 5, midi: 60 }]
    const last = fromAlignment(['amor', 'ah'], line, notes, 4)[1].syllables[0]
    expect(last.end).toBe(4)
  })

  it('gives untimed pieces (punctuation, digits) a neighbour time', () => {
    const l = aligned(1, 2, [{ s: 1, e: 1.1, c: [[1, 1.05], [1.05, 1.1], null] }, { s: null, e: null, c: [null] }])
    const words = fromAlignment(['ai,', '2'], l, [], 10)
    expect(words[1].syllables[0].start).toBe(1.1)
  })

  it('is used by buildLine when the word count matches, otherwise not', () => {
    const lines = [{ t: 1, text: 'amor ah' }]
    expect(buildLine(lines, 0, [], 0, [], line)!.words[0].syllables[0].start).toBe(1)
    const other = [{ t: 0.5, text: 'outra letra aqui' }]
    expect(buildLine(other, 0, [], 0, [], line)!.words[0].syllables[0].start).toBe(0.5)
  })
})
