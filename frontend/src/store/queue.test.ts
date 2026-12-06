import { describe, expect, it } from 'vitest'
import { hasNext, moveItem, upcoming, type QueueItem } from './queue'

const q = (n: number): QueueItem[] => Array.from({ length: n }, (_, i) => ({ itemId: i, song: { id: `s${i}`, title: `T${i}`, artist: 'A' } }))

describe('queue', () => {
  it('knows whether a next song exists', () => {
    expect(hasNext(q(3), 1)).toBe(true)
    expect(hasNext(q(3), 2)).toBe(false)
    expect(hasNext([], 0)).toBe(false)
  })
  it('lists next + two following, omitting missing ones', () => {
    expect(upcoming(q(6), 1).map((i) => i.itemId)).toEqual([2, 3, 4])
    expect(upcoming(q(3), 1).map((i) => i.itemId)).toEqual([2])
    expect(upcoming(q(3), 2)).toEqual([])
  })
  it('moves items and ignores out-of-range moves', () => {
    expect(moveItem([1, 2, 3, 4], 0, 2)).toEqual([2, 3, 1, 4])
    expect(moveItem([1, 2, 3], 2, 0)).toEqual([3, 1, 2])
    const same = [1, 2]
    expect(moveItem(same, 0, 5)).toBe(same)
  })
})
