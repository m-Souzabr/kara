import { describe, expect, it } from 'vitest'
import { guideForPass, isListeningPass } from './practice'

describe('practice guide', () => {
  it('fixed keeps the volume; fade steps down to silence', () => {
    expect([0, 1, 5].map((n) => guideForPass('fixed', 0.5, n))).toEqual([0.5, 0.5, 0.5])
    expect([0, 1, 2, 3, 4].map((n) => guideForPass('fade', 0.5, n))).toEqual([0.5, 0.3, 0.15, 0, 0])
  })
  it('echo alternates listening (loud, not recorded) and singing (no guide)', () => {
    expect([0, 1, 2, 3].map((n) => isListeningPass('echo', n))).toEqual([true, false, true, false])
    expect([0, 1].map((n) => guideForPass('echo', 0.3, n))).toEqual([1, 0])
    expect(isListeningPass('fade', 0)).toBe(false)
  })
})
