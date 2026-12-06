import { describe, expect, it } from 'vitest'
import { currentIndex, interlude } from './timeline'

const lines = [
  { t: 10, text: 'a' },
  { t: 14, text: 'b' },
  { t: 40, text: 'c' },
  { t: 50, text: '' },
  { t: 60, text: 'd' },
]

describe('currentIndex', () => {
  it('is -1 before the first line', () => expect(currentIndex(lines, 5, 0)).toBe(-1))
  it('picks the last line already started', () => {
    expect(currentIndex(lines, 10, 0)).toBe(0)
    expect(currentIndex(lines, 13.99, 0)).toBe(0)
    expect(currentIndex(lines, 14, 0)).toBe(1)
    expect(currentIndex(lines, 999, 0)).toBe(4)
  })
  it('applies the offset (positive = lyrics later)', () => {
    expect(currentIndex(lines, 10.2, 500)).toBe(-1)
    expect(currentIndex(lines, 10.6, 500)).toBe(0)
    expect(currentIndex(lines, 9.6, -500)).toBe(0)
  })
  it('handles empty lyrics', () => expect(currentIndex([], 3, 0)).toBe(-1))
})

describe('interlude', () => {
  it('is inactive while a line is being sung', () => {
    expect(interlude(lines, 0, 11, 0)).toEqual({ active: false, dots: 0 })
  })
  it('shows ♪ in a long gap after the line was sung, without dots yet', () => {
    expect(interlude(lines, 1, 20, 0)).toEqual({ active: true, dots: 0 })
  })
  it('counts dots down in the last 3 seconds before the next line', () => {
    expect(interlude(lines, 1, 37.5, 0).dots).toBe(1)
    expect(interlude(lines, 1, 38.5, 0).dots).toBe(2)
    expect(interlude(lines, 1, 39.5, 0).dots).toBe(3)
  })
  it('treats blank entries as interludes', () => {
    expect(interlude(lines, 3, 52, 0)).toEqual({ active: true, dots: 0 })
    expect(interlude(lines, 3, 58, 0).dots).toBe(2)
  })
  it('shows intro ♪ when the first line is far away', () => {
    expect(interlude(lines, -1, 1, 0)).toEqual({ active: true, dots: 0 })
    expect(interlude([{ t: 3, text: 'x' }], -1, 1, 0)).toEqual({ active: false, dots: 0 })
  })
  it('never active after the final line', () => {
    expect(interlude(lines, 4, 100, 0).active).toBe(false)
  })
})
