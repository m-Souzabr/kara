import { describe, expect, it } from 'vitest'
import type { LyricLine } from '@/api/songs'
import { buildLine, fill } from './karaoke'
import { splitSyllables } from './syllables'

describe('splitSyllables', () => {
  it.each([
    ['karaokê', ['ka', 'ra', 'o', 'kê']],
    ['coração', ['co', 'ra', 'ção']],
    ['palavra', ['pa', 'la', 'vra']],
    ['carro', ['car', 'ro']],
    ['mundo', ['mun', 'do']],
    ['quando', ['quan', 'do']],
    ['saúde', ['sa', 'ú', 'de']],
    ['amor,', ['a', 'mor,']],
    ['eu', ['eu']],
    ['123', ['123']],
  ])('%s', (word, expected) => {
    expect(splitSyllables(word)).toEqual(expected)
  })

  it('always concatenates back to the word', () => {
    for (const w of ['"Estrela"', 'instrução', 'strength', 'Ré#', 'ñandú', '...']) expect(splitSyllables(w).join('')).toBe(w)
  })
})

const lines: LyricLine[] = [
  { t: 10, text: 'olá mundo' },
  { t: 14, text: 'amor' },
]

describe('buildLine', () => {
  it('estimates inside the line when there are no Whisper words', () => {
    const k = buildLine(lines, 0, [], 0)!
    expect(k.exact).toBe(false)
    const syl = k.words.flatMap((w) => w.syllables)
    expect(syl.map((s) => s.text).join('')).toBe('olámundo')
    expect(syl[0].start).toBe(10)
    expect(syl[syl.length - 1].end).toBeLessThanOrEqual(14)
    for (let i = 1; i < syl.length; i++) expect(syl[i].start).toBeCloseTo(syl[i - 1].end)
  })

  it('moves with the lyrics offset', () => {
    const k = buildLine(lines, 0, [], 500)!
    expect(k.words[0].syllables[0].start).toBeCloseTo(10.5)
  })

  it('uses Whisper words one-to-one when the counts match (and ignores the offset for them)', () => {
    const words = [{ w: 'olá', s: 10.2, e: 10.8 }, { w: 'mundo', s: 11, e: 11.9 }]
    const k = buildLine(lines, 0, words, 0)!
    expect(k.exact).toBe(true)
    expect(k.words[0].syllables[0].start).toBe(10.2)
    expect(k.words[1].syllables[k.words[1].syllables.length - 1].end).toBe(11.9)
    expect(buildLine(lines, 0, words, 100)!.words[0].syllables[0].start).toBe(10.2)
  })

  it('spreads the line over the heard span when counts differ, and never takes the next line words', () => {
    const words = [{ w: 'ola', s: 10.1, e: 10.5 }, { w: 'mun', s: 10.6, e: 11 }, { w: 'do', s: 11, e: 11.4 }, { w: 'amor', s: 14.1, e: 14.6 }]
    const k = buildLine(lines, 0, words, 0)!
    expect(k.words[0].syllables[0].start).toBe(10.1)
    expect(k.words[1].syllables[k.words[1].syllables.length - 1].end).toBeCloseTo(11.4)
  })

  it('uses the sung notes when there are no Whisper words', () => {
    const notes = [10.3, 10.8, 11.3, 11.8].map((t) => ({ t, d: 0.4, midi: 60 }))
    const k = buildLine(lines, 0, [], 0, notes)!
    const syl = k.words.flatMap((w) => w.syllables) // o-lá-mun-do: 4 syllables on 4 notes
    expect(syl.map((s) => s.start)).toEqual([10.3, 10.8, 11.3, 11.8])
    expect(syl[3].end).toBeCloseTo(12.2)
  })

  it('returns null for blank lines', () => {
    expect(buildLine([{ t: 1, text: '  ' }], 0, [], 0)).toBeNull()
  })
})

describe('fill', () => {
  it('is progressive and clamped', () => {
    const s = { text: 'a', start: 2, end: 4 }
    expect([fill(s, 1), fill(s, 3), fill(s, 5)]).toEqual([0, 0.5, 1])
  })
})
